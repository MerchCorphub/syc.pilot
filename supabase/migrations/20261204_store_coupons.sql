-- Banana coupons that bring shoppers in.
-- A store releases banana coupons; shoppers near the store claim one on their phone and use it at the register
-- with the store's minimum purchase. The store pays only for redeemed coupons: 10% of its minimum purchase each.
-- Pilot: a $500 setup payment is held as credit and coupon charges come off it. After the pilot, each month the store
-- pays the greater of the monthly minimum ($150) or its coupon charges. Unused credit carries over.
-- Rules kept: shoppers are never signed in and use guarded functions; a store sees only its own store; admins see all.

-- 1. Coupon terms on each store. The store sets the coupon amount, minimum purchase and how long a claimed coupon lasts.
--    My Banana (admin) switches coupons on and sets the rate, the pilot dates and the monthly minimum.
alter table public.stores add column if not exists coupons_on boolean not null default false;
alter table public.stores add column if not exists coupon_amount numeric(6,2) not null default 2.50 check (coupon_amount > 0 and coupon_amount <= 20);
alter table public.stores add column if not exists coupon_min_purchase numeric(7,2) not null default 15 check (coupon_min_purchase >= 10 and coupon_min_purchase <= 500);
alter table public.stores add column if not exists coupon_valid_days smallint not null default 2 check (coupon_valid_days between 1 and 7);
alter table public.stores add column if not exists coupon_fee_rate numeric(5,4) not null default 0.10 check (coupon_fee_rate >= 0 and coupon_fee_rate <= 1);
alter table public.stores add column if not exists coupon_pilot_starts date;
alter table public.stores add column if not exists coupon_pilot_ends date;
alter table public.stores add column if not exists coupon_monthly_minimum numeric(8,2) not null default 150 check (coupon_monthly_minimum >= 0);

-- The store's redemption PIN, kept apart from stores (shoppers can read active stores) and stored only as a hash.
create table if not exists public.store_coupon_secrets (
  store_id uuid primary key references public.stores(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.store_coupon_secrets enable row level security;
-- no policies: only the functions below (security definer) read or write it

-- 2. Coupon releases: each time a manager adds coupons.
create table if not exists public.coupon_releases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 1000),
  note text check (note is null or char_length(note) <= 120),
  released_by uuid,
  released_by_email text,
  created_at timestamptz not null default now()
);
create index if not exists coupon_releases_store on public.coupon_releases(store_id, created_at desc);
alter table public.coupon_releases enable row level security;
drop policy if exists coupon_releases_read on public.coupon_releases;
create policy coupon_releases_read on public.coupon_releases for select to authenticated
  using ((select private.can_store(coupon_releases.store_id)));
drop policy if exists coupon_releases_admin on public.coupon_releases;
create policy coupon_releases_admin on public.coupon_releases for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.coupon_releases to authenticated;
grant insert, update, delete on public.coupon_releases to authenticated;

-- 3. Coupons claimed by shoppers. Terms are copied at claim time, so later changes never alter a coupon in hand.
create table if not exists public.store_coupons (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  device_id uuid not null,
  code text not null unique,
  amount numeric(6,2) not null,
  min_purchase numeric(7,2) not null,
  fee numeric(6,2) not null,
  claimed_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'claimed' check (status in ('claimed', 'redeemed', 'voided')),
  redeemed_at timestamptz,
  basket_total numeric(9,2),
  redeemed_how text check (redeemed_how is null or redeemed_how in ('store_page', 'shopper_phone_pin')),
  redeemed_by uuid,
  redeemed_by_email text,
  pin_tries smallint not null default 0,
  pin_locked_until timestamptz
);
create index if not exists store_coupons_store on public.store_coupons(store_id, claimed_at desc);
create index if not exists store_coupons_device on public.store_coupons(device_id, claimed_at desc);
alter table public.store_coupons enable row level security;
drop policy if exists store_coupons_store_read on public.store_coupons;
create policy store_coupons_store_read on public.store_coupons for select to authenticated
  using ((select private.can_store(store_coupons.store_id)));
drop policy if exists store_coupons_admin on public.store_coupons;
create policy store_coupons_admin on public.store_coupons for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.store_coupons to authenticated;
grant insert, update, delete on public.store_coupons to authenticated;

