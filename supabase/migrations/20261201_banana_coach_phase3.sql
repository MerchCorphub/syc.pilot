-- Banana Coach, phase 3: chain buyer view, producer view, store supply setup, lead-time guide, co-branding.

-- 1. Store setup: region, supplier or distribution center, delivery schedule. Every value is changeable.
alter table public.stores add column if not exists region text check (region is null or char_length(region) <= 60);
alter table public.stores add column if not exists supplier text check (supplier is null or char_length(supplier) <= 80);
alter table public.stores add column if not exists delivery_days text[] check (delivery_days is null or delivery_days <@ array['mon','tue','wed','thu','fri','sat','sun']);
alter table public.stores add column if not exists order_every_days smallint not null default 2 check (order_every_days between 1 and 14);
alter table public.stores add column if not exists ripening_days smallint not null default 5 check (ripening_days between 1 and 14);

-- 2. Lead-time guide settings (one row). Starting examples, changeable in admin.
create table if not exists public.coach_settings (
  id smallint primary key default 1 check (id = 1),
  days_per_stage numeric(3,1) not null default 2.0 check (days_per_stage between 0.5 and 7),
  updated_at timestamptz not null default now()
);
insert into public.coach_settings (id) values (1) on conflict do nothing;
alter table public.coach_settings enable row level security;
drop policy if exists coach_settings_read on public.coach_settings;
create policy coach_settings_read on public.coach_settings for select to authenticated using (true);
drop policy if exists coach_settings_admin on public.coach_settings;
create policy coach_settings_admin on public.coach_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, update on public.coach_settings to authenticated;

-- 3. Partner logins: a chain's buyers and store specialists, and a producer's quality team.
create table if not exists public.partner_users (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(email) and char_length(email) between 3 and 254),
  kind text not null check (kind in ('chain', 'producer')),
  retailer text check (retailer is null or char_length(retailer) <= 80),   -- chain logins: the chain name, as on the stores
  region text check (region is null or char_length(region) <= 60),         -- optional: limit a store specialist to one region
  brand_id uuid references public.brands(id) on delete cascade,           -- producer logins: the brand
  role text not null default 'buyer' check (role in ('buyer', 'specialist', 'quality')),
  created_at timestamptz not null default now(),
  check ((kind = 'chain' and retailer is not null and brand_id is null) or (kind = 'producer' and brand_id is not null))
);
create unique index if not exists partner_users_unique on public.partner_users (email, kind, coalesce(retailer, ''), coalesce(region, ''), coalesce(brand_id::text, ''));
alter table public.partner_users enable row level security;
drop policy if exists partner_users_admin on public.partner_users;
create policy partner_users_admin on public.partner_users for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select, insert, update, delete on public.partner_users to authenticated;

create or replace function private.my_partner() returns setof public.partner_users
language sql stable security definer set search_path to '' as $$
  select p.* from public.partner_users p join auth.users u on lower(u.email) = p.email
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;

-- Chain logins open every store in their chain (or region) on the store page too.
create or replace function private.my_store_ids() returns setof uuid
language sql stable security definer set search_path to '' as $$
  select su.store_id from public.store_users su
    join auth.users u on lower(u.email) = su.email
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  union
  select s.id from public.stores s join private.my_partner() p on p.kind = 'chain'
   where lower(s.retailer) = lower(p.retailer) and (p.region is null or lower(coalesce(s.region, '')) = lower(p.region))
  union
  select s.id from public.stores s where (select private.is_admin());
$$;
create or replace function private.my_brand_ids() returns setof uuid
language sql stable security definer set search_path to '' as $$
  select p.brand_id from private.my_partner() p where p.kind = 'producer'
  union
  select b.id from public.brands b where (select private.is_admin());
$$;

-- 4. Paid producer options and co-branding (licensing My Banana to a producer for its customers).
alter table public.brands add column if not exists feedback_enabled boolean not null default false;   -- Brand shelf feedback (paid option)
alter table public.brands add column if not exists languages_enabled boolean not null default false;  -- Brand content in Spanish (paid option)
alter table public.brands add column if not exists license_active boolean not null default false;     -- Producer licenses My Banana for its customers
alter table public.brands add column if not exists cobrand_text text check (cobrand_text is null or char_length(cobrand_text) <= 60);
alter table public.brands add column if not exists license_starts date;
alter table public.brands add column if not exists license_ends date;

