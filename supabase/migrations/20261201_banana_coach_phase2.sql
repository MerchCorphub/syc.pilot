-- Banana Coach, phase 2: store logins, the daily display check, coach data, color chart numbers and store offers.
-- Rule kept throughout: a store sees only its own store. Admins see everything.

-- 1. Store logins. An admin adds a person's email to a store; that person creates an account with the same
--    email on mybanana.app/store and, once the email is confirmed, sees that store only.
create table if not exists public.store_users (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  role text not null default 'staff' check (role in ('manager', 'staff')),
  created_at timestamptz not null default now(),
  unique (store_id, email)
);
alter table public.store_users enable row level security;
drop policy if exists store_users_admin_all on public.store_users;
create policy store_users_admin_all on public.store_users for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, insert, update, delete on public.store_users to authenticated;

create or replace function private.my_store_ids() returns setof uuid
language sql stable security definer set search_path to '' as $$
  select su.store_id from public.store_users su
    join auth.users u on lower(u.email) = su.email
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  union
  select s.id from public.stores s where (select private.is_admin());
$$;
create or replace function private.can_store(p_store uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_store in (select private.my_store_ids());
$$;

-- 2. Store offers: off, included in the store's plan, or sold as a paid add-on that an admin switches on.
alter table public.stores add column if not exists offers_mode text not null default 'off'
  check (offers_mode in ('off', 'included', 'paid'));

-- The stores this signed-in person can open, with what the store page needs.
create or replace function public.my_stores() returns table (id uuid, name text, city text, state text, role text, brand_name text, offers_mode text)
language sql stable security definer set search_path to '' as $$
  select s.id, s.name, s.city, s.state,
         coalesce((select case when bool_or(su.role = 'manager') then 'manager' else 'staff' end
                     from public.store_users su join auth.users u on lower(u.email) = su.email
                    where su.store_id = s.id and u.id = (select auth.uid()) having count(*) > 0), 'admin'),
         b.name, s.offers_mode
    from public.stores s left join public.brands b on b.id = s.brand_id
   where s.id in (select private.my_store_ids())
   order by s.name;
$$;
revoke all on function public.my_stores() from public;
grant execute on function public.my_stores() to authenticated;

-- 3. The daily display check: a staff member sweeps the display with the camera for a few seconds.
create table if not exists public.store_checks (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  checked_by uuid default auth.uid(),
  leading_stage smallint not null check (leading_stage between 1 and 4),
  stage_counts jsonb not null default '{}'::jsonb,
  readings integer not null default 0 check (readings >= 0),
  color_values jsonb,
  phone_time timestamptz,
  phone_timezone text check (phone_timezone is null or char_length(phone_timezone) <= 64),
  created_at timestamptz not null default now()
);
create index if not exists store_checks_store_time on public.store_checks(store_id, created_at desc);
alter table public.store_checks enable row level security;
drop policy if exists store_checks_own on public.store_checks;
create policy store_checks_own on public.store_checks for all to authenticated
  using ((select private.can_store(store_id))) with check ((select private.can_store(store_id)));
grant select, insert, delete on public.store_checks to authenticated;

create table if not exists public.store_check_actions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  action text not null check (action in ('rotated', 'pulled', 'single_layer')),
  done_on date not null default current_date,
  done_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (store_id, action, done_on)
);
alter table public.store_check_actions enable row level security;
drop policy if exists store_check_actions_own on public.store_check_actions;
create policy store_check_actions_own on public.store_check_actions for all to authenticated
  using ((select private.can_store(store_id))) with check ((select private.can_store(store_id)));
grant select, insert, delete on public.store_check_actions to authenticated;

-- 4. Color chart numbers: which supplier chart color (1 to 7) matches each app stage. Set by an admin.
create table if not exists public.color_chart (
  stage smallint primary key check (stage between 1 and 4),
  chart_color text check (chart_color is null or char_length(chart_color) <= 10),
  updated_at timestamptz not null default now()
);
insert into public.color_chart (stage) values (1), (2), (3), (4) on conflict do nothing;
alter table public.color_chart enable row level security;
drop policy if exists color_chart_read on public.color_chart;
create policy color_chart_read on public.color_chart for select to authenticated using (true);
drop policy if exists color_chart_admin_write on public.color_chart;
create policy color_chart_admin_write on public.color_chart for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, update on public.color_chart to authenticated;

-- 5. Store offers (sales and markdowns). Shown to shoppers at that store as "Store offer".
--    The store sets its own wording and prices. Offers never change the ripeness reading or plan match.
create table if not exists public.store_offers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  details text check (details is null or char_length(details) <= 240),
  price_text text check (price_text is null or char_length(price_text) <= 40),
  stages smallint[] check (stages is null or stages <@ array[1, 2, 3, 4]::smallint[]),
  starts_on date,
  ends_on date,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);
