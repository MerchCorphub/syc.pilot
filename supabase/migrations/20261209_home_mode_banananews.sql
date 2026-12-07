-- Home Mode and BananaNews (In a Banana Minute).
-- Home Mode: a shopper who takes a bunch home can follow it. The app reminds them to check it at home (phone
-- notification, email, calendar or in-app), shows how fast it is ripening, gives storage tips, and asks how the bunch
-- turned out. Home scans never count toward store reports, ratings or the public ranking. QA sees combined
-- "from store to home" figures for its brand once the brand has qa_min_bunches followed bunches.
-- BananaNews: short pieces (In a Banana Minute) in four tracks: education, school, store promotions, sponsored.
-- The school track is education only: no sign-in, no points, nothing stored about the student.
-- All shopper access goes through security-definer functions; tables are admin-only.

-- ---------- settings ----------
create table if not exists public.home_settings (
  id smallint primary key default 1 check (id = 1),
  home_on boolean not null default true,
  news_on boolean not null default true,
  pts_home smallint not null default 5 check (pts_home between 0 and 1000),
  pts_minute smallint not null default 2 check (pts_minute between 0 and 1000),
  qa_min_bunches integer not null default 30 check (qa_min_bunches between 1 and 100000),
  ch_push boolean not null default true,
  ch_email boolean not null default true,
  ch_calendar boolean not null default true,
  ch_inapp boolean not null default true,
  -- by stage at purchase: [first reminder after N days, then every N days]; every 0 = one reminder only
  schedule jsonb not null default '{"1":[2,2],"2":[1,1],"3":[1,1],"4":[0,0]}',
  remind_hour smallint not null default 18 check (remind_hour between 8 and 19),
  max_days smallint not null default 7 check (max_days between 1 and 30),
  updated_at timestamptz not null default now()
);
insert into public.home_settings (id) values (1) on conflict do nothing;
alter table public.stores add column if not exists home_mode_on boolean not null default true;

-- server-only keys (web push and the reminder job); values are set outside the repository
create table if not exists private.app_keys (name text primary key, value text not null);
revoke all on private.app_keys from public, anon, authenticated;

-- ---------- Home Mode ----------
create table if not exists public.home_bunches (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  scan_id uuid not null unique references public.scans(id) on delete cascade,
  store_id uuid references public.stores(id) on delete set null,
  brand_id uuid references public.brands(id) on delete set null,
  stage_start smallint not null check (stage_start between 1 and 4),
  last_stage smallint check (last_stage between 1 and 4),
  eating_time text,
  tz text not null default 'America/New_York',
  started_at timestamptz not null default now(),
  next_remind_at timestamptz,
  last_check_at timestamptz,
  checkins smallint not null default 0,
  ignored smallint not null default 0,
  first_ripe_at timestamptz,                      -- first home check-in at Stage 3 or later
  reminders_on boolean not null default true,
  reminders_off_at timestamptz,
  off_via text check (off_via is null or off_via in ('push', 'email', 'calendar', 'inapp', 'app')),
  remind_email text check (remind_email is null or (remind_email = lower(remind_email) and char_length(remind_email) between 5 and 160)),
  outcome text check (outcome is null or outcome in ('as_planned', 'too_fast', 'too_slow', 'problem')),
  outcome_note text check (outcome_note is null or char_length(outcome_note) <= 300),
  outcome_photo text check (outcome_photo is null or char_length(outcome_photo) <= 300),
  closed_at timestamptz,
  closed_reason text check (closed_reason is null or closed_reason in ('done', 'expired', 'ignored', 'user'))
);
create index if not exists home_bunches_device_idx on public.home_bunches(device_id, started_at desc);
create index if not exists home_bunches_due_idx on public.home_bunches(next_remind_at) where closed_at is null and reminders_on;
create index if not exists home_bunches_brand_idx on public.home_bunches(brand_id, started_at);

create table if not exists public.home_checkins (
  id uuid primary key default gen_random_uuid(),
  bunch_id uuid not null references public.home_bunches(id) on delete cascade,
  stage smallint not null check (stage between 1 and 4),
  color_values jsonb,
  created_at timestamptz not null default now()
);
create index if not exists home_checkins_bunch_idx on public.home_checkins(bunch_id, created_at);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_device_idx on public.push_subscriptions(device_id);

create table if not exists public.home_reminders (
  id uuid primary key default gen_random_uuid(),
  bunch_id uuid not null references public.home_bunches(id) on delete cascade,
  channel text not null check (channel in ('push', 'email', 'calendar', 'inapp')),
  sent_at timestamptz not null default now(),
  delivered boolean not null default true,
  opened_at timestamptz
);
create index if not exists home_reminders_bunch_idx on public.home_reminders(bunch_id, sent_at desc);