-- 4. The store's coupon credit account. Positive amounts add credit (setup payment, payments);
--    negative amounts use it (coupon charges, monthly minimum top-ups). Balance below zero = the store owes that much.
create table if not exists public.coupon_ledger (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('setup_payment', 'payment', 'coupon_charge', 'minimum_topup', 'adjustment')),
  amount numeric(9,2) not null,
  coupon_id uuid unique references public.store_coupons(id) on delete set null,
  period date,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists coupon_ledger_one_topup on public.coupon_ledger(store_id, period) where kind = 'minimum_topup';
create index if not exists coupon_ledger_store on public.coupon_ledger(store_id, created_at desc);
alter table public.coupon_ledger enable row level security;
drop policy if exists coupon_ledger_store_read on public.coupon_ledger;
create policy coupon_ledger_store_read on public.coupon_ledger for select to authenticated
  using ((select private.can_store(coupon_ledger.store_id)));
drop policy if exists coupon_ledger_admin on public.coupon_ledger;
create policy coupon_ledger_admin on public.coupon_ledger for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.coupon_ledger to authenticated;
grant insert, update, delete on public.coupon_ledger to authenticated;

-- ---------- helpers ----------
-- Coupons a store still has to give out: released, minus claims that are used or still good.
-- A claimed coupon that expires unused goes back to the store's count.
create or replace function private.coupons_left(p_store uuid) returns integer
language sql stable security definer set search_path to '' as $$
  select greatest(0,
    coalesce((select sum(quantity) from public.coupon_releases where store_id = p_store), 0)
    - (select count(*) from public.store_coupons k
        where k.store_id = p_store and (k.status = 'redeemed' or (k.status = 'claimed' and k.expires_at > now())))
  )::integer;
$$;

create or replace function private.store_role(p_store uuid) returns text
language sql stable security definer set search_path to '' as $$
  select case when (select private.is_admin()) then 'admin'
              else (select case when bool_or(su.role = 'manager') then 'manager' when count(*) > 0 then 'staff' end
                      from public.store_users su join auth.users u on lower(u.email) = su.email
                     where su.store_id = p_store and u.id = (select auth.uid()) and u.email_confirmed_at is not null) end;
$$;

-- Marks a coupon used and posts its charge. Shared by both ways of redeeming.
create or replace function private.redeem_coupon(k public.store_coupons, p_basket numeric, p_how text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare em text;
begin
  if k.status = 'redeemed' then
    return jsonb_build_object('ok', false, 'message', 'Already used on ' || to_char(k.redeemed_at at time zone 'America/New_York', 'Mon DD, HH12:MI AM') || '.');
  end if;
  if k.status = 'voided' then return jsonb_build_object('ok', false, 'message', 'This coupon was voided and cannot be used.'); end if;
  if k.expires_at <= now() then return jsonb_build_object('ok', false, 'message', 'This coupon expired on ' || to_char(k.expires_at at time zone 'America/New_York', 'Mon DD, HH12:MI AM') || '.'); end if;
  if p_basket is null or p_basket < k.min_purchase then
    return jsonb_build_object('ok', false, 'message', 'The purchase must be at least $' || to_char(k.min_purchase, 'FM999990.00') || ' before the coupon.');
  end if;
  if p_basket > 5000 then return jsonb_build_object('ok', false, 'message', 'Check the purchase total and try again.'); end if;
  select u.email into em from auth.users u where u.id = (select auth.uid());
  update public.store_coupons set status = 'redeemed', redeemed_at = now(), basket_total = round(p_basket, 2), redeemed_how = p_how,
         redeemed_by = (select auth.uid()), redeemed_by_email = em, pin_tries = 0, pin_locked_until = null
   where id = k.id;
  insert into public.coupon_ledger (store_id, kind, amount, coupon_id, period, note, created_by)
  values (k.store_id, 'coupon_charge', -k.fee, k.id, date_trunc('month', now() at time zone 'America/New_York')::date,
          'Coupon ' || k.code, (select auth.uid()));
  return jsonb_build_object('ok', true, 'message', k.code || ' used. Take $' || to_char(k.amount, 'FM999990.00') || ' off the bananas.',
                            'amount', k.amount, 'code', k.code);
end $$;
revoke all on function private.coupons_left(uuid) from public, anon;
revoke all on function private.store_role(uuid) from public, anon;
revoke all on function private.redeem_coupon(public.store_coupons, numeric, text) from public, anon;

-- ---------- shopper (never signed in) ----------
-- Stores taking part, with the coupons they have left right now.
create or replace function public.coupon_stores() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'state', s.state, 'zip', s.zip,
           'amount', s.coupon_amount, 'min_purchase', s.coupon_min_purchase, 'valid_days', s.coupon_valid_days,
           'left', private.coupons_left(s.id))
           order by (private.coupons_left(s.id) > 0) desc, s.name), '[]'::jsonb)
    from public.stores s where s.active and s.coupons_on;
