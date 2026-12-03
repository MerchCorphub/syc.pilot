-- Banana coupons, part 3: in-store unlock, register barcode, and true-ups from the store's register report.
-- How it works now:
--  * A shopper unlocks a coupon by scanning the QR sign at the store's banana display (unlock code). Good the same day.
--  * At checkout the shopper scans the QR sign by the register (checkout code). Only then does the app show the
--    store's own register barcode, which the cashier scans like any store coupon. The register applies the discount.
--  * Billing comes from the store's register report: redemptions x rate (10% of the store's minimum purchase).
--    Pilot (first 90 days): no monthly fee; the $500 setup fee is credited toward coupon charges; true-up at day 90.
--    After the pilot: $150 a month covers $150 of coupon charges; each quarter the store pays charges above that.
--  * The app's own counts (unlocked, shown at the register) are kept beside the register report as a check.

-- 1. Codes and the register barcode on each store.
alter table public.stores add column if not exists coupon_unlock_code text
  default upper(substr(md5(gen_random_uuid()::text), 1, 8));
alter table public.stores add column if not exists coupon_checkout_code text
  default upper(substr(md5(gen_random_uuid()::text), 1, 8));
update public.stores set coupon_unlock_code = upper(substr(md5(gen_random_uuid()::text), 1, 8)) where coupon_unlock_code is null;
update public.stores set coupon_checkout_code = upper(substr(md5(gen_random_uuid()::text), 1, 8)) where coupon_checkout_code is null;
alter table public.stores alter column coupon_unlock_code set not null;
alter table public.stores alter column coupon_checkout_code set not null;
alter table public.stores add column if not exists coupon_register_barcode text
  check (coupon_register_barcode is null or coupon_register_barcode ~ '^[0-9]{12,13}$');

-- The secret codes must not be readable by shoppers (anyone can read active stores), so hide those two columns.
revoke select on public.stores from anon;
grant select (id, name, city, state, zip, active, created_at, retailer, brands_may_see, brand_id, offers_mode, region, supplier,
  delivery_days, order_every_days, ripening_days, coupons_on, coupon_amount, coupon_min_purchase, coupon_valid_days, coupon_fee_rate,
  coupon_pilot_starts, coupon_pilot_ends, coupon_monthly_minimum, coupon_link, lat, lng, coupon_register_barcode) on public.stores to anon;

-- 2. Coupons: when it was shown at the register. Per-coupon charges and the cashier PIN are retired.
alter table public.store_coupons add column if not exists shown_at timestamptz;
drop function if exists public.coupon_redeem_with_pin(uuid, text, text, numeric);
drop function if exists public.store_coupon_redeem(uuid, text, numeric);
drop function if exists public.store_set_coupon_pin(uuid, text);
drop function if exists public.admin_close_coupon_month(uuid, date);
drop function if exists private.redeem_coupon(public.store_coupons, numeric, text);
drop table if exists public.store_coupon_secrets;

-- 3. Ledger kinds for fees and true-ups.
alter table public.coupon_ledger drop constraint if exists coupon_ledger_kind_check;
alter table public.coupon_ledger add constraint coupon_ledger_kind_check check (kind in
  ('setup_payment', 'payment', 'coupon_charge', 'minimum_topup', 'adjustment', 'monthly_fees', 'trueup_charge'));

-- 4. True-ups: one row per pilot or quarter, from the store's register report.
create table if not exists public.coupon_trueups (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('pilot', 'quarter')),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  register_count integer not null check (register_count >= 0),
  app_unlocked integer not null default 0,
  app_shown integer not null default 0,
  fee numeric(6,2) not null,
  charges numeric(9,2) not null,
  covered numeric(9,2) not null default 0,
  billed numeric(9,2) not null,
  note text check (note is null or char_length(note) <= 200),
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (store_id, period_start, period_end)
);
alter table public.coupon_trueups enable row level security;
drop policy if exists coupon_trueups_store_read on public.coupon_trueups;
create policy coupon_trueups_store_read on public.coupon_trueups for select to authenticated
  using ((select private.can_store(coupon_trueups.store_id)));