-- ---------- BananaNews ----------
create table if not exists public.news_items (
  id uuid primary key default gen_random_uuid(),
  track text not null check (track in ('education', 'school', 'promo', 'sponsored')),
  title text not null check (char_length(title) between 1 and 120),
  body text check (body is null or char_length(body) <= 1500),
  media text not null default 'card' check (media in ('card', 'audio', 'video')),
  media_url text check (media_url is null or media_url ~ '^https://'),
  image_url text check (image_url is null or image_url ~ '^https://'),
  link_url text check (link_url is null or link_url ~ '^https://'),
  link_label text check (link_label is null or char_length(link_label) <= 40),
  sponsor_name text check (sponsor_name is null or char_length(sponsor_name) <= 80),
  brand_id uuid references public.brands(id) on delete set null,
  store_ids uuid[],
  retailer text,
  stages smallint[],
  school_levels text[] check (school_levels is null or school_levels <@ array['middle', 'high', 'college']),
  teacher_guide text check (teacher_guide is null or char_length(teacher_guide) <= 1500),
  questions text[],
  starts_on date,
  ends_on date,
  status text not null default 'draft' check (status in ('draft', 'live', 'paused')),
  featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (track <> 'sponsored' or sponsor_name is not null),
  check (track <> 'promo' or coalesce(array_length(store_ids, 1), 0) > 0)
);
create index if not exists news_items_live_idx on public.news_items(status, track);

create table if not exists public.news_events (
  id bigint generated always as identity primary key,
  item_id uuid not null references public.news_items(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  event text not null check (event in ('view', 'done', 'tap')),
  via text check (via is null or via in ('home', 'result', 'checkin', 'page', 'school')),
  created_at timestamptz not null default now()
);
create index if not exists news_events_item_idx on public.news_events(item_id, created_at);
create unique index if not exists news_done_once on public.news_events(item_id, device_id) where event = 'done' and device_id is not null;

-- ---------- RLS: admin only ----------
alter table public.home_settings enable row level security;
alter table public.home_bunches enable row level security;
alter table public.home_checkins enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.home_reminders enable row level security;
alter table public.news_items enable row level security;
alter table public.news_events enable row level security;
create policy home_settings_admin on public.home_settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy home_bunches_admin on public.home_bunches for select to authenticated using ((select private.is_admin()));
create policy home_checkins_admin on public.home_checkins for select to authenticated using ((select private.is_admin()));
create policy home_reminders_admin on public.home_reminders for select to authenticated using ((select private.is_admin()));
create policy news_items_admin on public.news_items for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy news_events_admin on public.news_events for select to authenticated using ((select private.is_admin()));
grant select, update on public.home_settings to authenticated;
grant select on public.home_bunches, public.home_checkins, public.home_reminders, public.news_events to authenticated;
grant select, insert, update, delete on public.news_items to authenticated;

-- ---------- points: home check-ins and finished minutes ----------
alter table public.points_ledger drop constraint if exists points_ledger_kind_check;
alter table public.points_ledger add constraint points_ledger_kind_check
  check (kind in ('scan', 'survey', 'rating', 'quality', 'bonus', 'adjust', 'home', 'minute'));
create unique index if not exists points_home_once_a_day on public.points_ledger(device_id, day) where kind = 'home';
create unique index if not exists points_minute_once on public.points_ledger(device_id, scan_id) where kind = 'minute';

create or replace function private.award_points(p_device uuid, p_kind text, p_store uuid, p_scan uuid) returns integer
language plpgsql security definer set search_path to '' as $$
declare cfg public.rewards_settings; h public.home_settings; pts int; today_total int; today date := (now() at time zone 'America/New_York')::date; n int;
begin
  select * into cfg from public.rewards_settings where id = 1;
  select * into h from public.home_settings where id = 1;
  if cfg.id is null or not cfg.rewards_on or p_device is null or p_store is null then return 0; end if;
  if not exists (select 1 from public.stores s where s.id = p_store and s.active) then return 0; end if;
  pts := case p_kind when 'scan' then cfg.pts_scan when 'survey' then cfg.pts_survey when 'rating' then cfg.pts_rating when 'quality' then cfg.pts_quality
                     when 'home' then case when h.home_on then h.pts_home else 0 end
                     when 'minute' then case when h.news_on then h.pts_minute else 0 end else 0 end;
  if pts is null or pts <= 0 then return 0; end if;
  select coalesce(sum(l.points), 0) into today_total from public.points_ledger l
   where l.device_id in (select private.device_group(p_device)) and l.day = today and l.points > 0;
  pts := least(pts, cfg.daily_cap - today_total);
  if pts <= 0 then return 0; end if;
  insert into public.points_ledger(device_id, kind, points, store_id, scan_id) values (p_device, p_kind, pts, p_store, p_scan) on conflict do nothing;
  get diagnostics n = row_count;
  return case when n > 0 then pts else 0 end;
exception when others then return 0;
end $$;

-- ---------- Home Mode helpers ----------
create or replace function private.safe_tz(p_tz text) returns text language plpgsql stable set search_path to '' as $$
begin
  perform now() at time zone p_tz;
  return coalesce(nullif(p_tz, ''), 'America/New_York');
exception when others then return 'America/New_York';
end $$;

-- The reminder time p_days days after p_from (local date), at the reminder hour, local time.
create or replace function private.home_at(p_tz text, p_from timestamptz, p_days int) returns timestamptz
language sql stable set search_path to '' as $$
  select ((((p_from at time zone private.safe_tz(p_tz))::date + p_days)::timestamp
          + make_interval(hours => (select h.remind_hour from public.home_settings h where h.id = 1)))
          at time zone private.safe_tz(p_tz));
$$;

-- Next reminder after a check-in (or start). Null when there is no next one inside max_days.
create or replace function private.home_next(b public.home_bunches, p_after timestamptz, p_first boolean) returns timestamptz
language plpgsql stable security definer set search_path to '' as $$
declare h public.home_settings; sch jsonb; d int; t timestamptz;
begin
  select * into h from public.home_settings where id = 1;
  sch := coalesce(h.schedule -> b.stage_start::text, '[1,1]');
  d := case when p_first then (sch ->> 0)::int else (sch ->> 1)::int end;
  if p_first and d = 0 then
    -- same evening (Stage 4): at the reminder hour today, or two hours from now if that is already past; not after 8 p.m.
    t := greatest(private.home_at(b.tz, p_after, 0), p_after + interval '2 hours');
    if (t at time zone private.safe_tz(b.tz))::time > time '20:00' then return null; end if;
    return t;
  end if;
  if not p_first and d = 0 then return null; end if;
  t := private.home_at(b.tz, p_after, greatest(d, 1));
  if t > b.started_at + make_interval(days => h.max_days) then return null; end if;
  return t;
end $$;

create or replace function private.home_bunch_json(b public.home_bunches) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', b.id, 'scan_id', b.scan_id, 'store', s.name, 'store_id', b.store_id, 'brand', br.name,
    'stage_start', b.stage_start, 'last_stage', coalesce(b.last_stage, b.stage_start), 'eating_time', b.eating_time,
    'started_at', b.started_at, 'next_remind_at', b.next_remind_at, 'due', b.closed_at is null and b.next_remind_at is not null and b.next_remind_at <= now(),
    'checkins', b.checkins, 'reminders_on', b.reminders_on, 'email', b.remind_email is not null,
    'outcome', b.outcome, 'closed_at', b.closed_at,
    'history', coalesce((select jsonb_agg(jsonb_build_object('stage', c.stage, 'at', c.created_at) order by c.created_at) from public.home_checkins c where c.bunch_id = b.id), '[]'))
  from (select 1) one
  left join public.stores s on s.id = b.store_id
  left join public.brands br on br.id = b.brand_id;
