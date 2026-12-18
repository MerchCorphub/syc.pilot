-- Creators (influencers), creator credit, one-time offer codes, per-store redemption setup, creator pay and payouts.
-- Rules:
--  * A shopper who opens a creator link (mybanana.app/k/<slug>) or enters a creator code gives that creator credit on
--    that phone for 7 days. A newer link or code replaces the older one. No name or email is collected.
--  * App opens, scans, surveys and offer claims made during those 7 days carry the creator id.
--  * Each claimed banana coupon (the free-banana offer) has a one-time code tied to the store and the creator (if any).
--  * Stores mark codes redeemed at the register (scan or type) or later from the store page; basket total is off,
--    optional or required per store. Store staff can reverse a redemption the same day; admin any time.
--  * Pay: a redeemed code earns the creator's rate in effect when it was redeemed, only at the creator's assigned
--    stores, up to the creator's monthly cap (by month redeemed). Reversed codes stop counting.
--  * Admin only: creators, pay rates, payouts and the Social Media reports. Creators never see shopper data.

-- ---------- creators ----------
create table if not exists public.creators (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  platform text not null check (platform in ('tiktok', 'instagram', 'facebook', 'youtube', 'fiverr')),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$'),
  code text not null unique check (code ~ '^[A-Z0-9]{3,16}$'),
  store_ids uuid[] not null default '{}',
  disclosure_confirmed boolean not null default false,
  status text not null default 'active' check (status in ('active', 'paused')),
  pay_rate numeric(6,2) not null default 0 check (pay_rate >= 0 and pay_rate <= 100),
  monthly_cap numeric(9,2) check (monthly_cap is null or monthly_cap >= 0),
  notes text check (notes is null or char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- a link open or code entry on a phone (device may be unknown for a link open before the app saved the phone)
create table if not exists public.creator_touches (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.creators(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  via text not null check (via in ('link', 'code')),
  created_at timestamptz not null default now()
);
create index if not exists creator_touches_device_idx on public.creator_touches(device_id, created_at desc);
create index if not exists creator_touches_creator_idx on public.creator_touches(creator_id, created_at);

-- app opens, scans and surveys credited to a creator (offer claims are on store_coupons.creator_id)
create table if not exists public.creator_events (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.creators(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  event text not null check (event in ('app_open', 'scan', 'survey')),
  ref_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists creator_events_idx on public.creator_events(creator_id, event, created_at);
create unique index if not exists creator_events_once on public.creator_events(event, ref_id) where ref_id is not null;

create table if not exists public.creator_payouts (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references public.creators(id) on delete cascade,
  amount numeric(9,2) not null check (amount > 0 and amount < 100000),
  paid_on date not null,
  method text not null check (char_length(method) between 2 and 40),
  note text check (note is null or char_length(note) <= 300),
  created_by text,
  created_at timestamptz not null default now()
);

-- ---------- store setup and coupon codes ----------
alter table public.stores add column if not exists redeem_method text not null default 'register' check (redeem_method in ('register', 'log_later'));
alter table public.stores add column if not exists redeem_basket text not null default 'optional' check (redeem_basket in ('off', 'optional', 'required'));
grant select (redeem_method, redeem_basket) on public.stores to anon;

alter table public.store_coupons add column if not exists creator_id uuid references public.creators(id) on delete set null;
alter table public.store_coupons add column if not exists creator_rate numeric(6,2);         -- rate earned at redemption (null = not pay-eligible)
alter table public.store_coupons add column if not exists reversed_at timestamptz;
alter table public.store_coupons add column if not exists reversed_by_email text;
alter table public.store_coupons drop constraint if exists store_coupons_redeemed_how_check;
alter table public.store_coupons add constraint store_coupons_redeemed_how_check
  check (redeemed_how is null or redeemed_how in ('store_page', 'shopper_phone_pin', 'register', 'log_later', 'admin'));
create index if not exists store_coupons_creator_idx on public.store_coupons(creator_id, redeemed_at);

create table if not exists public.coupon_redemption_log (
  id bigint generated always as identity primary key,
  coupon_id uuid not null references public.store_coupons(id) on delete cascade,
  action text not null check (action in ('redeemed', 'reversed')),
  basket_total numeric(9,2),
  how text,
  by_email text,
  created_at timestamptz not null default now()
);

-- ---------- RLS: admin only ----------
alter table public.creators enable row level security;
alter table public.creator_touches enable row level security;
alter table public.creator_events enable row level security;
alter table public.creator_payouts enable row level security;
alter table public.coupon_redemption_log enable row level security;
create policy creators_admin on public.creators for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy creator_payouts_admin on public.creator_payouts for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy creator_touches_admin on public.creator_touches for select to authenticated using ((select private.is_admin()));
create policy creator_events_admin on public.creator_events for select to authenticated using ((select private.is_admin()));
create policy coupon_redemption_log_admin on public.coupon_redemption_log for select to authenticated using ((select private.is_admin()));
grant select, insert, update, delete on public.creators, public.creator_payouts to authenticated;
grant select on public.creator_touches, public.creator_events, public.coupon_redemption_log to authenticated;

-- ---------- credit ----------
-- The creator with credit on this phone at time t: the latest link or code in the 7 days before t.
create or replace function private.creator_at(p_device uuid, p_at timestamptz) returns uuid
language sql stable security definer set search_path to '' as $$
  select t.creator_id from public.creator_touches t join public.creators c on c.id = t.creator_id
   where p_device is not null and t.device_id = p_device and t.created_at <= p_at and t.created_at > p_at - interval '7 days'
   order by t.created_at desc limit 1;
$$;

-- Shopper opened a creator link or entered a creator code. Returns the creator's display name only.
create or replace function public.creator_touch(p_device uuid, p_key text, p_via text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare c public.creators; dev uuid := case when exists (select 1 from public.devices d where d.id = p_device) then p_device end; k text := trim(coalesce(p_key, ''));
begin
  if p_via not in ('link', 'code') or k = '' or char_length(k) > 40 then return jsonb_build_object('ok', false); end if;
  if p_via = 'link' then select * into c from public.creators x where x.slug = lower(k);
  else select * into c from public.creators x where x.code = upper(regexp_replace(k, '[^A-Za-z0-9]', '', 'g')); end if;
  if c.id is null then return jsonb_build_object('ok', false, 'message', 'That code was not found. Check the spelling and try again.'); end if;
  if c.status <> 'active' then return jsonb_build_object('ok', false, 'message', 'That code is not active right now.'); end if;
  -- a repeat of the same creator on the same phone within 30 minutes is one touch
  if not exists (select 1 from public.creator_touches t where t.creator_id = c.id and t.via = p_via and dev is not null and t.device_id = dev and t.created_at > now() - interval '30 minutes') then
    insert into public.creator_touches (creator_id, device_id, via) values (c.id, dev, p_via);
  end if;
  return jsonb_build_object('ok', true, 'name', c.name,
    'store', case when cardinality(c.store_ids) = 1 then (select jsonb_build_object('id', s.id, 'name', s.name) from public.stores s where s.id = c.store_ids[1] and s.active) end);
end $$;

-- An app open on a phone with creator credit (one per phone per 30 minutes).
create or replace function public.creator_open(p_device uuid, p_store uuid) returns boolean
language plpgsql security definer set search_path to '' as $$
declare cr uuid := private.creator_at(p_device, now());
begin
  if cr is null then return false; end if;
  if exists (select 1 from public.creator_events e where e.device_id = p_device and e.event = 'app_open' and e.created_at > now() - interval '30 minutes') then return true; end if;
  insert into public.creator_events (creator_id, device_id, store_id, event)
    values (cr, p_device, case when exists (select 1 from public.stores s where s.id = p_store) then p_store end, 'app_open');
  return true;
end $$;

-- Scans and surveys carry the creator automatically.
create or replace function private.creator_on_scan() returns trigger language plpgsql security definer set search_path to '' as $$
declare cr uuid;
begin
  cr := private.creator_at(new.device_id, coalesce(new.created_at, now()));
  if cr is not null then insert into public.creator_events (creator_id, device_id, store_id, event, ref_id) values (cr, new.device_id, new.store_id, 'scan', new.id) on conflict do nothing; end if;
  return new;
exception when others then return new;
end $$;
create or replace function private.creator_on_survey() returns trigger language plpgsql security definer set search_path to '' as $$
declare cr uuid; st uuid;
begin
  cr := private.creator_at(new.device_id, coalesce(new.created_at, now()));
  if cr is not null and new.scan_id is not null then
    select s.store_id into st from public.scans s where s.id = new.scan_id;
    insert into public.creator_events (creator_id, device_id, store_id, event, ref_id) values (cr, new.device_id, st, 'survey', new.scan_id) on conflict do nothing;
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists creator_scan on public.scans;
create trigger creator_scan after insert on public.scans for each row execute function private.creator_on_scan();
drop trigger if exists creator_survey on public.survey_answers;
create trigger creator_survey after insert on public.survey_answers for each row execute function private.creator_on_survey();

-- Offer claims carry the creator (set when the coupon row is made).
create or replace function private.creator_on_coupon() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.creator_id is null then new.creator_id := private.creator_at(new.device_id, coalesce(new.claimed_at, now())); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists creator_coupon on public.store_coupons;
create trigger creator_coupon before insert on public.store_coupons for each row execute function private.creator_on_coupon();

-- ---------- coupon code for the shopper (code + QR) ----------
create or replace function public.coupon_mine(p_device uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'store_id', k.store_id, 'store_name', s.name, 'store_link', s.coupon_link,
           'amount', k.amount, 'min_purchase', k.min_purchase, 'claimed_at', k.claimed_at, 'expires_at', k.expires_at, 'shown_at', k.shown_at,
           'redeem_method', s.redeem_method,
           'status', case when k.status = 'claimed' and k.expires_at <= now() then (case when k.shown_at is not null then 'shown' else 'expired' end) else k.status end)
           order by k.claimed_at desc), '[]'::jsonb)
    from public.store_coupons k join public.stores s on s.id = k.store_id
   where p_device is not null and k.device_id = p_device and k.claimed_at > now() - interval '60 days';
$$;

-- ---------- store: redeem and reverse ----------
create or replace function public.store_redeem_code(p_store uuid, p_code text, p_basket numeric, p_how text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; k public.store_coupons; c public.creators; em text; how text; v_code text := upper(trim(coalesce(p_code, '')));
begin
  if not (select private.can_store(p_store)) then raise exception 'not allowed'; end if;
  select * into s from public.stores where id = p_store;
  -- accept the code as typed, with or without dashes, or the full text read from the QR
  v_code := regexp_replace(v_code, '^.*CODE=', '');
  v_code := regexp_replace(v_code, '[^A-Z0-9]', '', 'g');
  if v_code like 'BN%' and char_length(v_code) = 10 then v_code := 'BN-' || substr(v_code, 3, 4) || '-' || substr(v_code, 7, 4); end if;
  select * into k from public.store_coupons x where x.code = v_code and x.store_id = p_store for update;
  if k.id is null then return jsonb_build_object('ok', false, 'message', 'No code ' || v_code || ' for this store. Check it and try again.'); end if;
  if k.status = 'redeemed' then return jsonb_build_object('ok', false, 'message', 'Already redeemed on ' || to_char(k.redeemed_at at time zone 'America/New_York', 'Mon DD, HH12:MI AM') || '.'); end if;
  if k.status = 'voided' then return jsonb_build_object('ok', false, 'message', 'This code was voided.'); end if;
  how := case when p_how in ('register', 'log_later') then p_how when (select private.is_admin()) then 'admin' else s.redeem_method end;
  if how = 'register' and k.expires_at <= now() then return jsonb_build_object('ok', false, 'message', 'This code expired on ' || to_char(k.expires_at at time zone 'America/New_York', 'Mon DD') || '.'); end if;
  if k.claimed_at < now() - interval '30 days' then return jsonb_build_object('ok', false, 'message', 'This code is more than 30 days old and can no longer be redeemed.'); end if;
  if s.redeem_basket = 'required' and p_basket is null then return jsonb_build_object('ok', false, 'message', 'Enter the basket total.'); end if;
  if p_basket is not null and (p_basket < 0 or p_basket > 5000) then return jsonb_build_object('ok', false, 'message', 'Check the basket total.'); end if;
  if p_basket is not null and p_basket < k.min_purchase then
    return jsonb_build_object('ok', false, 'message', 'The purchase must be at least $' || to_char(k.min_purchase, 'FM999990.00') || ' for this offer.');
  end if;
  select * into c from public.creators x where x.id = k.creator_id;
  select lower(u.email) into em from auth.users u where u.id = (select auth.uid());
  update public.store_coupons set status = 'redeemed', redeemed_at = now(), redeemed_how = how, redeemed_by = (select auth.uid()), redeemed_by_email = em,
         basket_total = case when s.redeem_basket = 'off' then null else round(p_basket, 2) end, reversed_at = null, reversed_by_email = null,
         creator_rate = case when c.id is not null and k.store_id = any(c.store_ids) then c.pay_rate end
   where id = k.id;
  insert into public.coupon_redemption_log (coupon_id, action, basket_total, how, by_email) values (k.id, 'redeemed', case when s.redeem_basket = 'off' then null else round(p_basket, 2) end, how, em);
  return jsonb_build_object('ok', true, 'message', v_code || ' redeemed. Up to $' || to_char(k.amount, 'FM999990.00') || ' off bananas.', 'code', v_code, 'amount', k.amount);
end $$;

create or replace function public.store_reverse_redemption(p_store uuid, p_code text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare k public.store_coupons; em text; adm boolean := (select private.is_admin());
begin
  if not (select private.can_store(p_store)) then raise exception 'not allowed'; end if;
  select * into k from public.store_coupons x where x.code = upper(trim(coalesce(p_code, ''))) and x.store_id = p_store for update;
  if k.id is null or k.status <> 'redeemed' then return jsonb_build_object('ok', false, 'message', 'That code is not redeemed.'); end if;
  if not adm and (k.redeemed_at at time zone 'America/New_York')::date <> (now() at time zone 'America/New_York')::date then
    return jsonb_build_object('ok', false, 'message', 'Store staff can reverse a redemption only on the same day. Ask My Banana to reverse it.');
  end if;
  select lower(u.email) into em from auth.users u where u.id = (select auth.uid());
  update public.store_coupons set status = 'claimed', redeemed_at = null, redeemed_how = null, redeemed_by = null, redeemed_by_email = null,
         basket_total = null, creator_rate = null, reversed_at = now(), reversed_by_email = em where id = k.id;
  insert into public.coupon_redemption_log (coupon_id, action, how, by_email) values (k.id, 'reversed', case when adm then 'admin' else 'store' end, em);
  return jsonb_build_object('ok', true, 'message', k.code || ' is no longer redeemed.');
end $$;

-- Codes for the store page: last 30 days, newest first.
create or replace function public.store_codes(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare s public.stores; adm boolean := (select private.is_admin()); today date := (now() at time zone 'America/New_York')::date;
begin
  if not (select private.can_store(p_store)) then raise exception 'not allowed'; end if;
  select * into s from public.stores where id = p_store;
  return jsonb_build_object('redeem_method', s.redeem_method, 'redeem_basket', s.redeem_basket,
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', k.code, 'claimed_at', k.claimed_at, 'expires_at', k.expires_at, 'min_purchase', k.min_purchase,
        'status', case when k.status = 'claimed' and k.expires_at <= now() then 'expired' else k.status end,
        'redeemed_at', k.redeemed_at, 'basket_total', k.basket_total, 'how', k.redeemed_how, 'reversed_at', k.reversed_at,
        'can_undo', k.status = 'redeemed' and (adm or (k.redeemed_at at time zone 'America/New_York')::date = today)) order by k.claimed_at desc)
      from public.store_coupons k where k.store_id = p_store and k.claimed_at > now() - interval '30 days'), '[]'));
end $$;

-- Manager or admin sets how the store redeems codes.
create or replace function public.store_set_redeem(p_store uuid, p_method text, p_basket text) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if not ((select private.is_admin()) or private.store_role(p_store) = 'manager') then raise exception 'not allowed'; end if;
  if p_method not in ('register', 'log_later') or p_basket not in ('off', 'optional', 'required') then return jsonb_build_object('ok', false, 'message', 'Pick a valid option.'); end if;
  update public.stores set redeem_method = p_method, redeem_basket = p_basket where id = p_store;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- admin: Social Media reports, pay and statements ----------
-- Earned (all time): per month redeemed, sum of rates on pay-eligible codes, capped by the monthly cap.
create or replace function private.creator_earned(p_creator uuid, p_until timestamptz default 'infinity') returns numeric
language sql stable security definer set search_path to '' as $$
  select coalesce(sum(case when c.monthly_cap is null then m.amt else least(m.amt, c.monthly_cap) end), 0)
    from (select date_trunc('month', k.redeemed_at at time zone 'America/New_York') mon, sum(k.creator_rate) amt
            from public.store_coupons k where k.creator_id = p_creator and k.status = 'redeemed' and k.creator_rate is not null and k.redeemed_at <= p_until group by 1) m
    cross join (select x.monthly_cap from public.creators x where x.id = p_creator) c;
$$;

create or replace function public.creator_stats(p_from date, p_to date, p_store uuid) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare f timestamptz := (coalesce(p_from, current_date - 30)::timestamp at time zone 'America/New_York'); t timestamptz := ((coalesce(p_to, current_date) + 1)::timestamp at time zone 'America/New_York');
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'platform', c.platform, 'slug', c.slug, 'code', c.code, 'store_ids', c.store_ids, 'disclosure_confirmed', c.disclosure_confirmed,
      'status', c.status, 'pay_rate', c.pay_rate, 'monthly_cap', c.monthly_cap, 'notes', c.notes,
      'link_opens', (select count(*) from public.creator_touches x where x.creator_id = c.id and x.via = 'link' and x.created_at >= f and x.created_at < t),
      'code_entries', (select count(*) from public.creator_touches x where x.creator_id = c.id and x.via = 'code' and x.created_at >= f and x.created_at < t),
      'app_opens', (select count(*) from public.creator_events e where e.creator_id = c.id and e.event = 'app_open' and e.created_at >= f and e.created_at < t and (p_store is null or e.store_id = p_store)),
      'scans', (select count(*) from public.creator_events e where e.creator_id = c.id and e.event = 'scan' and e.created_at >= f and e.created_at < t and (p_store is null or e.store_id = p_store)),
      'surveys', (select count(*) from public.creator_events e where e.creator_id = c.id and e.event = 'survey' and e.created_at >= f and e.created_at < t and (p_store is null or e.store_id = p_store)),
      'offers_claimed', (select count(*) from public.store_coupons k where k.creator_id = c.id and k.claimed_at >= f and k.claimed_at < t and (p_store is null or k.store_id = p_store)),
      'codes_redeemed', (select count(*) from public.store_coupons k where k.creator_id = c.id and k.status = 'redeemed' and k.redeemed_at >= f and k.redeemed_at < t and (p_store is null or k.store_id = p_store)),
      'basket_total', (select coalesce(sum(k.basket_total), 0) from public.store_coupons k where k.creator_id = c.id and k.status = 'redeemed' and k.redeemed_at >= f and k.redeemed_at < t and (p_store is null or k.store_id = p_store)),
      'baskets', (select count(k.basket_total) from public.store_coupons k where k.creator_id = c.id and k.status = 'redeemed' and k.redeemed_at >= f and k.redeemed_at < t and (p_store is null or k.store_id = p_store)),
      'earned_to_date', private.creator_earned(c.id),
      'paid_to_date', (select coalesce(sum(p.amount), 0) from public.creator_payouts p where p.creator_id = c.id),
      'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'amount', p.amount, 'paid_on', p.paid_on, 'method', p.method, 'note', p.note) order by p.paid_on desc, p.created_at desc)
                   from public.creator_payouts p where p.creator_id = c.id), '[]')
    ) order by c.status, c.name) from public.creators c), '[]');
