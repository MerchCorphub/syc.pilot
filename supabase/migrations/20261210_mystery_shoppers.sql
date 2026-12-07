-- Mystery shoppers. A brand (for example Chiquita) or My Banana admin adds mystery shoppers and assigns store
-- visits. On each visit the shopper records a display scan, photos, a quality checklist, the price and offers seen,
-- and a receipt photo. Findings go to the brand that assigned the visit (and My Banana admin) only: stores and
-- retailers are not told. Mystery visits never count toward store reports, ratings or the public ranking.
-- Pay is handled outside the app.

create table if not exists public.mystery_shoppers (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  email text not null check (email = lower(email) and char_length(email) between 5 and 160),
  name text check (name is null or char_length(name) <= 80),
  active boolean not null default true,
  added_by text,
  created_at timestamptz not null default now(),
  unique (brand_id, email)
);

create table if not exists public.mystery_visits (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references public.brands(id) on delete cascade,
  shopper_id uuid not null references public.mystery_shoppers(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  due_by date,
  instructions text check (instructions is null or char_length(instructions) <= 600),
  status text not null default 'assigned' check (status in ('assigned', 'submitted', 'reviewed', 'cancelled')),
  assigned_by text,
  assigned_at timestamptz not null default now(),
  -- what the shopper recorded
  visited_at timestamptz,
  leading_stage smallint check (leading_stage between 1 and 4),
  stage_counts jsonb,
  checklist jsonb,                   -- { issues: [...], fullness: 'full'|'half'|'low'|'empty', signage: bool, display_clean: bool }
  price numeric(6,2) check (price is null or (price >= 0 and price < 100)),
  price_unit text check (price_unit is null or price_unit in ('lb', 'each', 'bunch', 'bag')),
  on_sale boolean,
  sale_price numeric(6,2) check (sale_price is null or (sale_price >= 0 and sale_price < 100)),
  coupon_sign boolean,
  offers_note text check (offers_note is null or char_length(offers_note) <= 300),
  note text check (note is null or char_length(note) <= 1000),
  photos text[],
  receipt_path text,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by text,
  review_note text check (review_note is null or char_length(review_note) <= 600)
);
create index if not exists mystery_visits_brand_idx on public.mystery_visits(brand_id, assigned_at desc);
create index if not exists mystery_visits_shopper_idx on public.mystery_visits(shopper_id, status);

alter table public.mystery_shoppers enable row level security;
alter table public.mystery_visits enable row level security;
create policy mystery_shoppers_admin on public.mystery_shoppers for select to authenticated using ((select private.is_admin()));
create policy mystery_visits_admin on public.mystery_visits for select to authenticated using ((select private.is_admin()));
grant select on public.mystery_shoppers, public.mystery_visits to authenticated;

-- The signed-in mystery shopper (confirmed email, active).
create or replace function private.my_mystery() returns setof public.mystery_shoppers
language sql stable security definer set search_path to '' as $$
  select m.* from public.mystery_shoppers m join auth.users u on lower(u.email) = m.email
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null and m.active;
$$;
-- Brands the signed-in user may manage mystery shopping for: admin = all; brand partner logins = their brand.
create or replace function private.can_manage_mystery(p_brand uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select (select private.is_admin()) or exists (select 1 from private.my_partner() p where p.kind = 'producer' and p.brand_id = p_brand);
$$;
create or replace function private.my_email() returns text
language sql stable security definer set search_path to '' as $$ select lower(u.email) from auth.users u where u.id = (select auth.uid()); $$;

-- ---------- mystery shopper ----------
create or replace function public.mystery_me() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'shopper', (select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'brand', b.name)) from private.my_mystery() m join public.brands b on b.id = m.brand_id),
    'visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'shopper_id', v.shopper_id, 'store', s.name, 'city', s.city, 'state', s.state, 'zip', s.zip, 'brand', b.name,
        'due_by', v.due_by, 'instructions', v.instructions, 'status', v.status, 'submitted_at', v.submitted_at, 'review_note', v.review_note)
        order by (v.status = 'assigned') desc, v.due_by nulls last, v.assigned_at desc)
      from public.mystery_visits v join public.stores s on s.id = v.store_id join public.brands b on b.id = v.brand_id
     where v.shopper_id in (select m.id from private.my_mystery() m) and v.status <> 'cancelled'
       and (v.status = 'assigned' or v.submitted_at > now() - interval '60 days')), '[]'));