$$;

-- ---------- Home Mode: shopper functions ----------
create or replace function public.home_start(p_device uuid, p_scan uuid, p_tz text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare h public.home_settings; sc public.scans; b public.home_bunches;
begin
  select * into h from public.home_settings where id = 1;
  if not h.home_on then return jsonb_build_object('ok', false, 'message', 'Home Mode is not on right now.'); end if;
  select * into sc from public.scans x where x.id = p_scan and x.device_id in (select private.device_group(p_device));
  if sc.id is null then return jsonb_build_object('ok', false, 'message', 'We could not find that scan on this phone.'); end if;
  if sc.store_id is not null and not coalesce((select st.home_mode_on from public.stores st where st.id = sc.store_id), true) then
    return jsonb_build_object('ok', false, 'message', 'Home Mode is not on for this store.');
  end if;
  select * into b from public.home_bunches x where x.scan_id = p_scan;
  if b.id is null then
    -- at most 3 open bunches per phone: the oldest closes
    update public.home_bunches x set closed_at = now(), closed_reason = 'user', next_remind_at = null, remind_email = null
     where x.id in (select y.id from public.home_bunches y where y.device_id = p_device and y.closed_at is null order by y.started_at desc offset 2);
    insert into public.home_bunches (device_id, scan_id, store_id, brand_id, stage_start, eating_time, tz)
      values (p_device, sc.id, sc.store_id, sc.brand_id, sc.stage, sc.eating_time, private.safe_tz(p_tz)) returning * into b;
    update public.home_bunches x set next_remind_at = private.home_next(b, now(), true) where x.id = b.id returning * into b;
  end if;
  return jsonb_build_object('ok', true, 'bunch', private.home_bunch_json(b));
end $$;

create or replace function public.home_status(p_device uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare h public.home_settings; out jsonb; rid uuid; r record;
begin
  select * into h from public.home_settings where id = 1;
  -- close bunches past their last day
  update public.home_bunches x set closed_at = now(), closed_reason = 'expired', next_remind_at = null, remind_email = null
   where x.device_id in (select private.device_group(p_device)) and x.closed_at is null
     and x.started_at < now() - make_interval(days => h.max_days + 1);
  -- an in-app reminder is logged once a day for a due bunch
  if h.ch_inapp then
    for r in select x.id from public.home_bunches x where x.device_id in (select private.device_group(p_device)) and x.closed_at is null
              and x.reminders_on and x.next_remind_at <= now()
              and not exists (select 1 from public.home_reminders m where m.bunch_id = x.id and m.channel = 'inapp' and m.sent_at > now() - interval '20 hours') loop
      insert into public.home_reminders (bunch_id, channel) values (r.id, 'inapp');
    end loop;
  end if;
  select jsonb_build_object(
    'on', h.home_on, 'news_on', h.news_on, 'pts_home', h.pts_home,
    'channels', jsonb_build_object('push', h.ch_push, 'email', h.ch_email, 'calendar', h.ch_calendar, 'inapp', h.ch_inapp),
    'push', exists (select 1 from public.push_subscriptions p where p.device_id = p_device),
    'open', coalesce((select jsonb_agg(private.home_bunch_json(x) order by x.started_at desc) from public.home_bunches x
                       where x.device_id in (select private.device_group(p_device)) and x.closed_at is null), '[]'),
    'closed', coalesce((select jsonb_agg(j order by (j->>'closed_at') desc) from (select private.home_bunch_json(x) j from public.home_bunches x
                       where x.device_id in (select private.device_group(p_device)) and x.closed_at is not null order by x.closed_at desc limit 10) y), '[]'),
    'inapp', coalesce((select jsonb_object_agg(m.bunch_id::text, m.id) from public.home_reminders m join public.home_bunches x on x.id = m.bunch_id
                       where x.device_id in (select private.device_group(p_device)) and m.channel = 'inapp' and m.opened_at is null and m.sent_at > now() - interval '20 hours'), '{}')
  ) into out;
  return out;
end $$;

create or replace function public.home_checkin(p_device uuid, p_bunch uuid, p_stage smallint, p_values jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare b public.home_bunches; got int;
begin
  if p_stage not between 1 and 4 then return jsonb_build_object('ok', false); end if;
  select * into b from public.home_bunches x where x.id = p_bunch and x.device_id in (select private.device_group(p_device));
  if b.id is null then return jsonb_build_object('ok', false, 'message', 'We could not find that bunch on this phone.'); end if;
  if b.closed_at is not null then return jsonb_build_object('ok', false, 'message', 'This bunch is closed.'); end if;
  insert into public.home_checkins (bunch_id, stage, color_values) values (b.id, p_stage, p_values);
  update public.home_bunches x set checkins = x.checkins + 1, last_stage = p_stage, last_check_at = now(), ignored = 0,
         first_ripe_at = coalesce(x.first_ripe_at, case when p_stage >= 3 and x.stage_start < 3 then now() end)
   where x.id = b.id returning * into b;
  update public.home_bunches x set next_remind_at = case when x.reminders_on then private.home_next(b, now(), false) end where x.id = b.id returning * into b;
  -- a reminder that led here counts as opened
  update public.home_reminders m set opened_at = now() where m.bunch_id = b.id and m.opened_at is null and m.sent_at > now() - interval '2 days';
  got := private.award_points(p_device, 'home', b.store_id, b.id);
  return jsonb_build_object('ok', true, 'points', got, 'days', round(extract(epoch from now() - b.started_at) / 86400.0, 1), 'bunch', private.home_bunch_json(b));
end $$;

create or replace function public.home_close(p_device uuid, p_bunch uuid, p_outcome text, p_note text, p_photo text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare n int;
begin
  if p_outcome not in ('as_planned', 'too_fast', 'too_slow', 'problem') then return jsonb_build_object('ok', false); end if;
  update public.home_bunches x set outcome = p_outcome, outcome_note = left(nullif(trim(p_note), ''), 300),
         outcome_photo = case when p_photo like 'home/' || p_device::text || '/%' then left(p_photo, 300) end,
         closed_at = now(), closed_reason = 'done', next_remind_at = null, remind_email = null
   where x.id = p_bunch and x.device_id in (select private.device_group(p_device)) and x.closed_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n > 0);
end $$;

-- Reminder choices for one bunch: on/off, and an email address for email reminders (deleted when the bunch closes).
create or replace function public.home_prefs(p_device uuid, p_bunch uuid, p_on boolean, p_email text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare b public.home_bunches; e text := lower(trim(coalesce(p_email, '')));
begin
  select * into b from public.home_bunches x where x.id = p_bunch and x.device_id in (select private.device_group(p_device)) and x.closed_at is null;
  if b.id is null then return jsonb_build_object('ok', false); end if;
  if e <> '' and (e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 160) then return jsonb_build_object('ok', false, 'message', 'Check the email address.'); end if;
  update public.home_bunches x set
     reminders_on = coalesce(p_on, x.reminders_on),
     reminders_off_at = case when p_on = false then now() when p_on then null else x.reminders_off_at end,
     off_via = case when p_on = false then 'app' when p_on then null else x.off_via end,
     remind_email = case when p_email is null then x.remind_email when e = '' then null else e end
   where x.id = b.id returning * into b;
  if b.reminders_on and b.next_remind_at is null and b.checkins = 0 then
    update public.home_bunches x set next_remind_at = private.home_next(b, now(), true) where x.id = b.id returning * into b;
  end if;
  return jsonb_build_object('ok', true, 'bunch', private.home_bunch_json(b));
end $$;

-- From the "turn off" link in a reminder (the bunch id is the key; it is never shown anywhere else).
create or replace function public.home_off(p_bunch uuid, p_via text) returns boolean
language sql security definer set search_path to '' as $$
  with u as (update public.home_bunches x set reminders_on = false, reminders_off_at = now(), next_remind_at = null, remind_email = null,
              off_via = case when p_via in ('push', 'email', 'calendar', 'inapp', 'app') then p_via else 'app' end
             where x.id = p_bunch and x.closed_at is null returning 1)
  select exists (select 1 from u);
$$;

create or replace function public.home_opened(p_reminder uuid) returns void
language sql security definer set search_path to '' as $$
  update public.home_reminders m set opened_at = coalesce(m.opened_at, now()) where m.id = p_reminder;
$$;

-- The shopper added reminders to the phone calendar: logged so admin can see which channel is used.
create or replace function public.home_calendar(p_device uuid, p_bunch uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare rid uuid;
begin
  if not exists (select 1 from public.home_bunches x where x.id = p_bunch and x.device_id in (select private.device_group(p_device))) then return null; end if;
  insert into public.home_reminders (bunch_id, channel) values (p_bunch, 'calendar') returning id into rid;
  return rid;
end $$;

create or replace function public.push_subscribe(p_device uuid, p_endpoint text, p_p256dh text, p_auth text) returns boolean
language plpgsql security definer set search_path to '' as $$
begin
  if not exists (select 1 from public.devices d where d.id = p_device) or p_endpoint !~ '^https://' then return false; end if;
  insert into public.push_subscriptions (device_id, endpoint, p256dh, auth) values (p_device, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set device_id = excluded.device_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return true;
exception when others then return false;
end $$;

create or replace function public.push_unsubscribe(p_device uuid) returns void
language sql security definer set search_path to '' as $$
  delete from public.push_subscriptions p where p.device_id = p_device;
$$;

-- ---------- Home Mode: the reminder job (service role only) ----------
-- Returns the reminders to send now and moves each bunch to its next reminder. One per bunch per run, only
-- between 8 a.m. and 8 p.m. local time. After two reminders in a row with no check-in, the bunch closes.
create or replace function public.home_take_due() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare h public.home_settings; b public.home_bunches; out jsonb := '[]'; ch text; rid uuid; subs jsonb; lt time;
begin
  select * into h from public.home_settings where id = 1;
  if not h.home_on then return out; end if;
  for b in select * from public.home_bunches x where x.closed_at is null and x.reminders_on and x.next_remind_at <= now()
            order by x.next_remind_at limit 500 for update skip locked loop
    if b.started_at < now() - make_interval(days => h.max_days + 1) then
      update public.home_bunches x set closed_at = now(), closed_reason = 'expired', next_remind_at = null, remind_email = null where x.id = b.id;
      continue;
    end if;
    if b.ignored >= 2 then
      update public.home_bunches x set closed_at = now(), closed_reason = 'ignored', next_remind_at = null, remind_email = null where x.id = b.id;
      continue;
    end if;
    lt := (now() at time zone private.safe_tz(b.tz))::time;
    if lt < time '08:00' or lt > time '20:00' then continue; end if;
    subs := (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]')
               from public.push_subscriptions p where p.device_id in (select private.device_group(b.device_id)));
    ch := case when h.ch_push and jsonb_array_length(subs) > 0 then 'push' when h.ch_email and b.remind_email is not null then 'email' end;
    if ch is null then continue; end if;   -- in-app and calendar only: nothing to send from here
    insert into public.home_reminders (bunch_id, channel) values (b.id, ch) returning id into rid;
    update public.home_bunches x set ignored = x.ignored + 1,
           next_remind_at = coalesce(private.home_next(b, now(), false), now() + interval '1 day')   -- one last look a day later, then it closes
     where x.id = b.id;
    out := out || jsonb_build_object('reminder', rid, 'bunch', b.id, 'channel', ch, 'email', b.remind_email, 'subs', subs,
       'stage_start', b.stage_start, 'last_stage', coalesce(b.last_stage, b.stage_start),
       'days', floor(extract(epoch from now() - b.started_at) / 86400), 'store', (select s.name from public.stores s where s.id = b.store_id));
  end loop;
  return out;
end $$;

create or replace function public.home_reminder_result(p_reminder uuid, p_delivered boolean, p_dead_endpoints text[]) returns void
language plpgsql security definer set search_path to '' as $$
begin
  update public.home_reminders m set delivered = p_delivered where m.id = p_reminder;
  if p_dead_endpoints is not null then delete from public.push_subscriptions p where p.endpoint = any(p_dead_endpoints); end if;
end $$;

create or replace function public.home_job_keys() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_object_agg(k.name, k.value), '{}') from private.app_keys k;
$$;

-- ---------- Home Mode: QA and admin reports ----------
-- Combined figures only. p_brand null = all brands (admin only). Partners see their own brand once it has
-- qa_min_bunches followed bunches. Stores are named only when they gave brands permission.
create or replace function public.home_report(p_brand uuid, p_days integer default 90) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare h public.home_settings; adm boolean := (select private.is_admin()); total int; since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 90), 730))); out jsonb;
begin
  select * into h from public.home_settings where id = 1;
  if not adm and (p_brand is null or p_brand not in (select private.my_brand_ids())) then raise exception 'not allowed'; end if;
  select count(*) into total from public.home_bunches x where (p_brand is null or x.brand_id = p_brand);
  if not adm and total < h.qa_min_bunches then
    return jsonb_build_object('locked', true, 'followed', total, 'needed', h.qa_min_bunches);
  end if;
  with b as (select x.* from public.home_bunches x where (p_brand is null or x.brand_id = p_brand) and x.started_at >= since),
       st as (select s.id, s.name, s.brands_may_see, 'Store ' || chr(64 + least(26, (row_number() over (order by s.id))::int)) code
                from public.stores s where s.id in (select distinct store_id from b where store_id is not null))
  select jsonb_build_object(
    'followed_all_time', total, 'needed', h.qa_min_bunches,
    'bunches', (select count(*) from b),
    'checked', (select count(*) from b where b.checkins > 0),
    'closed_with_answer', (select count(*) from b where b.outcome is not null),
    'outcomes', (select coalesce(jsonb_object_agg(o, n), '{}') from (select b.outcome o, count(*) n from b where b.outcome is not null group by 1) a),
    'days_to_ripe', (select coalesce(jsonb_object_agg(s, jsonb_build_object('days', d, 'n', n)), '{}') from (
        select b.stage_start s, round(avg(extract(epoch from b.first_ripe_at - b.started_at) / 86400.0)::numeric, 1) d, count(*) n
          from b where b.first_ripe_at is not null group by 1) a),
    'stores', (select coalesce(jsonb_agg(g order by g->>'store'), '[]') from (
        select jsonb_build_object('store', case when adm or st.brands_may_see then st.name else st.code end,
          'bunches', (select count(*) from b where b.store_id = st.id),
          'answered', (select count(*) from b where b.store_id = st.id and b.outcome is not null),
          'as_planned', (select count(*) from b where b.store_id = st.id and b.outcome = 'as_planned'),
          'problems', (select count(*) from b where b.store_id = st.id and b.outcome = 'problem'),
          'days_to_ripe', (select round(avg(extract(epoch from b.first_ripe_at - b.started_at) / 86400.0)::numeric, 1) from b where b.store_id = st.id and b.first_ripe_at is not null)) g
        from st) y),
    'problems', (select coalesce(jsonb_agg(p), '[]') from (
        select jsonb_build_object('at', b.closed_at, 'stage_start', b.stage_start, 'note', b.outcome_note, 'photo', b.outcome_photo,
               'store', (select case when adm or st.brands_may_see then st.name else st.code end from st where st.id = b.store_id),
               'brand', (select br.name from public.brands br where br.id = b.brand_id)) p
          from b where b.outcome = 'problem' order by b.closed_at desc limit 20) z)
  ) into out;
  return out;