$$;

-- Claim a coupon at a store. One coupon per phone per store per 7 days.
create or replace function public.coupon_claim(p_device uuid, p_store uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; k public.store_coupons; code text; tries int := 0; last timestamptz;
begin
  if p_device is null or not exists (select 1 from public.devices d where d.id = p_device) then
    return jsonb_build_object('ok', false, 'message', 'Open My Banana again and try once more.');
  end if;
  select * into s from public.stores where id = p_store and active and coupons_on for update;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'This store is not offering coupons right now.'); end if;
  select * into k from public.store_coupons
   where store_id = p_store and device_id = p_device and status = 'claimed' and expires_at > now()
   order by claimed_at desc limit 1;
  if k.id is not null then return jsonb_build_object('ok', true, 'already', true, 'coupon', to_jsonb(k) - 'device_id' - 'pin_tries' - 'pin_locked_until' || jsonb_build_object('store_name', s.name)); end if;
  select max(claimed_at) into last from public.store_coupons where store_id = p_store and device_id = p_device and status <> 'voided';
  if last is not null and last > now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'message', 'One coupon per phone at this store each week. Try again after ' ||
      to_char((last + interval '7 days') at time zone 'America/New_York', 'Mon DD') || '.');
  end if;
  if private.coupons_left(p_store) < 1 then return jsonb_build_object('ok', false, 'message', 'This store has no coupons left right now.'); end if;
  loop
    tries := tries + 1;
    code := 'BN-' || upper(substr(md5(gen_random_uuid()::text), 1, 4)) || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
    begin
      insert into public.store_coupons (store_id, device_id, code, amount, min_purchase, fee, expires_at)
      values (s.id, p_device, code, s.coupon_amount, s.coupon_min_purchase, round(s.coupon_min_purchase * s.coupon_fee_rate, 2),
              ((date_trunc('day', now() at time zone 'America/New_York') + make_interval(days => s.coupon_valid_days)) at time zone 'America/New_York'))
      returning * into k;
      exit;
    exception when unique_violation then
      if tries >= 5 then return jsonb_build_object('ok', false, 'message', 'Could not make a coupon right now. Try again.'); end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'coupon', to_jsonb(k) - 'device_id' - 'pin_tries' - 'pin_locked_until' || jsonb_build_object('store_name', s.name));
end $$;

-- The coupons on this phone.
create or replace function public.coupon_mine(p_device uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'code', k.code, 'store_id', k.store_id, 'store_name', s.name,
           'amount', k.amount, 'min_purchase', k.min_purchase, 'claimed_at', k.claimed_at, 'expires_at', k.expires_at,
           'status', case when k.status = 'claimed' and k.expires_at <= now() then 'expired' else k.status end,
           'redeemed_at', k.redeemed_at) order by k.claimed_at desc), '[]'::jsonb)
    from public.store_coupons k join public.stores s on s.id = k.store_id
   where p_device is not null and k.device_id = p_device and k.claimed_at > now() - interval '60 days';
$$;