$$;

create or replace function public.mystery_submit(p_visit uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v public.mystery_visits; ph text[]; rc text; pfx text;
begin
  select * into v from public.mystery_visits x where x.id = p_visit and x.shopper_id in (select m.id from private.my_mystery() m);
  if v.id is null then return jsonb_build_object('ok', false, 'message', 'This visit is not assigned to you.'); end if;
  if v.status <> 'assigned' then return jsonb_build_object('ok', false, 'message', 'This visit was already sent.'); end if;
  pfx := 'mystery/' || v.shopper_id::text || '/' || v.id::text || '/';
  ph := array(select x from jsonb_array_elements_text(coalesce(p->'photos', '[]')) x where x like pfx || '%' limit 12);
  rc := case when p->>'receipt' like pfx || '%' then p->>'receipt' end;
  if coalesce(array_length(ph, 1), 0) = 0 then return jsonb_build_object('ok', false, 'message', 'Add at least one display photo.'); end if;
  update public.mystery_visits x set
    visited_at = coalesce(nullif(p->>'visited_at', '')::timestamptz, now()),
    leading_stage = nullif(p->>'leading_stage', '')::smallint,
    stage_counts = p->'stage_counts',
    checklist = p->'checklist',
    price = nullif(p->>'price', '')::numeric, price_unit = nullif(p->>'price_unit', ''),
    on_sale = (p->>'on_sale')::boolean, sale_price = nullif(p->>'sale_price', '')::numeric,
    coupon_sign = (p->>'coupon_sign')::boolean, offers_note = left(nullif(trim(p->>'offers_note'), ''), 300),
    note = left(nullif(trim(p->>'note'), ''), 1000), photos = ph, receipt_path = rc,
    status = 'submitted', submitted_at = now()
   where x.id = v.id;
  return jsonb_build_object('ok', true);
exception when others then return jsonb_build_object('ok', false, 'message', 'Check the price and try again.');
end $$;

-- ---------- brand (Chiquita) or admin ----------
create or replace function public.mystery_manage(p_brand uuid, p_days integer default 90) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 90), 730)));
begin
  if not private.can_manage_mystery(p_brand) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'shoppers', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'email', m.email, 'name', m.name, 'active', m.active,
        'signed_up', exists (select 1 from auth.users u where lower(u.email) = m.email and u.email_confirmed_at is not null),
        'open', (select count(*) from public.mystery_visits v where v.shopper_id = m.id and v.status = 'assigned'),
        'done', (select count(*) from public.mystery_visits v where v.shopper_id = m.id and v.status in ('submitted', 'reviewed'))) order by m.active desc, m.name, m.email)
      from public.mystery_shoppers m where m.brand_id = p_brand), '[]'),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'state', s.state, 'retailer', s.retailer) order by s.name)
      from public.stores s where s.active), '[]'),
    'visits', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'store', s.name, 'city', s.city, 'retailer', s.retailer, 'shopper', coalesce(m.name, m.email),
        'due_by', v.due_by, 'instructions', v.instructions, 'status', v.status, 'assigned_at', v.assigned_at, 'visited_at', v.visited_at, 'submitted_at', v.submitted_at,
        'leading_stage', v.leading_stage, 'stage_counts', v.stage_counts, 'checklist', v.checklist, 'price', v.price, 'price_unit', v.price_unit,
        'on_sale', v.on_sale, 'sale_price', v.sale_price, 'coupon_sign', v.coupon_sign, 'offers_note', v.offers_note, 'note', v.note,
        'photos', v.photos, 'receipt', v.receipt_path, 'review_note', v.review_note, 'reviewed_at', v.reviewed_at) order by coalesce(v.submitted_at, v.assigned_at) desc)
      from public.mystery_visits v join public.stores s on s.id = v.store_id join public.mystery_shoppers m on m.id = v.shopper_id
     where v.brand_id = p_brand and (v.status = 'assigned' or coalesce(v.submitted_at, v.assigned_at) >= since)), '[]'));
end $$;