drop policy if exists coupon_trueups_admin on public.coupon_trueups;
create policy coupon_trueups_admin on public.coupon_trueups for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, insert, update, delete on public.coupon_trueups to authenticated;

-- End of today in New York: unlocked coupons are good the same day.
create or replace function private.end_of_today() returns timestamptz
language sql stable set search_path to '' as $$
  select ((date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York');
$$;
revoke all on function private.end_of_today() from public, anon;

-- ---------- shopper ----------
-- Unlock a coupon with the code from the QR sign at the banana display. One per phone per store per 7 days.
drop function if exists public.coupon_claim(uuid, uuid);
create or replace function public.coupon_unlock(p_device uuid, p_link text, p_unlock text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; k public.store_coupons; code text; tries int := 0; last timestamptz;
begin
  if p_device is null or not exists (select 1 from public.devices d where d.id = p_device) then
    return jsonb_build_object('ok', false, 'message', 'Open My Banana again and try once more.');
  end if;
  select * into s from public.stores where coupon_link = upper(trim(coalesce(p_link, ''))) and active and coupons_on for update;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'This store is not offering coupons right now.'); end if;
  if s.coupon_unlock_code <> upper(trim(coalesce(p_unlock, ''))) then
    return jsonb_build_object('ok', false, 'message', 'This sign is out of date. Scan the sign at the store''s banana display.');
  end if;
  select * into k from public.store_coupons
   where store_id = s.id and device_id = p_device and status = 'claimed' and expires_at > now()
   order by claimed_at desc limit 1;
  if k.id is not null then
    return jsonb_build_object('ok', true, 'already', true, 'coupon', jsonb_build_object('code', k.code, 'store_name', s.name, 'store_link', s.coupon_link,
      'amount', k.amount, 'min_purchase', k.min_purchase, 'expires_at', k.expires_at, 'status', 'claimed', 'shown_at', k.shown_at));
  end if;
  select max(claimed_at) into last from public.store_coupons where store_id = s.id and device_id = p_device and status <> 'voided';
  if last is not null and last > now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'message', 'One coupon per phone at this store each week. Try again after ' ||
      to_char((last + interval '7 days') at time zone 'America/New_York', 'Mon DD') || '.');
  end if;
  if private.coupons_left(s.id) < 1 then return jsonb_build_object('ok', false, 'message', 'This store has no coupons left right now.'); end if;
  loop
    tries := tries + 1;
    code := 'BN-' || upper(substr(md5(gen_random_uuid()::text), 1, 4)) || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 4));
    begin
      insert into public.store_coupons (store_id, device_id, code, amount, min_purchase, fee, expires_at)
      values (s.id, p_device, code, s.coupon_amount, s.coupon_min_purchase, round(s.coupon_min_purchase * s.coupon_fee_rate, 2), private.end_of_today())
      returning * into k;
      exit;
    exception when unique_violation then
      if tries >= 5 then return jsonb_build_object('ok', false, 'message', 'Could not make a coupon right now. Try again.'); end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'coupon', jsonb_build_object('code', k.code, 'store_name', s.name, 'store_link', s.coupon_link,
    'amount', k.amount, 'min_purchase', k.min_purchase, 'expires_at', k.expires_at, 'status', 'claimed', 'shown_at', null));
end $$;

-- At checkout: the shopper scans the sign by the register; the app gets the register barcode for today's coupon.
create or replace function public.coupon_checkout(p_device uuid, p_checkout text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare s public.stores; k public.store_coupons;
begin
  select * into s from public.stores where coupon_checkout_code = upper(trim(coalesce(p_checkout, ''))) and active;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'This register sign is out of date. Ask the cashier for help.'); end if;
  select * into k from public.store_coupons
   where store_id = s.id and device_id = p_device and status = 'claimed' and expires_at > now()
   order by claimed_at desc limit 1 for update;
  if k.id is null then
    return jsonb_build_object('ok', false, 'store_name', s.name, 'store_link', s.coupon_link,
      'message', 'No banana coupon for ' || s.name || ' on this phone today. Scan the sign at the banana display first.');
  end if;
  if s.coupon_register_barcode is null then
    return jsonb_build_object('ok', false, 'message', 'This store has not set up its register barcode yet. Ask the cashier to apply the coupon by hand.');
  end if;
  update public.store_coupons set shown_at = coalesce(shown_at, now()) where id = k.id;
  return jsonb_build_object('ok', true, 'coupon', jsonb_build_object('code', k.code, 'store_name', s.name, 'store_link', s.coupon_link,
    'amount', k.amount, 'min_purchase', k.min_purchase, 'expires_at', k.expires_at, 'status', 'claimed', 'shown_at', coalesce(k.shown_at, now()),
    'barcode', s.coupon_register_barcode));
