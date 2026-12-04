-- Shopper points and free-banana rewards.
-- Shoppers earn points for using the app at a listed store (scan, survey, rating, quality report), with daily caps.
-- At reward_points they claim a free-banana reward, good today at a store that accepts rewards. My Banana funds it
-- (funded_by 'mybanana'); a sponsor can be named in rewards_settings and is recorded on each reward.
-- Points live on the phone (device); an optional email sign-in links phones to one points account.
-- All access goes through security-definer functions; tables have admin-only policies.

create table if not exists public.rewards_settings (
  id smallint primary key default 1 check (id = 1),
  rewards_on boolean not null default true,
  pts_scan smallint not null default 10 check (pts_scan between 0 and 1000),
  pts_survey smallint not null default 10 check (pts_survey between 0 and 1000),
  pts_rating smallint not null default 5 check (pts_rating between 0 and 1000),
  pts_quality smallint not null default 5 check (pts_quality between 0 and 1000),
  daily_cap smallint not null default 50 check (daily_cap between 1 and 5000),
  reward_points smallint not null default 100 check (reward_points between 1 and 10000),
  reward_value numeric(5,2) not null default 0.30 check (reward_value > 0 and reward_value <= 20),
  expiry_days smallint not null default 90 check (expiry_days between 7 and 730),
  sponsor_name text check (sponsor_name is null or char_length(sponsor_name) <= 80),
  updated_at timestamptz not null default now()
);
insert into public.rewards_settings (id) values (1) on conflict do nothing;

alter table public.stores add column if not exists rewards_accepted boolean not null default false;
alter table public.stores add column if not exists reward_register_barcode text check (reward_register_barcode is null or char_length(reward_register_barcode) <= 40);

create table if not exists public.points_accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and char_length(email) between 5 and 160),
  created_at timestamptz not null default now()
);
create table if not exists public.device_accounts (
  device_id uuid primary key references public.devices(id) on delete cascade,
  account_id uuid not null references public.points_accounts(id) on delete cascade,
  linked_at timestamptz not null default now()
);
create table if not exists public.points_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  device_id uuid not null references public.devices(id) on delete cascade,
  code_hash text not null,
  tries smallint not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists points_codes_email_idx on public.points_codes(email, created_at desc);

create table if not exists public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  kind text not null check (kind in ('scan', 'survey', 'rating', 'quality', 'bonus', 'adjust')),
  points integer not null check (points between -10000 and 10000),
  store_id uuid references public.stores(id) on delete set null,
  scan_id uuid,
  day date not null default ((now() at time zone 'America/New_York')::date),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create unique index if not exists points_scan_once_a_day on public.points_ledger(device_id, store_id, day) where kind = 'scan';
create unique index if not exists points_once_per_scan on public.points_ledger(device_id, kind, scan_id) where kind in ('survey', 'rating', 'quality');
create index if not exists points_ledger_device_idx on public.points_ledger(device_id, created_at desc);

create table if not exists public.reward_coupons (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  account_id uuid references public.points_accounts(id) on delete set null,
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null unique,
  points integer not null,
  value numeric(5,2) not null,
  funded_by text not null default 'mybanana' check (funded_by in ('mybanana', 'sponsor')),
  sponsor_name text,
  claimed_at timestamptz not null default now(),
  expires_at timestamptz not null,
  shown_at timestamptz,
  status text not null default 'claimed' check (status in ('claimed', 'redeemed', 'voided')),
  redeemed_at timestamptz
);
create index if not exists reward_coupons_device_idx on public.reward_coupons(device_id, claimed_at desc);
create index if not exists reward_coupons_store_idx on public.reward_coupons(store_id, claimed_at desc);