-- The cashier redeems on the shopper's phone with the store's PIN. Five wrong PINs lock that coupon for 15 minutes.
create or replace function public.coupon_redeem_with_pin(p_device uuid, p_code text, p_pin text, p_basket numeric) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare k public.store_coupons; h text;
begin
  select * into k from public.store_coupons where code = upper(trim(p_code)) and device_id = p_device for update;
  if k.id is null then return jsonb_build_object('ok', false, 'message', 'No coupon with that code on this phone.'); end if;
  if k.pin_locked_until is not null and k.pin_locked_until > now() then
    return jsonb_build_object('ok', false, 'message', 'Too many wrong PINs. Try again after ' || to_char(k.pin_locked_until at time zone 'America/New_York', 'HH12:MI AM') || ', or redeem on the store page.');
  end if;
  select pin_hash into h from public.store_coupon_secrets where store_id = k.store_id;
  if h is null then return jsonb_build_object('ok', false, 'message', 'This store has not set a PIN yet. Redeem it on the store page.'); end if;
  if p_pin is null or extensions.crypt(trim(p_pin), h) <> h then
    update public.store_coupons set pin_tries = pin_tries + 1,
           pin_locked_until = case when pin_tries + 1 >= 5 then now() + interval '15 minutes' else null end
     where id = k.id;
    return jsonb_build_object('ok', false, 'message', 'That PIN is not right.');
  end if;
  return private.redeem_coupon(k, p_basket, 'shopper_phone_pin');
end $$;

-- ---------- store (signed in) ----------
create or replace function public.store_coupon_redeem(p_store uuid, p_code text, p_basket numeric) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare k public.store_coupons;
begin
  if not (select private.can_store(p_store)) then return jsonb_build_object('ok', false, 'message', 'Not allowed for this store.'); end if;
  select * into k from public.store_coupons where code = upper(trim(p_code)) for update;
  if k.id is null then return jsonb_build_object('ok', false, 'message', 'No coupon has that code.'); end if;
  if k.store_id <> p_store then return jsonb_build_object('ok', false, 'message', 'This coupon is for another store.'); end if;
  return private.redeem_coupon(k, p_basket, 'store_page');
end $$;