end $$;

create or replace function public.home_admin(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 730))); out jsonb;
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  with b as (select x.* from public.home_bunches x where x.started_at >= since),
       r as (select m.* from public.home_reminders m join b on b.id = m.bunch_id)
  select jsonb_build_object(
    'started', (select count(*) from b),
    'checked', (select count(*) from b where b.checkins > 0),
    'closed', (select coalesce(jsonb_object_agg(coalesce(c, 'open'), n), '{}') from (select b.closed_reason c, count(*) n from b group by 1) a),
    'reminders', (select coalesce(jsonb_object_agg(ch, jsonb_build_object('sent', s, 'opened', o, 'failed', f)), '{}') from (
        select r.channel ch, count(*) s, count(r.opened_at) o, count(*) filter (where not r.delivered) f from r group by 1) a),
    'turned_off', (select coalesce(jsonb_object_agg(v, n), '{}') from (select b.off_via v, count(*) n from b where b.off_via is not null group by 1) a),
    'push_phones', (select count(distinct p.device_id) from public.push_subscriptions p),
    'by_brand', (select coalesce(jsonb_agg(jsonb_build_object('brand', coalesce(br.name, 'No brand'), 'bunches', n, 'answered', a, 'as_planned', ap, 'days_to_ripe', d) order by n desc), '[]') from (
        select b.brand_id, count(*) n, count(b.outcome) a, count(*) filter (where b.outcome = 'as_planned') ap,
               round(avg(extract(epoch from b.first_ripe_at - b.started_at) / 86400.0)::numeric, 1) d from b group by 1) g
        left join public.brands br on br.id = g.brand_id),
    'brand_totals', (select coalesce(jsonb_agg(jsonb_build_object('brand', br.name, 'followed', n)), '[]') from (
        select x.brand_id, count(*) n from public.home_bunches x where x.brand_id is not null group by 1) t join public.brands br on br.id = t.brand_id)
  ) into out;
  return out;