end $$;

create or replace function public.coupon_mine(p_device uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', k.code, 'store_id', k.store_id, 'store_name', s.name, 'store_link', s.coupon_link,
           'amount', k.amount, 'min_purchase', k.min_purchase, 'claimed_at', k.claimed_at, 'expires_at', k.expires_at, 'shown_at', k.shown_at,
           'status', case when k.status = 'claimed' and k.expires_at <= now() then (case when k.shown_at is not null then 'shown' else 'expired' end) else k.status end)
           order by k.claimed_at desc), '[]'::jsonb)
    from public.store_coupons k join public.stores s on s.id = k.store_id
   where p_device is not null and k.device_id = p_device and k.claimed_at > now() - interval '60 days';
$$;

revoke all on function public.coupon_unlock(uuid, text, text) from public;
revoke all on function public.coupon_checkout(uuid, text) from public;
grant execute on function public.coupon_unlock(uuid, text, text) to anon, authenticated;
grant execute on function public.coupon_checkout(uuid, text) to anon, authenticated;
grant execute on function public.coupon_mine(uuid) to anon, authenticated;

-- ---------- store (signed in) ----------
create or replace function public.store_set_coupon_terms(p_store uuid, p_amount numeric, p_min numeric, p_barcode text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare bc text := nullif(regexp_replace(coalesce(p_barcode, ''), '\D', '', 'g'), ''); total int := 0; i int;
begin
  if private.store_role(p_store) not in ('manager', 'admin') then return jsonb_build_object('ok', false, 'message', 'Only a store manager can change coupon settings.'); end if;
  if p_min is null or p_min < 10 then return jsonb_build_object('ok', false, 'message', 'The minimum purchase can''t be lower than $10.'); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 20 then return jsonb_build_object('ok', false, 'message', 'Set a coupon amount between $0.01 and $20.'); end if;
  if p_amount >= p_min then return jsonb_build_object('ok', false, 'message', 'The coupon must be less than the minimum purchase.'); end if;
  if bc is not null then
    if length(bc) not in (12, 13) then return jsonb_build_object('ok', false, 'message', 'The register barcode must be 12 digits (UPC-A) or 13 digits (EAN-13).'); end if;
    -- check digit (same rule for UPC-A and EAN-13, counted from the right)
    for i in 1 .. length(bc) - 1 loop
      total := total + substr(bc, length(bc) - i, 1)::int * case when i % 2 = 1 then 3 else 1 end;
    end loop;
    if (10 - total % 10) % 10 <> substr(bc, length(bc), 1)::int then
      return jsonb_build_object('ok', false, 'message', 'That barcode number''s last digit does not check out. Copy it again from the register.');
    end if;
  end if;
  update public.stores set coupon_amount = round(p_amount, 2), coupon_min_purchase = round(p_min, 2), coupon_register_barcode = bc where id = p_store;
  return jsonb_build_object('ok', true);
end $$;
drop function if exists public.store_set_coupon_terms(uuid, numeric, numeric, integer);

-- A new code makes the old printed sign stop working (reprint it).
create or replace function public.store_new_sign_code(p_store uuid, p_which text) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if private.store_role(p_store) not in ('manager', 'admin') then return jsonb_build_object('ok', false, 'message', 'Only a store manager can change the signs.'); end if;
  if p_which = 'unlock' then update public.stores set coupon_unlock_code = upper(substr(md5(gen_random_uuid()::text), 1, 8)) where id = p_store;
  elsif p_which = 'checkout' then update public.stores set coupon_checkout_code = upper(substr(md5(gen_random_uuid()::text), 1, 8)) where id = p_store;
  else return jsonb_build_object('ok', false, 'message', 'Unknown sign.'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.store_coupon_signs(p_store uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('link', s.coupon_link, 'unlock', s.coupon_unlock_code, 'checkout', s.coupon_checkout_code)
    from public.stores s where s.id = p_store and (select private.can_store(p_store));
$$;
drop function if exists public.store_coupon_link(uuid);

-- Counts and billing for the store page and the admin statement, for any date range (New York days).
drop function if exists public.store_coupon_summary(uuid, date);
create or replace function public.store_coupon_summary(p_store uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare s public.stores; tz text := 'America/New_York'; f date; t date;
begin
  if not (select private.can_store(p_store)) then return null; end if;
  select * into s from public.stores where id = p_store;
  t := coalesce(p_to, (now() at time zone tz)::date);
  f := coalesce(p_from, date_trunc('month', t)::date);
  return jsonb_build_object(
    'store', jsonb_build_object('id', s.id, 'name', s.name, 'coupons_on', s.coupons_on, 'amount', s.coupon_amount, 'min_purchase', s.coupon_min_purchase,
      'fee_rate', s.coupon_fee_rate, 'fee', round(s.coupon_min_purchase * s.coupon_fee_rate, 2), 'pilot_starts', s.coupon_pilot_starts,
      'pilot_ends', s.coupon_pilot_ends, 'monthly_fee', s.coupon_monthly_minimum, 'register_barcode', s.coupon_register_barcode, 'link', s.coupon_link),
    'role', private.store_role(p_store),
    'left', private.coupons_left(p_store),
    'from', f, 'to', t,
    'released', (select coalesce(sum(quantity), 0) from public.coupon_releases r where r.store_id = p_store and (r.created_at at time zone tz)::date between f and t),
    'unlocked', (select count(*) from public.store_coupons k where k.store_id = p_store and (k.claimed_at at time zone tz)::date between f and t),
    'shown', (select count(*) from public.store_coupons k where k.store_id = p_store and k.shown_at is not null and (k.shown_at at time zone tz)::date between f and t),
    'balance', (select coalesce(sum(amount), 0) from public.coupon_ledger l where l.store_id = p_store),
    'ledger', (select coalesce(jsonb_agg(jsonb_build_object('kind', l.kind, 'amount', l.amount, 'period', l.period, 'note', l.note, 'at', l.created_at) order by l.created_at desc), '[]'::jsonb)
                 from (select * from public.coupon_ledger where store_id = p_store order by created_at desc limit 50) l),
    'trueups', (select coalesce(jsonb_agg(to_jsonb(u) - 'created_by' order by u.period_start desc), '[]'::jsonb)
                  from (select * from public.coupon_trueups where store_id = p_store order by period_start desc limit 20) u),
    'recent', (select coalesce(jsonb_agg(x order by x->>'claimed_at' desc), '[]'::jsonb) from (
        select jsonb_build_object('code', k.code, 'amount', k.amount, 'min_purchase', k.min_purchase, 'claimed_at', k.claimed_at, 'shown_at', k.shown_at,
               'status', case when k.status = 'claimed' and k.expires_at <= now() then (case when k.shown_at is not null then 'shown' else 'expired' end)
                              when k.status = 'claimed' and k.shown_at is not null then 'shown' else k.status end) x
          from public.store_coupons k where k.store_id = p_store order by k.claimed_at desc limit 50) z),
    'releases', (select coalesce(jsonb_agg(jsonb_build_object('quantity', r.quantity, 'note', r.note, 'at', r.created_at, 'by', r.released_by_email) order by r.created_at desc), '[]'::jsonb)
                   from (select * from public.coupon_releases where store_id = p_store order by created_at desc limit 20) r)
  );
end $$;

-- ---------- admin ----------
-- Post a true-up from the store's register report.
--  pilot:   charges = count x fee, taken from the setup credit; anything above the credit is owed.
--  quarter: the three monthly fees are posted, and charges above what they cover are added.
create or replace function public.admin_coupon_trueup(p_store uuid, p_kind text, p_start date, p_end date, p_register_count integer, p_note text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare s public.stores; fee numeric; charges numeric; covered numeric := 0; billed numeric; months int; tz text := 'America/New_York'; u int; sh int; bal numeric;
begin
  if not (select private.is_admin()) then return jsonb_build_object('ok', false, 'message', 'Admins only.'); end if;
  select * into s from public.stores where id = p_store;
  if s.id is null then return jsonb_build_object('ok', false, 'message', 'No such store.'); end if;
  if p_kind not in ('pilot', 'quarter') then return jsonb_build_object('ok', false, 'message', 'Pick pilot or quarter.'); end if;
  if p_start is null or p_end is null or p_end < p_start then return jsonb_build_object('ok', false, 'message', 'Check the dates.'); end if;
  if p_register_count is null or p_register_count < 0 then return jsonb_build_object('ok', false, 'message', 'Enter the redemption count from the register report.'); end if;
  if exists (select 1 from public.coupon_trueups where store_id = p_store and period_start = p_start and period_end = p_end) then
    return jsonb_build_object('ok', false, 'message', 'A true-up for these dates is already posted.');
  end if;
  fee := round(s.coupon_min_purchase * s.coupon_fee_rate, 2);
  charges := p_register_count * fee;
  select count(*) into u from public.store_coupons k where k.store_id = p_store and (k.claimed_at at time zone tz)::date between p_start and p_end;
  select count(*) into sh from public.store_coupons k where k.store_id = p_store and k.shown_at is not null and (k.shown_at at time zone tz)::date between p_start and p_end;
  if p_kind = 'pilot' then
    billed := charges;
    insert into public.coupon_ledger (store_id, kind, amount, period, note, created_by)
    values (p_store, 'trueup_charge', -charges, p_start, 'Pilot true-up: ' || p_register_count || ' redemptions x $' || to_char(fee, 'FM990.00'), (select auth.uid()));
  else
    months := greatest(1, round(((p_end - p_start) + 1) / 30.4)::int);
    covered := months * s.coupon_monthly_minimum;
    billed := greatest(0, charges - covered);
    insert into public.coupon_ledger (store_id, kind, amount, period, note, created_by)
    values (p_store, 'monthly_fees', -covered, p_start, months || ' months x $' || to_char(s.coupon_monthly_minimum, 'FM99990.00'), (select auth.uid()));
    if billed > 0 then
      insert into public.coupon_ledger (store_id, kind, amount, period, note, created_by)
      values (p_store, 'trueup_charge', -billed, p_start, 'Quarter true-up: ' || p_register_count || ' redemptions x $' || to_char(fee, 'FM990.00') || ' above fees', (select auth.uid()));
    end if;
  end if;
  insert into public.coupon_trueups (store_id, kind, period_start, period_end, register_count, app_unlocked, app_shown, fee, charges, covered, billed, note, created_by)
  values (p_store, p_kind, p_start, p_end, p_register_count, u, sh, fee, charges, covered, billed, nullif(left(trim(coalesce(p_note, '')), 200), ''), (select auth.uid()));
  select coalesce(sum(amount), 0) into bal from public.coupon_ledger where store_id = p_store;
  return jsonb_build_object('ok', true, 'charges', charges, 'covered', covered, 'billed', billed, 'balance', bal, 'app_unlocked', u, 'app_shown', sh,
    'message', case when bal >= 0 then 'Posted. The store has $' || to_char(bal, 'FM999990.00') || ' credit left.' else 'Posted. The store owes $' || to_char(-bal, 'FM999990.00') || '.' end);
end $$;

revoke all on function public.store_set_coupon_terms(uuid, numeric, numeric, text) from public, anon;
revoke all on function public.store_new_sign_code(uuid, text) from public, anon;
revoke all on function public.store_coupon_signs(uuid) from public, anon;
revoke all on function public.store_coupon_summary(uuid, date, date) from public, anon;
revoke all on function public.admin_coupon_trueup(uuid, text, date, date, integer, text) from public, anon;
grant execute on function public.store_set_coupon_terms(uuid, numeric, numeric, text) to authenticated;
grant execute on function public.store_new_sign_code(uuid, text) to authenticated;
grant execute on function public.store_coupon_signs(uuid) to authenticated;
grant execute on function public.store_coupon_summary(uuid, date, date) to authenticated;
grant execute on function public.admin_coupon_trueup(uuid, text, date, date, integer, text) to authenticated;