end $$;

-- Monthly statement for one creator: redeemed codes (no shopper data), payouts, totals.
create or replace function public.creator_statement(p_creator uuid, p_month date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare c public.creators; m date := date_trunc('month', coalesce(p_month, current_date))::date;
  f timestamptz := (m::timestamp at time zone 'America/New_York'); t timestamptz := ((m + interval '1 month')::timestamp at time zone 'America/New_York'); raw numeric; earned numeric;
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  select * into c from public.creators where id = p_creator;
  if c.id is null then return null; end if;
  select coalesce(sum(k.creator_rate), 0) into raw from public.store_coupons k where k.creator_id = c.id and k.status = 'redeemed' and k.creator_rate is not null and k.redeemed_at >= f and k.redeemed_at < t;
  earned := case when c.monthly_cap is null then raw else least(raw, c.monthly_cap) end;
  return jsonb_build_object('creator', c.name, 'code', c.code, 'month', to_char(m, 'YYYY-MM'), 'rate_now', c.pay_rate, 'monthly_cap', c.monthly_cap,
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', k.code, 'store', s.name, 'redeemed_at', k.redeemed_at, 'basket_total', k.basket_total,
        'rate', k.creator_rate, 'pay_eligible', k.creator_rate is not null) order by k.redeemed_at)
      from public.store_coupons k join public.stores s on s.id = k.store_id where k.creator_id = c.id and k.status = 'redeemed' and k.redeemed_at >= f and k.redeemed_at < t), '[]'),
    'earned_before_cap', raw, 'earned', earned,
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('amount', p.amount, 'paid_on', p.paid_on, 'method', p.method, 'note', p.note) order by p.paid_on)
      from public.creator_payouts p where p.creator_id = c.id and p.paid_on >= m and p.paid_on < (m + interval '1 month')::date), '[]'),
    'earned_to_date', private.creator_earned(c.id, t),
    'paid_to_date', (select coalesce(sum(p.amount), 0) from public.creator_payouts p where p.creator_id = c.id and p.paid_on < (m + interval '1 month')::date));
end $$;

-- ---------- grants ----------
revoke execute on function public.creator_touch(uuid, text, text), public.creator_open(uuid, uuid), public.store_redeem_code(uuid, text, numeric, text),
  public.store_reverse_redemption(uuid, text), public.store_codes(uuid), public.store_set_redeem(uuid, text, text),
  public.creator_stats(date, date, uuid), public.creator_statement(uuid, date) from public, anon, authenticated;
grant execute on function public.creator_touch(uuid, text, text), public.creator_open(uuid, uuid) to anon, authenticated;
grant execute on function public.store_redeem_code(uuid, text, numeric, text), public.store_reverse_redemption(uuid, text), public.store_codes(uuid),
  public.store_set_redeem(uuid, text, text), public.creator_stats(date, date, uuid), public.creator_statement(uuid, date) to authenticated;
revoke execute on function private.creator_at(uuid, timestamptz), private.creator_earned(uuid, timestamptz) from public, anon, authenticated;