end $$;

-- ---------- BananaNews: shopper and school functions ----------
create or replace function private.news_json(n public.news_items, p_device uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('id', n.id, 'track', n.track, 'title', n.title, 'body', n.body, 'media', n.media, 'media_url', n.media_url,
    'image_url', n.image_url, 'link_url', n.link_url, 'link_label', n.link_label, 'sponsor', n.sponsor_name,
    'brand', (select b.name from public.brands b where b.id = n.brand_id), 'featured', n.featured, 'stages', n.stages,
    'store', case when n.track = 'promo' then (select s.name from public.stores s where s.id = n.store_ids[1]) end,
    'done', p_device is not null and exists (select 1 from public.news_events e where e.item_id = n.id and e.device_id = p_device and e.event = 'done'),
    'at', coalesce(n.starts_on::timestamptz, n.created_at));
$$;

create or replace function public.news_feed(p_device uuid, p_store uuid, p_stage smallint) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare today date := (now() at time zone 'America/New_York')::date; ret text := (select s.retailer from public.stores s where s.id = p_store);
begin
  if not (select h.news_on from public.home_settings h where h.id = 1) then return '[]'; end if;
  return coalesce((select jsonb_agg(private.news_json(n, p_device) order by (n.track = 'promo') desc, n.featured desc, coalesce(n.starts_on::timestamptz, n.created_at) desc)
    from public.news_items n
   where n.status = 'live' and n.track <> 'school'
     and (n.starts_on is null or n.starts_on <= today) and (n.ends_on is null or n.ends_on >= today)
     and (n.store_ids is null or cardinality(n.store_ids) = 0 or p_store = any(n.store_ids))
     and (n.track <> 'promo' or exists (select 1 from public.stores s where s.id = p_store and s.active))
     and (n.retailer is null or n.retailer = ret)
     and (n.stages is null or cardinality(n.stages) = 0 or p_stage is null or p_stage = any(n.stages))), '[]');
end $$;

-- The class link: school pieces only, nothing about the student is asked or stored.
create or replace function public.news_school(p_level text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  if not (select h.news_on from public.home_settings h where h.id = 1) then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'media', n.media, 'media_url', n.media_url,
      'image_url', n.image_url, 'sponsor', n.sponsor_name, 'teacher_guide', n.teacher_guide, 'questions', n.questions, 'levels', n.school_levels)
      order by coalesce(n.starts_on::timestamptz, n.created_at) desc)
    from public.news_items n
   where n.status = 'live' and n.track = 'school'
     and (n.starts_on is null or n.starts_on <= today) and (n.ends_on is null or n.ends_on >= today)
     and (p_level is null or n.school_levels is null or cardinality(n.school_levels) = 0 or p_level = any(n.school_levels))), '[]');