alter table public.rewards_settings enable row level security;
alter table public.points_accounts enable row level security;
alter table public.device_accounts enable row level security;
alter table public.points_codes enable row level security;
alter table public.points_ledger enable row level security;
alter table public.reward_coupons enable row level security;
create policy rewards_settings_admin on public.rewards_settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy points_accounts_admin on public.points_accounts for select to authenticated using ((select private.is_admin()));
create policy device_accounts_admin on public.device_accounts for select to authenticated using ((select private.is_admin()));
create policy points_ledger_admin on public.points_ledger for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy reward_coupons_admin on public.reward_coupons for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, update on public.rewards_settings to authenticated;
grant select on public.points_accounts, public.device_accounts to authenticated;
grant select, insert, update on public.points_ledger, public.reward_coupons to authenticated;

-- Every phone linked to the same points account as this phone (or just this phone).
create or replace function private.device_group(p_device uuid) returns setof uuid
language sql stable security definer set search_path to '' as $$
  select p_device
  union
  select d2.device_id from public.device_accounts d1 join public.device_accounts d2 on d2.account_id = d1.account_id where d1.device_id = p_device;
$$;

-- Award points for one action, inside the daily cap. Never raises: a missed award must not block a scan.
create or replace function private.award_points(p_device uuid, p_kind text, p_store uuid, p_scan uuid) returns integer
language plpgsql security definer set search_path to '' as $$
declare cfg public.rewards_settings; pts int; today_total int; today date := (now() at time zone 'America/New_York')::date; n int;
begin
  select * into cfg from public.rewards_settings where id = 1;
  if cfg.id is null or not cfg.rewards_on or p_device is null or p_store is null then return 0; end if;
  if not exists (select 1 from public.stores s where s.id = p_store and s.active) then return 0; end if;
  pts := case p_kind when 'scan' then cfg.pts_scan when 'survey' then cfg.pts_survey when 'rating' then cfg.pts_rating when 'quality' then cfg.pts_quality else 0 end;
  if pts <= 0 then return 0; end if;
  select coalesce(sum(l.points), 0) into today_total from public.points_ledger l
   where l.device_id in (select private.device_group(p_device)) and l.day = today and l.points > 0;
  pts := least(pts, cfg.daily_cap - today_total);
  if pts <= 0 then return 0; end if;
  insert into public.points_ledger(device_id, kind, points, store_id, scan_id) values (p_device, p_kind, pts, p_store, p_scan) on conflict do nothing;
  get diagnostics n = row_count;
  return case when n > 0 then pts else 0 end;
exception when others then return 0;
end $$;

create or replace function private.points_on_scan() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if tg_op = 'INSERT' then
    if new.store_id is not null then perform private.award_points(new.device_id, 'scan', new.store_id, new.id); end if;
  elsif (old.banana_rating is null and old.display_rating is null) and (new.banana_rating is not null or new.display_rating is not null) then
    perform private.award_points(new.device_id, 'rating', new.store_id, new.id);
  end if;
  return null;
end $$;
drop trigger if exists points_on_scan on public.scans;
create trigger points_on_scan after insert or update of banana_rating, display_rating on public.scans for each row execute function private.points_on_scan();

create or replace function private.points_on_survey() returns trigger language plpgsql security definer set search_path to '' as $$
declare st uuid;
begin
  select s.store_id into st from public.scans s where s.id = new.scan_id and s.device_id = new.device_id;
  if st is not null then perform private.award_points(new.device_id, 'survey', st, new.scan_id); end if;
  return null;
end $$;
drop trigger if exists points_on_survey on public.survey_answers;
create trigger points_on_survey after insert on public.survey_answers for each row execute function private.points_on_survey();

create or replace function private.points_on_quality() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if not coalesce(new.is_sample, false) and new.store_id is not null and new.device_id is not null then
    perform private.award_points(new.device_id, 'quality', new.store_id, new.scan_id);
  end if;
  return null;
end $$;
drop trigger if exists points_on_quality on public.quality_reports;
create trigger points_on_quality after insert on public.quality_reports for each row execute function private.points_on_quality();