-- What the shopper app needs for co-branding at a store (anonymous, read only).
create or replace function public.store_cobrand(p_store uuid) returns text
language sql stable security definer set search_path to '' as $$
  select coalesce(b.cobrand_text, 'Offered by ' || b.name)
    from public.stores s join public.brands b on b.id = s.brand_id
   where s.id = p_store and s.active and b.license_active
     and (b.license_starts is null or b.license_starts <= current_date)
     and (b.license_ends is null or b.license_ends >= current_date);
$$;
grant execute on function public.store_cobrand(uuid) to anon, authenticated;

-- What a signed-in partner can open: chains and brands.
create or replace function public.my_partner_access() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'admin', (select private.is_admin()),
    'chains', coalesce((select jsonb_agg(distinct jsonb_build_object('retailer', p.retailer, 'region', p.region, 'role', p.role)) from private.my_partner() p where p.kind = 'chain'), '[]')
              || case when (select private.is_admin()) then coalesce((select jsonb_agg(distinct jsonb_build_object('retailer', s.retailer, 'region', null, 'role', 'admin')) from public.stores s where s.retailer is not null), '[]') else '[]' end,
    'brands', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'feedback', b.feedback_enabled, 'languages', b.languages_enabled))
                          from public.brands b where b.id in (select private.my_brand_ids()) and b.kind = 'brand'), '[]'));
$$;
revoke all on function public.my_partner_access() from public;
grant execute on function public.my_partner_access() to authenticated;

-- 5. Chain account summary: one row per store the person can see in that chain.
create or replace function public.chain_dashboard(p_retailer text, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 365))); out jsonb;
begin
  select jsonb_build_object(
    'settings', (select to_jsonb(c) from public.coach_settings c where c.id = 1),
    'chart', (select coalesce(jsonb_object_agg(c.stage::text, c.chart_color), '{}') from public.color_chart c where c.chart_color is not null),
    'stores', coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'region', s.region, 'supplier', s.supplier, 'delivery_days', s.delivery_days,
      'order_every_days', s.order_every_days, 'ripening_days', s.ripening_days, 'brand', b.name,
      'scans', (select count(*) from public.scans x where x.store_id = s.id and x.created_at >= since),
      'fit', (select coalesce(jsonb_object_agg(f, n), '{}') from (select x.fit_answer f, count(*) n from public.scans x where x.store_id = s.id and x.created_at >= since and x.fit_answer is not null group by 1) a),
      'home', (select coalesce(jsonb_object_agg(t, n), '{}') from (select x.take_home t, count(*) n from public.scans x where x.store_id = s.id and x.created_at >= since and x.take_home is not null group by 1) a),
      'eating', (select coalesce(jsonb_object_agg(e, n), '{}') from (select x.eating_time e, count(*) n from public.scans x where x.store_id = s.id and x.created_at >= since and x.eating_time is not null group by 1) a),
      'issues', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(q.issues) i, count(*) n from public.quality_reports q where q.store_id = s.id and q.created_at >= since and not q.is_sample group by 1) a),
      'last_check', (select jsonb_build_object('at', c.created_at, 'leading', c.leading_stage) from public.store_checks c where c.store_id = s.id order by c.created_at desc limit 1)
    ) order by s.region nulls last, s.name), '[]')
  ) into out
  from public.stores s left join public.brands b on b.id = s.brand_id
  where lower(s.retailer) = lower(p_retailer) and s.id in (select private.my_store_ids());
  return out;
end $$;
revoke all on function public.chain_dashboard(text, integer) from public;
grant execute on function public.chain_dashboard(text, integer) to authenticated;

