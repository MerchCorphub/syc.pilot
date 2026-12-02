-- Banana coupons, part 2: how shoppers find them.
-- 1. Each store gets a short coupon link code: mybanana.app/?c=CODE opens straight to that store's coupon.
--    It goes on the QR sign at the banana display and in the store's posts, flyers and texts.
-- 2. Stores can carry map coordinates so shoppers can sort by distance ("Use my location").
--    Shoppers without location can type a ZIP code instead.

alter table public.stores add column if not exists coupon_link text
  default upper(substr(md5(gen_random_uuid()::text), 1, 6));
update public.stores set coupon_link = upper(substr(md5(gen_random_uuid()::text), 1, 6)) where coupon_link is null;
alter table public.stores alter column coupon_link set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stores_coupon_link_key') then
    alter table public.stores add constraint stores_coupon_link_key unique (coupon_link);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'stores_coupon_link_check') then
    alter table public.stores add constraint stores_coupon_link_check check (coupon_link ~ '^[A-Z0-9]{4,12}$');
  end if;
end $$;
alter table public.stores add column if not exists lat numeric(9,6) check (lat is null or lat between -90 and 90);
alter table public.stores add column if not exists lng numeric(9,6) check (lng is null or lng between -180 and 180);

create or replace function public.coupon_stores() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'state', s.state, 'zip', s.zip,
           'amount', s.coupon_amount, 'min_purchase', s.coupon_min_purchase, 'valid_days', s.coupon_valid_days,
           'left', private.coupons_left(s.id), 'link', s.coupon_link, 'lat', s.lat, 'lng', s.lng)
           order by (private.coupons_left(s.id) > 0) desc, s.name), '[]'::jsonb)
    from public.stores s where s.active and s.coupons_on;
$$;
revoke all on function public.coupon_stores() from public;
grant execute on function public.coupon_stores() to anon, authenticated;

-- The store page needs its own link code to show the share link and print the QR sign.
create or replace function public.store_coupon_link(p_store uuid) returns text
language sql stable security definer set search_path to '' as $$
  select s.coupon_link from public.stores s where s.id = p_store and (select private.can_store(p_store));
$$;
revoke all on function public.store_coupon_link(uuid) from public, anon;
grant execute on function public.store_coupon_link(uuid) to authenticated;