-- Balance: points earned within expiry_days, minus rewards that are used or still good today.
-- A reward that expired without being shown at the register gives its points back.
create or replace function private.points_balance(p_device uuid) returns integer
language sql stable security definer set search_path to '' as $$
  with cfg as (select * from public.rewards_settings where id = 1), g as (select private.device_group(p_device) d)
  select greatest(0,
    coalesce((select sum(l.points) from public.points_ledger l, cfg where l.device_id in (select d from g) and l.created_at > now() - make_interval(days => cfg.expiry_days)), 0)
    - coalesce((select sum(r.points) from public.reward_coupons r, cfg where r.device_id in (select d from g) and r.claimed_at > now() - make_interval(days => cfg.expiry_days)
                and (r.status = 'redeemed' or r.shown_at is not null or (r.status = 'claimed' and r.expires_at > now()))), 0))::int;
$$;

create or replace function public.points_status(p_device uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  with cfg as (select * from public.rewards_settings where id = 1)
  select case when p_device is null or not exists (select 1 from public.devices d where d.id = p_device) then null else jsonb_build_object(
    'on', cfg.rewards_on,
    'balance', private.points_balance(p_device),
    'today', coalesce((select sum(l.points) from public.points_ledger l where l.device_id in (select private.device_group(p_device)) and l.points > 0
                        and l.day = (now() at time zone 'America/New_York')::date), 0),
    'rules', jsonb_build_object('scan', cfg.pts_scan, 'survey', cfg.pts_survey, 'rating', cfg.pts_rating, 'quality', cfg.pts_quality,
                                'daily_cap', cfg.daily_cap, 'reward_points', cfg.reward_points, 'reward_value', cfg.reward_value, 'expiry_days', cfg.expiry_days),
    'sponsor', cfg.sponsor_name,
    'account', (select regexp_replace(a.email, '^(.)[^@]*', '\1***') from public.device_accounts da join public.points_accounts a on a.id = da.account_id where da.device_id = p_device),
    'active', (select jsonb_build_object('code', r.code, 'store_id', r.store_id, 'store_name', s.name, 'value', r.value, 'expires_at', r.expires_at, 'shown_at', r.shown_at, 'sponsor', r.sponsor_name)
                 from public.reward_coupons r join public.stores s on s.id = r.store_id
                where r.device_id in (select private.device_group(p_device)) and r.status = 'claimed' and r.expires_at > now() order by r.claimed_at desc limit 1),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'state', s.state) order by s.name)
                          from public.stores s where s.active and s.rewards_accepted), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(h order by h->>'at' desc) from (
        select jsonb_build_object('at', l.created_at, 'kind', l.kind, 'points', l.points, 'store', s.name) h
          from public.points_ledger l left join public.stores s on s.id = l.store_id
         where l.device_id in (select private.device_group(p_device)) order by l.created_at desc limit 20) x), '[]'::jsonb),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('at', r.claimed_at, 'store', s.name, 'points', r.points,
                 'status', case when r.status = 'claimed' and r.expires_at <= now() then (case when r.shown_at is not null then 'shown' else 'expired' end) else r.status end) order by r.claimed_at desc)
                 from public.reward_coupons r join public.stores s on s.id = r.store_id where r.device_id in (select private.device_group(p_device)) and r.claimed_at > now() - interval '90 days'), '[]'::jsonb)
  ) end from cfg;
$$;
grant execute on function public.points_status(uuid) to anon, authenticated;