-- Photo guide: real labeled pictures (staff reference pictures, and shopper reports at the person's stores).
create or replace function public.photo_guide(p_retailer text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'reports', coalesce((select jsonb_agg(r) from (
       select jsonb_build_object('stage', q.stage, 'issues', q.issues,
         'photo', (select p.storage_path from public.scan_photos p where p.scan_id = q.scan_id and p.photo_deleted_at is null order by p.storage_path limit 1)) r
         from public.quality_reports q join public.stores s on s.id = q.store_id
        where lower(s.retailer) = lower(p_retailer) and s.id in (select private.my_store_ids()) and not q.is_sample
        order by q.created_at desc limit 40) x where x.r->>'photo' is not null), '[]'));
$$;
revoke all on function public.photo_guide(text) from public;
grant execute on function public.photo_guide(text) to authenticated;

-- 6. Producer brand shelf feedback: the brand's own fruit only; stores unnamed unless they gave permission.
create or replace function public.producer_dashboard(p_brand uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365))); out jsonb;
begin
  if p_brand not in (select private.my_brand_ids()) then raise exception 'not allowed'; end if;
  if not (select private.is_admin()) and not coalesce((select b.feedback_enabled from public.brands b where b.id = p_brand), false) then
    return jsonb_build_object('off', true);
  end if;
  with sc as (select x.* from public.scans x where x.brand_id = p_brand and x.created_at >= since),
       qr as (select q.* from public.quality_reports q where q.brand_id = p_brand and q.created_at >= since and not q.is_sample),
       st as (select s.id, s.supplier, s.brands_may_see, s.name,
                     'Store ' || chr(64 + (row_number() over (order by s.id))::int) as code
                from public.stores s where s.id in (select distinct store_id from sc where store_id is not null))
  select jsonb_build_object(
    'scans', (select count(*) from sc),
    'looks_great', (select count(*) from qr where 'looks_great' = any(qr.issues)),
    'reports', (select count(*) from qr),
    'problem_reports', (select count(*) from qr where not (qr.issues = array['looks_great'])),
    'issues', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(qr.issues) i, count(*) n from qr group by 1) a),
    'home', (select coalesce(jsonb_object_agg(t, n), '{}') from (select sc.take_home t, count(*) n from sc where sc.take_home is not null group by 1) a),
    'fit', (select coalesce(jsonb_object_agg(f, n), '{}') from (select sc.fit_answer f, count(*) n from sc where sc.fit_answer is not null group by 1) a),
    'groups', (select coalesce(jsonb_agg(g order by g->>'supplier', g->>'store'), '[]') from (
        select jsonb_build_object('supplier', coalesce(st.supplier, 'Supplier not set'),
          'store', case when st.brands_may_see then st.name else st.code end,
          'scans', (select count(*) from sc where sc.store_id = st.id),
          'problems', (select count(*) from qr where qr.store_id = st.id and not (qr.issues = array['looks_great'])),
          'top_issue', (select i from (select unnest(qr.issues) i from qr where qr.store_id = st.id) u where i <> 'looks_great' group by i order by count(*) desc limit 1)) g
        from st) y),
    'photos', (select coalesce(jsonb_agg(p), '[]') from (
        select jsonb_build_object('at', qr.created_at, 'stage', qr.stage, 'issues', qr.issues,
          'photo', (select ph.storage_path from public.scan_photos ph where ph.scan_id = qr.scan_id and ph.photo_deleted_at is null order by ph.storage_path limit 1)) p
          from qr order by qr.created_at desc limit 12) z)
  ) into out;
  return out;
end $$;
revoke all on function public.producer_dashboard(uuid, integer) from public;
grant execute on function public.producer_dashboard(uuid, integer) to authenticated;

-- Producers may open photos of scans of their own brand (only while brand shelf feedback is on).
drop policy if exists scan_photos_bucket_producer_read on storage.objects;
create policy scan_photos_bucket_producer_read on storage.objects for select to authenticated using (
  bucket_id = 'scan-photos'
  and exists (select 1 from public.scans s join public.brands b on b.id = s.brand_id
               where s.id::text = (storage.foldername(name))[1]
                 and s.brand_id in (select private.my_brand_ids()) and b.feedback_enabled));

-- 7. Brand self-service: a producer writes its own thank-you message and tips; My Banana approves before shoppers see it.
drop policy if exists brand_content_producer_read on public.brand_content;
create policy brand_content_producer_read on public.brand_content for select to authenticated
  using (brand_id in (select p.brand_id from private.my_partner() p where p.kind = 'producer'));
drop policy if exists brand_content_producer_insert on public.brand_content;
create policy brand_content_producer_insert on public.brand_content for insert to authenticated
  with check (brand_id in (select p.brand_id from private.my_partner() p where p.kind = 'producer')
              and approval_status in ('draft', 'pending_review') and kind in ('thank_you', 'ripeness', 'storage'));
drop policy if exists brand_content_producer_update on public.brand_content;
create policy brand_content_producer_update on public.brand_content for update to authenticated
  using (brand_id in (select p.brand_id from private.my_partner() p where p.kind = 'producer') and approval_status in ('draft', 'pending_review'))
  with check (brand_id in (select p.brand_id from private.my_partner() p where p.kind = 'producer') and approval_status in ('draft', 'pending_review'));