end $$;

create or replace function public.news_event(p_device uuid, p_item uuid, p_store uuid, p_event text, p_via text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare n public.news_items; got int := 0; st uuid := p_store; dev uuid := p_device;
begin
  select * into n from public.news_items x where x.id = p_item and x.status = 'live';
  if n.id is null or p_event not in ('view', 'done', 'tap') then return jsonb_build_object('ok', false); end if;
  if n.track = 'school' or p_via = 'school' then dev := null; st := null; end if;   -- nothing stored about students
  if dev is not null and not exists (select 1 from public.devices d where d.id = dev) then dev := null; end if;
  if st is not null and not exists (select 1 from public.stores s where s.id = st) then st := null; end if;
  insert into public.news_events (item_id, device_id, store_id, event, via)
    values (n.id, dev, st, p_event, case when p_via in ('home', 'result', 'checkin', 'page', 'school') then p_via end)
    on conflict do nothing;
  if p_event = 'done' and dev is not null and n.track <> 'school' then
    if st is null then select x.store_id into st from public.scans x where x.device_id = dev and x.store_id is not null order by x.created_at desc limit 1; end if;
    got := private.award_points(dev, 'minute', st, n.id);
  end if;
  return jsonb_build_object('ok', true, 'points', got);
end $$;

-- ---------- BananaNews: reports ----------
create or replace function public.news_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare f timestamptz := coalesce(p_from, current_date - 30)::timestamptz; t timestamptz := (coalesce(p_to, current_date) + 1)::timestamptz; out jsonb;
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  with e as (select x.* from public.news_events x where x.created_at >= f and x.created_at < t)
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'track', n.track, 'sponsor', n.sponsor_name, 'status', n.status,
        'views', (select count(*) from e where e.item_id = n.id and e.event = 'view'),
        'viewers', (select count(distinct e.device_id) from e where e.item_id = n.id and e.event = 'view'),
        'done', (select count(*) from e where e.item_id = n.id and e.event = 'done'),
        'taps', (select count(*) from e where e.item_id = n.id and e.event = 'tap'),
        'points', (select coalesce(sum(l.points), 0) from public.points_ledger l where l.kind = 'minute' and l.scan_id = n.id and l.created_at >= f and l.created_at < t)
      ) order by n.updated_at desc), '[]') from public.news_items n),
    'sponsor', (select coalesce(jsonb_agg(r order by r->>'sponsor', r->>'month', r->>'store'), '[]') from (
        select jsonb_build_object('sponsor', coalesce(n.sponsor_name, '(none)'), 'track', n.track, 'month', to_char(e.created_at at time zone 'America/New_York', 'YYYY-MM'),
          'store', coalesce(s.name, case when e.via = 'school' then 'School link' else 'No store' end), 'region', s.region,
          'views', count(*) filter (where e.event = 'view'), 'done', count(*) filter (where e.event = 'done'), 'taps', count(*) filter (where e.event = 'tap')) r
          from e join public.news_items n on n.id = e.item_id left join public.stores s on s.id = e.store_id
         where n.sponsor_name is not null or n.track in ('promo', 'school')
         group by n.sponsor_name, n.track, to_char(e.created_at at time zone 'America/New_York', 'YYYY-MM'), s.name, s.region, e.via) z)
  ) into out;
  return out;
