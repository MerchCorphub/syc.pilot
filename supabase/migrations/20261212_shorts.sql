-- Shorts: short video ads uploaded by My Banana admin and shown inside the shopper app.
-- Counts: a view (played at least 2 seconds), a complete (watched to the end), and a click (tapped the Short's
-- button that opens part of the app or an approved link). Results are for admin only.

create table if not exists public.shorts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 80),
  caption text check (caption is null or char_length(caption) <= 200),
  video_path text not null check (char_length(video_path) <= 300),
  poster_path text check (poster_path is null or char_length(poster_path) <= 300),
  cta_label text not null default 'Scan my bananas' check (char_length(cta_label) between 2 and 40),
  cta_target text not null default 'scan' check (cta_target in ('scan', 'ask', 'news', 'coupons', 'home', 'link')),
  cta_url text check (cta_url is null or cta_url ~ '^https://'),
  sponsor_name text check (sponsor_name is null or char_length(sponsor_name) <= 80),
  status text not null default 'draft' check (status in ('draft', 'live', 'paused')),
  sort integer not null default 0,
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cta_target <> 'link' or cta_url is not null)
);

create table if not exists public.short_events (
  id bigint generated always as identity primary key,
  short_id uuid not null references public.shorts(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  event text not null check (event in ('view', 'complete', 'click')),
  created_at timestamptz not null default now()
);
create index if not exists short_events_idx on public.short_events(short_id, event, created_at);

alter table public.shorts enable row level security;
alter table public.short_events enable row level security;
create policy shorts_admin on public.shorts for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy short_events_admin on public.short_events for select to authenticated using ((select private.is_admin()));
grant select, insert, update, delete on public.shorts to authenticated;
grant select on public.short_events to authenticated;

-- the live Shorts for the app
create or replace function public.shorts_feed() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'caption', s.caption, 'video', s.video_path, 'poster', s.poster_path,
      'cta_label', s.cta_label, 'cta_target', s.cta_target, 'cta_url', s.cta_url, 'sponsor', s.sponsor_name) order by s.sort, s.created_at desc), '[]')
    from public.shorts s
   where s.status = 'live' and (s.starts_on is null or s.starts_on <= (now() at time zone 'America/New_York')::date)
     and (s.ends_on is null or s.ends_on >= (now() at time zone 'America/New_York')::date);
$$;

-- one count per phone per Short per event per 30 minutes, so replays and double taps don't inflate results
create or replace function public.short_event(p_short uuid, p_device uuid, p_store uuid, p_event text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare dev uuid := case when exists (select 1 from public.devices d where d.id = p_device) then p_device end;
begin
  if p_event not in ('view', 'complete', 'click') or not exists (select 1 from public.shorts s where s.id = p_short and s.status = 'live') then return false; end if;
  if dev is not null and exists (select 1 from public.short_events e where e.short_id = p_short and e.device_id = dev and e.event = p_event and e.created_at > now() - interval '30 minutes') then return true; end if;
  insert into public.short_events (short_id, device_id, store_id, event)
    values (p_short, dev, case when exists (select 1 from public.stores s where s.id = p_store) then p_store end, p_event);
  return true;
end $$;

create or replace function public.shorts_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare f timestamptz := coalesce(p_from, current_date - 30)::timestamptz; t timestamptz := (coalesce(p_to, current_date) + 1)::timestamptz;
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'shorts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'status', s.status, 'cta_label', s.cta_label,
        'views', (select count(*) from public.short_events e where e.short_id = s.id and e.event = 'view' and e.created_at >= f and e.created_at < t),
        'phones', (select count(distinct e.device_id) from public.short_events e where e.short_id = s.id and e.event = 'view' and e.created_at >= f and e.created_at < t),
        'completes', (select count(*) from public.short_events e where e.short_id = s.id and e.event = 'complete' and e.created_at >= f and e.created_at < t),
        'clicks', (select count(*) from public.short_events e where e.short_id = s.id and e.event = 'click' and e.created_at >= f and e.created_at < t)) order by s.sort, s.created_at desc)
      from public.shorts s), '[]'),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'views', v, 'clicks', c) order by d) from (
        select (e.created_at at time zone 'America/New_York')::date d, count(*) filter (where e.event = 'view') v, count(*) filter (where e.event = 'click') c
          from public.short_events e where e.created_at >= f and e.created_at < t group by 1) x), '[]'),
    'by_store', coalesce((select jsonb_agg(jsonb_build_object('store', coalesce(st.name, 'No store'), 'views', v, 'clicks', c) order by v desc) from (
        select e.store_id, count(*) filter (where e.event = 'view') v, count(*) filter (where e.event = 'click') c
          from public.short_events e where e.created_at >= f and e.created_at < t group by 1) x left join public.stores st on st.id = x.store_id), '[]'));
end $$;

revoke execute on function public.shorts_feed(), public.short_event(uuid, uuid, uuid, text), public.shorts_report(date, date) from public, anon, authenticated;
grant execute on function public.shorts_feed(), public.short_event(uuid, uuid, uuid, text) to anon, authenticated;
grant execute on function public.shorts_report(date, date) to authenticated;

-- video storage: public to play, only admin can upload or delete (50 MB per file)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shorts', 'shorts', true, 52428800, array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy shorts_admin_insert on storage.objects for insert to authenticated with check (bucket_id = 'shorts' and (select private.is_admin()));
create policy shorts_admin_update on storage.objects for update to authenticated using (bucket_id = 'shorts' and (select private.is_admin()));
create policy shorts_admin_delete on storage.objects for delete to authenticated using (bucket_id = 'shorts' and (select private.is_admin()));

-- one Short for its share page (mybanana.app/s/?id=...), only while live and inside its dates
create or replace function public.short_get(p_id uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', s.id, 'title', s.title, 'caption', s.caption, 'video', s.video_path, 'poster', s.poster_path,
      'cta_label', s.cta_label, 'cta_target', s.cta_target, 'cta_url', s.cta_url, 'sponsor', s.sponsor_name)
    from public.shorts s
   where s.id = p_id and s.status = 'live' and (s.starts_on is null or s.starts_on <= (now() at time zone 'America/New_York')::date)
     and (s.ends_on is null or s.ends_on >= (now() at time zone 'America/New_York')::date);
$$;
revoke execute on function public.short_get(uuid) from public;
grant execute on function public.short_get(uuid) to anon, authenticated;