create or replace function public.store_release_coupons(p_store uuid, p_quantity integer, p_note text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare em text;
begin
  if private.store_role(p_store) not in ('manager', 'admin') then return jsonb_build_object('ok', false, 'message', 'Only a store manager can add coupons.'); end if;
  if not exists (select 1 from public.stores where id = p_store and coupons_on) then return jsonb_build_object('ok', false, 'message', 'Coupons are not switched on for this store yet.'); end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 1000 then return jsonb_build_object('ok', false, 'message', 'Add between 1 and 1,000 coupons at a time.'); end if;
  select u.email into em from auth.users u where u.id = (select auth.uid());
  insert into public.coupon_releases (store_id, quantity, note, released_by, released_by_email)
  values (p_store, p_quantity, nullif(left(trim(coalesce(p_note, '')), 120), ''), (select auth.uid()), em);
  return jsonb_build_object('ok', true, 'left', private.coupons_left(p_store));
end $$;

create or replace function public.store_set_coupon_terms(p_store uuid, p_amount numeric, p_min numeric, p_valid_days integer) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if private.store_role(p_store) not in ('manager', 'admin') then return jsonb_build_object('ok', false, 'message', 'Only a store manager can change coupon terms.'); end if;
  if p_min is null or p_min < 10 then return jsonb_build_object('ok', false, 'message', 'The minimum purchase can''t be lower than $10.'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 20 then return jsonb_build_object('ok', false, 'message', 'Set a coupon amount between $0.01 and $20.'); end if;
  if p_amount >= p_min then return jsonb_build_object('ok', false, 'message', 'The coupon must be less than the minimum purchase.'); end if;
  if p_valid_days is null or p_valid_days < 1 or p_valid_days > 7 then return jsonb_build_object('ok', false, 'message', 'Coupons can last 1 to 7 days.'); end if;
  update public.stores set coupon_amount = round(p_amount, 2), coupon_min_purchase = round(p_min, 2), coupon_valid_days = p_valid_days where id = p_store;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.store_set_coupon_pin(p_store uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if private.store_role(p_store) not in ('manager', 'admin') then return jsonb_build_object('ok', false, 'message', 'Only a store manager can set the PIN.'); end if;
  if p_pin is null or trim(p_pin) !~ '^[0-9]{4,6}$' then return jsonb_build_object('ok', false, 'message', 'Use a PIN of 4 to 6 digits.'); end if;
  insert into public.store_coupon_secrets (store_id, pin_hash, updated_at) values (p_store, extensions.crypt(trim(p_pin), extensions.gen_salt('bf')), now())
  on conflict (store_id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Everything the store's Coupons tab and the admin statement need, for one month (first day of the month, New York time).
create or replace function public.store_coupon_summary(p_store uuid, p_month date default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare s public.stores; m date; m_end date; tz text := 'America/New_York'; res jsonb;
begin
  if not (select private.can_store(p_store)) then return null; end if;
  select * into s from public.stores where id = p_store;
  m := date_trunc('month', coalesce(p_month, (now() at time zone tz)::date))::date;
  m_end := (m + interval '1 month')::date;
  select jsonb_build_object(
    'store', jsonb_build_object('id', s.id, 'name', s.name, 'coupons_on', s.coupons_on, 'amount', s.coupon_amount,
      'min_purchase', s.coupon_min_purchase, 'valid_days', s.coupon_valid_days, 'fee_rate', s.coupon_fee_rate,
      'fee', round(s.coupon_min_purchase * s.coupon_fee_rate, 2), 'pilot_starts', s.coupon_pilot_starts, 'pilot_ends', s.coupon_pilot_ends,
      'monthly_minimum', s.coupon_monthly_minimum, 'pin_set', exists (select 1 from public.store_coupon_secrets x where x.store_id = s.id)),
    'role', private.store_role(p_store),
    'left', private.coupons_left(p_store),
    'month', m,
    'released', (select coalesce(sum(quantity), 0) from public.coupon_releases r where r.store_id = p_store and (r.created_at at time zone tz)::date >= m and (r.created_at at time zone tz)::date < m_end),
    'claimed', (select count(*) from public.store_coupons k where k.store_id = p_store and (k.claimed_at at time zone tz)::date >= m and (k.claimed_at at time zone tz)::date < m_end),
    'redeemed', (select count(*) from public.store_coupons k where k.store_id = p_store and k.status = 'redeemed' and (k.redeemed_at at time zone tz)::date >= m and (k.redeemed_at at time zone tz)::date < m_end),
    'shopper_spend', (select coalesce(sum(basket_total), 0) from public.store_coupons k where k.store_id = p_store and k.status = 'redeemed' and (k.redeemed_at at time zone tz)::date >= m and (k.redeemed_at at time zone tz)::date < m_end),
    'discounts', (select coalesce(sum(amount), 0) from public.store_coupons k where k.store_id = p_store and k.status = 'redeemed' and (k.redeemed_at at time zone tz)::date >= m and (k.redeemed_at at time zone tz)::date < m_end),
    'charges', (select coalesce(-sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store and l.kind = 'coupon_charge' and l.period = m),
    'topup', (select coalesce(-sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store and l.kind = 'minimum_topup' and l.period = m),
    'balance', (select coalesce(sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store),
    'balance_at_month_start', (select coalesce(sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store and (l.created_at at time zone tz)::date < m and kind <> 'minimum_topup')
                              + (select coalesce(sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store and kind = 'minimum_topup' and l.period < m),
    'recent', (select coalesce(jsonb_agg(x order by x->>'claimed_at' desc), '[]'::jsonb) from (
        select jsonb_build_object('code', k.code, 'amount', k.amount, 'min_purchase', k.min_purchase, 'fee', k.fee, 'claimed_at', k.claimed_at,
               'expires_at', k.expires_at, 'status', case when k.status = 'claimed' and k.expires_at <= now() then 'expired' else k.status end,
               'redeemed_at', k.redeemed_at, 'basket_total', k.basket_total, 'redeemed_by_email', k.redeemed_by_email) x
          from public.store_coupons k where k.store_id = p_store order by k.claimed_at desc limit 50) t),
    'releases', (select coalesce(jsonb_agg(jsonb_build_object('quantity', r.quantity, 'note', r.note, 'at', r.created_at, 'by', r.released_by_email) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.coupon_releases where store_id = p_store order by created_at desc limit 20) r),
    'ledger', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'amount', l.amount, 'period', l.period, 'note', l.note, 'at', l.created_at) order by l.created_at desc), '[]'::jsonb)
                 from (select * from public.coupon_ledger where store_id = p_store and kind <> 'coupon_charge' order by created_at desc limit 50) l)
  ) into res;
  return res;
end $$;

-- ---------- admin ----------
-- Close a month after the pilot: if coupon charges were under the monthly minimum, post the difference.
-- Months that start on or before the pilot's last day are skipped. Safe to run more than once.
create or replace function public.admin_close_coupon_month(p_store uuid, p_month date) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; m date; charged numeric; diff numeric;
begin
  if not (select private.is_admin()) then return jsonb_build_object('ok', false, 'message', 'Admins only.'); end if;
  select * into s from public.stores where id = p_store;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'No such store.'); end if;
  m := date_trunc('month', p_month)::date;
  if (m + interval '1 month')::date > (now() at time zone 'America/New_York')::date then
    return jsonb_build_object('ok', false, 'message', 'That month is not over yet.');
  end if;
  if s.coupon_pilot_ends is null or m <= s.coupon_pilot_ends then
    return jsonb_build_object('ok', true, 'message', 'Pilot month: no monthly minimum.', 'topup', 0);
  end if;
  if exists (select 1 from public.coupon_ledger where store_id = p_store and kind = 'minimum_topup' and period = m) then
    return jsonb_build_object('ok', true, 'message', 'This month is already closed.');
  end if;
  select coalesce(-sum(amount), 0) into charged from public.coupon_ledger where store_id = p_store and kind = 'coupon_charge' and period = m;
  diff := greatest(0, s.coupon_monthly_minimum - charged);
  insert into public.coupon_ledger (store_id, kind, amount, period, note, created_by)
  values (p_store, 'minimum_topup', -diff, m, 'Monthly minimum $' || to_char(s.coupon_monthly_minimum, 'FM999990.00') || ', coupon charges $' || to_char(charged, 'FM999990.00'), (select auth.uid()));
  return jsonb_build_object('ok', true, 'message', case when diff > 0 then 'Added $' || to_char(diff, 'FM999990.00') || ' to reach the monthly minimum.' else 'Coupon charges met the minimum. Nothing added.' end, 'topup', diff);
end $$;

revoke all on function public.coupon_stores() from public;
revoke all on function public.coupon_claim(uuid, uuid) from public;
revoke all on function public.coupon_mine(uuid) from public;
revoke all on function public.coupon_redeem_with_pin(uuid, text, text, numeric) from public;
revoke all on function public.store_coupon_redeem(uuid, text, numeric) from public, anon;
revoke all on function public.store_release_coupons(uuid, integer, text) from public, anon;
revoke all on function public.store_set_coupon_terms(uuid, numeric, numeric, integer) from public, anon;
revoke all on function public.store_set_coupon_pin(uuid, text) from public, anon;
revoke all on function public.store_coupon_summary(uuid, date) from public, anon;
revoke all on function public.admin_close_coupon_month(uuid, date) from public, anon;
grant execute on function public.coupon_stores() to anon, authenticated;
grant execute on function public.coupon_claim(uuid, uuid) to anon, authenticated;
grant execute on function public.coupon_mine(uuid) to anon, authenticated;
grant execute on function public.coupon_redeem_with_pin(uuid, text, text, numeric) to anon, authenticated;
grant execute on function public.store_coupon_redeem(uuid, text, numeric) to authenticated;
grant execute on function public.store_release_coupons(uuid, integer, text) to authenticated;
grant execute on function public.store_set_coupon_terms(uuid, numeric, numeric, integer) to authenticated;
grant execute on function public.store_set_coupon_pin(uuid, text) to authenticated;
grant execute on function public.store_coupon_summary(uuid, date) to authenticated;
grant execute on function public.admin_close_coupon_month(uuid, date) to authenticated;

-- my_stores now also says whether coupons are on, so the store page can show the Coupons tab.
drop function if exists public.my_stores();
create or replace function public.my_stores() returns table (id uuid, name text, city text, state text, role text, brand_name text, offers_mode text, retailer text, region text, coupons_on boolean)
language sql stable security definer set search_path to '' as $$
  select s.id, s.name, s.city, s.state,
         coalesce((select case when bool_or(su.role = 'manager') then 'manager' else 'staff' end
                     from public.store_users su join auth.users u on lower(u.email) = su.email
                    where su.store_id = s.id and u.id = (select auth.uid()) having count(*) > 0), 'admin'),
         b.name, s.offers_mode, s.retailer, s.region, s.coupons_on
    from public.stores s left join public.brands b on b.id = s.brand_id
   where s.id in (select private.my_store_ids())
   order by s.name;
$$;
revoke all on function public.my_stores() from public;
grant execute on function public.my_stores() to authenticated;