end $$;

-- A store sees the results of its own promotions.
create or replace function public.news_store_report(p_store uuid, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not (select private.is_admin()) and p_store not in (select private.my_store_ids()) then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'status', n.status, 'starts_on', n.starts_on, 'ends_on', n.ends_on,
      'views', (select count(*) from public.news_events e where e.item_id = n.id and e.store_id = p_store and e.event = 'view' and e.created_at >= since),
      'done', (select count(*) from public.news_events e where e.item_id = n.id and e.store_id = p_store and e.event = 'done' and e.created_at >= since),
      'taps', (select count(*) from public.news_events e where e.item_id = n.id and e.store_id = p_store and e.event = 'tap' and e.created_at >= since)) order by n.created_at desc)
    from public.news_items n where n.track = 'promo' and p_store = any(n.store_ids)), '[]');
end $$;

-- ---------- grants ----------
revoke all on function public.home_start(uuid, uuid, text), public.home_status(uuid), public.home_checkin(uuid, uuid, smallint, jsonb),
  public.home_close(uuid, uuid, text, text, text), public.home_prefs(uuid, uuid, boolean, text), public.home_off(uuid, text), public.home_opened(uuid),
  public.home_calendar(uuid, uuid), public.push_subscribe(uuid, text, text, text), public.push_unsubscribe(uuid),
  public.home_take_due(), public.home_reminder_result(uuid, boolean, text[]), public.home_job_keys(),
  public.home_report(uuid, integer), public.home_admin(integer),
  public.news_feed(uuid, uuid, smallint), public.news_school(text), public.news_event(uuid, uuid, uuid, text, text),
  public.news_report(date, date), public.news_store_report(uuid, integer) from public;