create or replace function public.mystery_add_shopper(p_brand uuid, p_email text, p_name text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare e text := lower(trim(coalesce(p_email, '')));
begin
  if not private.can_manage_mystery(p_brand) then raise exception 'not allowed'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(e) > 160 then return jsonb_build_object('ok', false, 'message', 'Check the email address.'); end if;
  insert into public.mystery_shoppers (brand_id, email, name, added_by) values (p_brand, e, left(nullif(trim(p_name), ''), 80), private.my_email())
  on conflict (brand_id, email) do update set active = true, name = coalesce(excluded.name, public.mystery_shoppers.name);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mystery_set_active(p_shopper uuid, p_active boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare b uuid;
begin
  select m.brand_id into b from public.mystery_shoppers m where m.id = p_shopper;
  if b is null or not private.can_manage_mystery(b) then raise exception 'not allowed'; end if;
  update public.mystery_shoppers m set active = p_active where m.id = p_shopper;
  return true;
end $$;

create or replace function public.mystery_assign(p_brand uuid, p_shopper uuid, p_store uuid, p_due date, p_instructions text) returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if not private.can_manage_mystery(p_brand) then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.mystery_shoppers m where m.id = p_shopper and m.brand_id = p_brand and m.active) then return jsonb_build_object('ok', false, 'message', 'Pick an active mystery shopper.'); end if;
  if not exists (select 1 from public.stores s where s.id = p_store and s.active) then return jsonb_build_object('ok', false, 'message', 'Pick a store.'); end if;
  insert into public.mystery_visits (brand_id, shopper_id, store_id, due_by, instructions, assigned_by)
    values (p_brand, p_shopper, p_store, p_due, left(nullif(trim(p_instructions), ''), 600), private.my_email());
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mystery_update_visit(p_visit uuid, p_action text, p_note text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v public.mystery_visits;
begin
  select * into v from public.mystery_visits x where x.id = p_visit;
  if v.id is null or not private.can_manage_mystery(v.brand_id) then raise exception 'not allowed'; end if;
  if p_action = 'cancel' and v.status = 'assigned' then update public.mystery_visits x set status = 'cancelled' where x.id = v.id;
  elsif p_action = 'review' and v.status in ('submitted', 'reviewed') then
    update public.mystery_visits x set status = 'reviewed', reviewed_at = now(), reviewed_by = private.my_email(), review_note = left(nullif(trim(p_note), ''), 600) where x.id = v.id;
  elsif p_action = 'reopen' and v.status in ('submitted', 'reviewed') then
    update public.mystery_visits x set status = 'assigned', review_note = left(nullif(trim(p_note), ''), 600) where x.id = v.id;
  else return false; end if;
  return true;
end $$;

revoke execute on function public.mystery_me(), public.mystery_submit(uuid, jsonb), public.mystery_manage(uuid, integer), public.mystery_add_shopper(uuid, text, text),
  public.mystery_set_active(uuid, boolean), public.mystery_assign(uuid, uuid, uuid, date, text), public.mystery_update_visit(uuid, text, text) from public, anon;
grant execute on function public.mystery_me(), public.mystery_submit(uuid, jsonb), public.mystery_manage(uuid, integer), public.mystery_add_shopper(uuid, text, text),
  public.mystery_set_active(uuid, boolean), public.mystery_assign(uuid, uuid, uuid, date, text), public.mystery_update_visit(uuid, text, text) to authenticated;

-- ---------- photos: mystery/<shopper id>/<visit id>/... ----------
insert into storage.buckets (id, name, public) values ('mystery-photos', 'mystery-photos', false) on conflict do nothing;
create policy mystery_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'mystery-photos' and (storage.foldername(name))[1] = 'mystery'
    and (storage.foldername(name))[3]::uuid in (select v.id from public.mystery_visits v where v.status = 'assigned' and v.shopper_id in (select m.id from private.my_mystery() m))
    and (storage.foldername(name))[2]::uuid in (select m.id from private.my_mystery() m));
create policy mystery_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'mystery-photos' and (
    (select private.is_admin())
    or exists (select 1 from public.mystery_visits v where v.id::text = (storage.foldername(name))[3] and private.can_manage_mystery(v.brand_id))
    or (storage.foldername(name))[2] in (select m.id::text from private.my_mystery() m)));