-- Claim a free-banana reward for today at a store that accepts rewards.
create or replace function public.points_redeem(p_device uuid, p_store uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare cfg public.rewards_settings; s public.stores; bal int; code text; tries int := 0; r public.reward_coupons; acct uuid;
begin
  select * into cfg from public.rewards_settings where id = 1;
  if p_device is null or not exists (select 1 from public.devices d where d.id = p_device) then return jsonb_build_object('ok', false, 'message', 'Open My Banana again and try once more.'); end if;
  if not cfg.rewards_on then return jsonb_build_object('ok', false, 'message', 'Rewards are paused right now.'); end if;
  select * into s from public.stores where id = p_store and active and rewards_accepted;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'That store is not taking free-banana rewards right now.'); end if;
  perform pg_advisory_xact_lock(hashtext(p_device::text));
  if exists (select 1 from public.reward_coupons x where x.device_id in (select private.device_group(p_device)) and x.status = 'claimed' and x.expires_at > now()) then
    return jsonb_build_object('ok', false, 'message', 'You already have a free banana waiting today.');
  end if;
  bal := private.points_balance(p_device);
  if bal < cfg.reward_points then return jsonb_build_object('ok', false, 'message', 'You need ' || (cfg.reward_points - bal) || ' more points.'); end if;
  select account_id into acct from public.device_accounts where device_id = p_device;
  loop
    tries := tries + 1;
    code := 'FB-' || upper(substr(md5(gen_random_uuid()::text), 1, 4)) || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
    begin
      insert into public.reward_coupons(device_id, account_id, store_id, code, points, value, funded_by, sponsor_name, expires_at)
      values (p_device, acct, s.id, code, cfg.reward_points, cfg.reward_value, case when cfg.sponsor_name is null then 'mybanana' else 'sponsor' end, cfg.sponsor_name, private.end_of_today())
      returning * into r;
      exit;
    exception when unique_violation then
      if tries >= 5 then return jsonb_build_object('ok', false, 'message', 'Could not make your reward right now. Try again.'); end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'reward', jsonb_build_object('code', r.code, 'store_id', s.id, 'store_name', s.name, 'value', r.value, 'expires_at', r.expires_at, 'sponsor', r.sponsor_name));
end $$;
grant execute on function public.points_redeem(uuid, uuid) to anon, authenticated;

-- Register sign: show today's free-banana reward for this store (used when the phone has no store coupon there).
create or replace function public.reward_checkout(p_device uuid, p_checkout text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; r public.reward_coupons;
begin
  select * into s from public.stores where coupon_checkout_code = upper(trim(coalesce(p_checkout, ''))) and active;
  if s.id is null then return jsonb_build_object('ok', false); end if;
  select * into r from public.reward_coupons where store_id = s.id and device_id in (select private.device_group(p_device)) and status = 'claimed' and expires_at > now()
   order by claimed_at desc limit 1 for update;
  if r.id is null then return jsonb_build_object('ok', false); end if;
  update public.reward_coupons set shown_at = coalesce(shown_at, now()) where id = r.id;
  return jsonb_build_object('ok', true, 'reward', jsonb_build_object('code', r.code, 'store_name', s.name, 'value', r.value, 'expires_at', r.expires_at,
    'sponsor', r.sponsor_name, 'shown_at', coalesce(r.shown_at, now()), 'barcode', s.reward_register_barcode));
end $$;
grant execute on function public.reward_checkout(uuid, text) to anon, authenticated;

-- Used by the points-account function (service role) after the email code checks out.
create or replace function private.link_points_account(p_device uuid, p_email text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare a uuid;
begin
  insert into public.points_accounts(email) values (lower(trim(p_email))) on conflict (email) do update set email = excluded.email returning id into a;
  insert into public.device_accounts(device_id, account_id) values (p_device, a)
    on conflict (device_id) do update set account_id = excluded.account_id, linked_at = now();
  return a;
end $$;
revoke all on function private.link_points_account(uuid, text) from public, anon, authenticated;
grant execute on function private.link_points_account(uuid, text) to service_role;

-- Admin: rewards given by store and month, for paying stores back.
create or replace function public.rewards_by_store(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when not (select private.is_admin()) then null else coalesce(jsonb_agg(x order by x->>'store'), '[]'::jsonb) end
  from (select jsonb_build_object('store_id', s.id, 'store', s.name,
          'claimed', count(r.*), 'shown', count(r.*) filter (where r.shown_at is not null),
          'value_shown', coalesce(sum(r.value) filter (where r.shown_at is not null), 0),
          'sponsored', count(r.*) filter (where r.funded_by = 'sponsor')) x
          from public.reward_coupons r join public.stores s on s.id = r.store_id
         where (r.claimed_at at time zone 'America/New_York')::date between p_from and p_to
         group by s.id, s.name) y;
$$;
grant execute on function public.rewards_by_store(date, date) to authenticated;