grant execute on function public.home_start(uuid, uuid, text), public.home_status(uuid), public.home_checkin(uuid, uuid, smallint, jsonb),
  public.home_close(uuid, uuid, text, text, text), public.home_prefs(uuid, uuid, boolean, text), public.home_off(uuid, text), public.home_opened(uuid),
  public.home_calendar(uuid, uuid), public.push_subscribe(uuid, text, text, text), public.push_unsubscribe(uuid),
  public.news_feed(uuid, uuid, smallint), public.news_school(text), public.news_event(uuid, uuid, uuid, text, text) to anon, authenticated;
grant execute on function public.home_report(uuid, integer), public.home_admin(integer), public.news_report(date, date), public.news_store_report(uuid, integer) to authenticated;
grant execute on function public.home_take_due(), public.home_reminder_result(uuid, boolean, text[]), public.home_job_keys() to service_role;

-- ---------- home photos for "problem inside the peel" (own folder: home/<device>/...) ----------
insert into storage.buckets (id, name, public) values ('home-photos', 'home-photos', false) on conflict do nothing;
create policy home_photos_insert on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'home-photos' and (storage.foldername(name))[1] = 'home');
create policy home_photos_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'home-photos' and (select private.is_admin()));
create policy home_photos_brand_read on storage.objects for select to authenticated
  using (bucket_id = 'home-photos' and name in (select x.outcome_photo from public.home_bunches x
         where x.outcome = 'problem' and x.brand_id in (select private.my_brand_ids())));

-- ---------- the reminder job: every 30 minutes ----------
select cron.unschedule('syc-home-reminders') where exists (select 1 from cron.job where jobname = 'syc-home-reminders');
select cron.schedule('syc-home-reminders', '*/30 * * * *', $job$
  select net.http_post(
    url := 'https://fkuppeocewsffiraojyz.supabase.co/functions/v1/home-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-job-key', (select k.value from private.app_keys k where k.name = 'job_key')),
    body := '{}'::jsonb)
  where exists (select 1 from private.app_keys k where k.name = 'job_key');
$job$);

-- Supabase grants new functions to anon and authenticated directly, so revoking from public is not enough.
revoke execute on function public.home_take_due(), public.home_reminder_result(uuid, boolean, text[]), public.home_job_keys() from public, anon, authenticated;
grant execute on function public.home_take_due(), public.home_reminder_result(uuid, boolean, text[]), public.home_job_keys() to service_role;
revoke execute on function public.home_report(uuid, integer), public.home_admin(integer), public.news_report(date, date), public.news_store_report(uuid, integer) from public, anon;