create index if not exists store_offers_store on public.store_offers(store_id);
alter table public.store_offers enable row level security;
drop policy if exists store_offers_shopper_read on public.store_offers;
create policy store_offers_shopper_read on public.store_offers for select to anon using (
  active and (starts_on is null or starts_on <= current_date) and (ends_on is null or ends_on >= current_date)
  and exists (select 1 from public.stores s where s.id = store_id and s.active and s.offers_mode <> 'off'));
drop policy if exists store_offers_store_manage on public.store_offers;
create policy store_offers_store_manage on public.store_offers for all to authenticated
  using ((select private.can_store(store_id)))
  with check ((select private.can_store(store_id))
    and exists (select 1 from public.stores s where s.id = store_id and s.offers_mode <> 'off'));
grant select on public.store_offers to anon;
grant select, insert, update, delete on public.store_offers to authenticated;

alter table public.engagement_events add column if not exists offer_id uuid references public.store_offers(id) on delete set null;
alter table public.engagement_events drop constraint if exists engagement_events_event_check;
alter table public.engagement_events add constraint engagement_events_event_check check (event = any (array[
  'session_started','brand_selected','brand_skipped','eating_time_selected','scan_completed','education_shown',
  'learn_more_opened','recipe_opened','cta_clicked','website_opened','brand_from_store','result_answers','thanks_shown',
  'offer_shown']));

-- 6. Scan photos: a store may open the photos of scans taken at its own store.
drop policy if exists scan_photos_bucket_store_read on storage.objects;
create policy scan_photos_bucket_store_read on storage.objects for select to authenticated using (
  bucket_id = 'scan-photos'
  and exists (select 1 from public.scans s
               where s.id::text = (storage.foldername(name))[1]
                 and s.store_id in (select private.my_store_ids())));

-- 7. The store dashboard: one call returns everything the store page shows for a period.
create or replace function public.store_dashboard(p_store uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  before timestamptz := since - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  out jsonb;
begin
  if not (select private.can_store(p_store)) then raise exception 'not allowed'; end if;
  select jsonb_build_object(
    'days', p_days,
    'scans', (select count(*) from public.scans s where s.store_id = p_store and s.created_at >= since),
    'fit', (select coalesce(jsonb_object_agg(f, n), '{}') from (select s.fit_answer f, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= since and s.fit_answer is not null group by 1) x),
    'fit_before', (select coalesce(jsonb_object_agg(f, n), '{}') from (select s.fit_answer f, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= before and s.created_at < since and s.fit_answer is not null group by 1) x),
    'take_home', (select coalesce(jsonb_object_agg(t, n), '{}') from (select s.take_home t, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= since and s.take_home is not null group by 1) x),
    'eating', (select coalesce(jsonb_object_agg(e, n), '{}') from (select s.eating_time e, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= since and s.eating_time is not null group by 1) x),
    'stages', (select coalesce(jsonb_object_agg(st, n), '{}') from (select s.stage::text st, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= since group by 1) x),
    'fit_7', (select coalesce(jsonb_object_agg(f, n), '{}') from (select s.fit_answer f, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= now() - interval '7 days' and s.fit_answer is not null group by 1) x),
    'home_7', (select coalesce(jsonb_object_agg(t, n), '{}') from (select s.take_home t, count(*) n from public.scans s
              where s.store_id = p_store and s.created_at >= now() - interval '7 days' and s.take_home is not null group by 1) x),
    'issues', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(q.issues) i, count(*) n from public.quality_reports q
              where q.store_id = p_store and q.created_at >= since and not q.is_sample group by 1) x),
    'issues_7', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(q.issues) i, count(*) n from public.quality_reports q
              where q.store_id = p_store and q.created_at >= now() - interval '7 days' and not q.is_sample group by 1) x),
    'reports', (select coalesce(jsonb_agg(r order by r->>'at' desc), '[]') from (
              select jsonb_build_object('at', q.created_at, 'stage', q.stage, 'issues', q.issues, 'note', q.note,
                       'photo', (select p.storage_path from public.scan_photos p where p.scan_id = q.scan_id and p.photo_deleted_at is null order by p.storage_path limit 1)) r
                from public.quality_reports q where q.store_id = p_store and q.created_at >= since and not q.is_sample
               order by q.created_at desc limit 12) y),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'leading', c.leading_stage, 'counts', c.stage_counts, 'readings', c.readings) order by c.created_at desc), '[]')
                 from (select * from public.store_checks c2 where c2.store_id = p_store and c2.created_at >= now() - interval '7 days' order by c2.created_at desc limit 20) c),
    'actions_today', (select coalesce(jsonb_agg(a.action), '[]') from public.store_check_actions a where a.store_id = p_store and a.done_on = current_date),
    'offers_shown', (select count(*) from public.engagement_events e where e.store_id = p_store and e.event = 'offer_shown' and e.created_at >= since),
    'chart', (select coalesce(jsonb_object_agg(c.stage::text, c.chart_color), '{}') from public.color_chart c where c.chart_color is not null)
  ) into out;
  return out;
end $$;
revoke all on function public.store_dashboard(uuid, integer) from public;
grant execute on function public.store_dashboard(uuid, integer) to authenticated;
