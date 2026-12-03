-- Shopper star ratings (1 to 5): the bananas, and the store's banana display. One pair per scan.
-- Admin can turn ratings off for all stores (rating_settings.ratings_on) or for one store (stores.ratings_enabled),
-- and turn the public "Great bananas near you" ranking off (rating_settings.ranking_on).
alter table public.scans add column if not exists banana_rating smallint check (banana_rating between 1 and 5);
alter table public.scans add column if not exists display_rating smallint check (display_rating between 1 and 5);
alter table public.stores add column if not exists ratings_enabled boolean not null default true;
create index if not exists scans_store_rating_idx on public.scans(store_id, created_at desc) where banana_rating is not null or display_rating is not null;

create table if not exists public.rating_settings (
  id smallint primary key default 1 check (id = 1),
  ratings_on boolean not null default true,
  ranking_on boolean not null default true,
  ranking_min_ratings smallint not null default 5 check (ranking_min_ratings between 1 and 100),
  ranking_min_avg numeric(2,1) not null default 4.0 check (ranking_min_avg between 1 and 5),
  updated_at timestamptz not null default now()
);
insert into public.rating_settings (id) values (1) on conflict do nothing;
alter table public.rating_settings enable row level security;
create policy rating_settings_admin on public.rating_settings for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, update on public.rating_settings to authenticated;

-- Shopper app: may this store be rated right now?
create or replace function public.ratings_open(p_store uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select r.ratings_on from public.rating_settings r where r.id = 1), true)
     and coalesce((select s.ratings_enabled and s.active from public.stores s where s.id = p_store), false);
$$;
grant execute on function public.ratings_open(uuid) to anon, authenticated;

-- Shopper app: save the two ratings for the shopper's own scan (same phone, within a day, ratings on for that store).
create or replace function public.record_scan_ratings(p_scan_id uuid, p_device_id uuid, p_banana integer, p_display integer) returns boolean
language plpgsql security definer set search_path to '' as $$
declare sid uuid;
begin
  select s.store_id into sid from public.scans s where s.id = p_scan_id and s.device_id = p_device_id and s.created_at > now() - interval '1 day';
  if sid is null or not public.ratings_open(sid) then return false; end if;
  update public.scans
     set banana_rating = case when p_banana between 1 and 5 then p_banana else banana_rating end,
         display_rating = case when p_display between 1 and 5 then p_display else display_rating end
   where id = p_scan_id;
  return true;
end $$;
grant execute on function public.record_scan_ratings(uuid, uuid, integer, integer) to anon, authenticated;

-- Public ranking: stores shoppers rate highly for their bananas (last 30 days), only stores with ratings on,
-- at least ranking_min_ratings ratings, and an average banana rating at or above ranking_min_avg.
-- Lower-rated stores are not listed, so the page never ranks a store at the bottom.
create or replace function public.public_store_ratings() returns table(id uuid, name text, city text, state text,
  banana_avg numeric, display_avg numeric, ratings bigint, looks_great_pct integer, has_coupons boolean, lat numeric, lng numeric)
language sql stable security definer set search_path to '' as $$
  with cfg as (select * from public.rating_settings where id = 1),
  r as (
    select s.id, s.name, s.city, s.state, s.coupons_on, s.lat::numeric lat, s.lng::numeric lng,
           round(avg(x.banana_rating)::numeric, 1) banana_avg,
           round(avg(x.display_rating)::numeric, 1) display_avg,
           count(x.banana_rating) ratings
      from public.stores s join public.scans x on x.store_id = s.id and x.created_at >= now() - interval '30 days'
     where s.active and s.ratings_enabled
     group by s.id)
  select r.id, r.name, r.city, r.state, r.banana_avg, r.display_avg, r.ratings,
         (select round(100.0 * count(*) filter (where 'looks_great' = any(q.issues)) / nullif(count(*), 0))::int
            from public.quality_reports q where q.store_id = r.id and q.created_at >= now() - interval '30 days' and not q.is_sample),
         coalesce(r.coupons_on, false), r.lat, r.lng
    from r, cfg
   where cfg.ratings_on and cfg.ranking_on and r.ratings >= cfg.ranking_min_ratings and r.banana_avg >= cfg.ranking_min_avg
   order by r.banana_avg desc, r.display_avg desc nulls last, r.ratings desc
   limit 25;
$$;
grant execute on function public.public_store_ratings() to anon, authenticated;

-- Ratings for one store over a window (used by the reports below).
create or replace function private.store_ratings(p_store uuid, p_from timestamptz, p_to timestamptz default 'infinity') returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('banana', round(avg(x.banana_rating)::numeric, 1), 'display', round(avg(x.display_rating)::numeric, 1),
           'n_banana', count(x.banana_rating), 'n_display', count(x.display_rating))
    from public.scans x where x.store_id = p_store and x.created_at >= p_from and x.created_at < p_to;
$$;
grant execute on function private.store_ratings(uuid, timestamptz, timestamptz) to authenticated;

-- Reports: add ratings to the store, chain and brand dashboards (patches the current definitions in place).
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.store_dashboard(uuid,integer)'::regprocedure);
  d := replace(d, $x$    'checks', (select$x$, $x$    'ratings', private.store_ratings(p_store, since), 'ratings_before', private.store_ratings(p_store, before, since), 'ratings_7', private.store_ratings(p_store, now() - interval '7 days'),
    'checks', (select$x$);
  if position('ratings_before' in d) = 0 then raise exception 'store_dashboard patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.chain_dashboard(text,integer)'::regprocedure);
  d := replace(d, $x$'last_check',$x$, $x$'rating', private.store_ratings(s.id, since), 'last_check',$x$);
  if position('''rating''' in d) = 0 then raise exception 'chain_dashboard patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.producer_dashboard(uuid,integer)'::regprocedure);
  d := replace(d, $x$'scans', (select count(*) from sc where sc.store_id = st.id),$x$, $x$'scans', (select count(*) from sc where sc.store_id = st.id),
          'rating', (select jsonb_build_object('banana', round(avg(sc.banana_rating)::numeric, 1), 'display', round(avg(sc.display_rating)::numeric, 1), 'n', count(sc.banana_rating)) from sc where sc.store_id = st.id),$x$);
  d := replace(d, $x$    'reports', (select count(*) from qr),$x$, $x$    'ratings', (select jsonb_build_object('banana', round(avg(sc.banana_rating)::numeric, 1), 'display', round(avg(sc.display_rating)::numeric, 1), 'n_banana', count(sc.banana_rating), 'n_display', count(sc.display_rating)) from sc),
    'reports', (select count(*) from qr),$x$);
  if position('''ratings''' in d) = 0 or position('''rating''' in d) = 0 then raise exception 'producer_dashboard patch failed'; end if;
  execute d;
end $do$;
