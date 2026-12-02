-- FieldSpec and retailer QA.
-- A FieldSpec (a chain login with role 'specialist', usually limited to a region) sends a quality concern with
-- staff evidence: a photo of the case barcode and photos of banana hands out of the box. The concern goes to
-- BOTH the retailer's QA team (chain logins with role 'quality') and the quality team of the brand the store
-- carries. Retailer QA records its DC findings and a status; the brand replies as before.

-- 1. Concern columns: staff evidence, retailer QA findings, more problem types, concerns with no brand set.
alter table public.quality_concerns alter column brand_id drop not null;
alter table public.quality_concerns add column if not exists barcode_path text check (barcode_path is null or char_length(barcode_path) <= 300);
alter table public.quality_concerns add column if not exists evidence_paths text[] not null default '{}';
alter table public.quality_concerns drop constraint if exists quality_concerns_sender_kind_check;
alter table public.quality_concerns add constraint quality_concerns_sender_kind_check check (sender_kind in ('store', 'chain', 'fieldspec', 'admin'));
alter table public.quality_concerns drop constraint if exists quality_concerns_issues_check;
alter table public.quality_concerns add constraint quality_concerns_issues_check check (cardinality(issues) between 1 and 9
  and issues <@ array['bruising','too_many_spots','split_peel','color_off','stem_damage','over_ripe','under_ripe','scarring','other']::text[]);
alter table public.quality_concerns drop constraint if exists quality_concerns_evidence_check;
alter table public.quality_concerns add constraint quality_concerns_evidence_check check (cardinality(evidence_paths) <= 8);

-- Retailer QA: chain logins with role 'quality' for that retailer (admins see all).
create or replace function private.my_qa_retailers() returns setof text
language sql stable security definer set search_path to '' as $$
  select lower(p.retailer) from private.my_partner() p where p.kind = 'chain' and p.role = 'quality'
  union
  select lower(s.retailer) from public.stores s where s.retailer is not null and (select private.is_admin());
$$;
revoke all on function private.my_qa_retailers() from public;
grant execute on function private.my_qa_retailers() to authenticated;

-- 2. Filled by the database on insert. Evidence paths must sit in the sender's own upload folder.
create or replace function private.concern_fill() returns trigger
language plpgsql security definer set search_path to '' as $$
declare s record; p text; folder text := auth.uid()::text || '/';
begin
  select st.name, st.retailer, st.brand_id into s from public.stores st where st.id = new.store_id;
  if s.brand_id is null and s.retailer is null then
    raise exception 'This store has no banana brand or retailer set, so there is no quality team to send to.';
  end if;
  new.brand_id := s.brand_id; new.store_name := s.name; new.retailer := s.retailer;
  new.sent_by := auth.uid();
  select u.email into new.sender_email from auth.users u where u.id = auth.uid();
  new.sender_kind := case
    when exists (select 1 from public.store_users su where su.store_id = new.store_id and su.email = lower(new.sender_email)) then 'store'
    when exists (select 1 from private.my_partner() mp where mp.kind = 'chain' and mp.role = 'specialist') then 'fieldspec'
    when exists (select 1 from private.my_partner() mp where mp.kind = 'chain') then 'chain'
    else 'admin' end;
  if new.barcode_path is not null and left(new.barcode_path, length(folder)) <> folder then raise exception 'bad evidence path'; end if;
  foreach p in array coalesce(new.evidence_paths, '{}') loop
    if left(p, length(folder)) <> folder then raise exception 'bad evidence path'; end if;
  end loop;
  new.status := 'new'; new.reply := null; new.replied_by_email := null; new.replied_at := null;
  new.photo_paths := coalesce((select array_agg(x.path) from (
      select (select ph.storage_path from public.scan_photos ph where ph.scan_id = q.scan_id and ph.photo_deleted_at is null order by ph.storage_path limit 1) as path
        from public.quality_reports q
       where q.store_id = new.store_id and not q.is_sample and q.issues && new.issues
         and q.created_at::date between new.date_from and new.date_to
       order by q.created_at desc limit 6) x where x.path is not null), '{}');
  new.counts := jsonb_build_object(
    'scans', (select count(*) from public.scans sc where sc.store_id = new.store_id and sc.created_at::date between new.date_from and new.date_to),
    'reports', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(q.issues) i, count(*) n from public.quality_reports q
                 where q.store_id = new.store_id and not q.is_sample and q.created_at::date between new.date_from and new.date_to group by 1) a),
    'walked_away_condition', (select count(*) from public.scans sc where sc.store_id = new.store_id and sc.take_home = 'no_condition' and sc.created_at::date between new.date_from and new.date_to),
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('at', c.created_at, 'leading', c.leading_stage, 'counts', c.stage_counts, 'readings', c.readings) order by c.created_at desc), '[]')
                 from (select * from public.store_checks sc2 where sc2.store_id = new.store_id and sc2.created_at::date between new.date_from and new.date_to order by sc2.created_at desc limit 7) c));
  return new;
end $$;

-- 3. Retailer QA reads its retailer's concerns (FieldSpecs and buyers already read theirs through their stores).
drop policy if exists quality_concerns_read on public.quality_concerns;
create policy quality_concerns_read on public.quality_concerns for select to authenticated
  using ((select private.can_store(store_id)) or brand_id in (select private.my_brand_ids())
         or lower(retailer) in (select private.my_qa_retailers()));

-- Retailer QA findings live in their own table so the brand cannot read them; senders and retailer QA can.
create table if not exists public.concern_qa (
  concern_id uuid primary key references public.quality_concerns(id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'checking', 'done')),
  findings text check (findings is null or char_length(findings) <= 2000),
  by_email text,
  updated_at timestamptz not null default now()
);
alter table public.concern_qa enable row level security;
drop policy if exists concern_qa_read on public.concern_qa;
create policy concern_qa_read on public.concern_qa for select to authenticated using (exists (
  select 1 from public.quality_concerns c where c.id = concern_id
     and ((select private.can_store(c.store_id)) or lower(c.retailer) in (select private.my_qa_retailers()))));
grant select on public.concern_qa to authenticated;

create or replace function public.answer_concern_qa(p_id uuid, p_status text, p_findings text)
returns void language plpgsql security definer set search_path to '' as $$
declare r text; me text;
begin
  select lower(retailer) into r from public.quality_concerns where id = p_id;
  if r is null or r not in (select private.my_qa_retailers()) then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'checking', 'done') then raise exception 'bad status'; end if;
  select u.email into me from auth.users u where u.id = auth.uid();
  insert into public.concern_qa (concern_id, status, findings, by_email, updated_at)
  values (p_id, p_status, nullif(left(btrim(coalesce(p_findings, '')), 2000), ''), me, now())
  on conflict (concern_id) do update set status = excluded.status,
     findings = coalesce(excluded.findings, public.concern_qa.findings), by_email = excluded.by_email, updated_at = now();
end $$;
revoke all on function public.answer_concern_qa(uuid, text, text) from public;
grant execute on function public.answer_concern_qa(uuid, text, text) to authenticated;

-- 4. Per-retailer QA settings: who gets the email, who is copied, the subject, and how fast QA should answer.
create table if not exists public.retailer_qa_settings (
  retailer text primary key check (retailer = lower(retailer) and char_length(retailer) between 1 and 80),
  qa_emails text[] not null default '{}' check (cardinality(qa_emails) <= 20),
  cc_emails text[] not null default '{}' check (cardinality(cc_emails) <= 20),
  subject_prefix text not null default 'Bananas – Quality Concern' check (char_length(subject_prefix) <= 80),
  response_hours integer not null default 48 check (response_hours between 1 and 720),
  updated_at timestamptz not null default now()
);
alter table public.retailer_qa_settings enable row level security;
drop policy if exists retailer_qa_settings_admin on public.retailer_qa_settings;
create policy retailer_qa_settings_admin on public.retailer_qa_settings for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
drop policy if exists retailer_qa_settings_chain_read on public.retailer_qa_settings;
create policy retailer_qa_settings_chain_read on public.retailer_qa_settings for select to authenticated
  using (retailer in (select lower(p.retailer) from private.my_partner() p where p.kind = 'chain'));
grant select, insert, update, delete on public.retailer_qa_settings to authenticated;

-- 5. Private bucket for staff evidence photos. Senders upload to their own folder; readers are whoever can see the concern.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('concern-evidence', 'concern-evidence', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
create or replace function private.can_see_evidence(p_path text) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.quality_concerns c
                  where (c.barcode_path = p_path or p_path = any(c.evidence_paths))
                    and ((select private.can_store(c.store_id)) or c.brand_id in (select private.my_brand_ids())
                         or lower(c.retailer) in (select private.my_qa_retailers())));
$$;
revoke all on function private.can_see_evidence(text) from public;
grant execute on function private.can_see_evidence(text) to authenticated;
drop policy if exists concern_evidence_upload on storage.objects;
create policy concern_evidence_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'concern-evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists concern_evidence_read on storage.objects;
create policy concern_evidence_read on storage.objects for select to authenticated
  using (bucket_id = 'concern-evidence' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.can_see_evidence(name))));
drop policy if exists concern_evidence_admin_delete on storage.objects;
create policy concern_evidence_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'concern-evidence' and (select private.is_admin()));

-- Used by the notify-concern function to check the caller is retailer QA for the concern's retailer.
create or replace function public.am_i_qa_for(p_retailer text) returns boolean
language sql stable security definer set search_path to '' as $$
  select lower(coalesce(p_retailer, '')) in (select private.my_qa_retailers());
$$;
revoke all on function public.am_i_qa_for(text) from public;
grant execute on function public.am_i_qa_for(text) to authenticated;

-- my_stores also returns retailer and region (store page and FieldSpec page need them).
drop function if exists public.my_stores();
create function public.my_stores()
 returns table(id uuid, name text, city text, state text, role text, brand_name text, offers_mode text, retailer text, region text)
 language sql stable security definer set search_path to '' as $function$
  select s.id, s.name, s.city, s.state,
         coalesce((select case when bool_or(su.role = 'manager') then 'manager' else 'staff' end
                     from public.store_users su join auth.users u on lower(u.email) = su.email
                    where su.store_id = s.id and u.id = (select auth.uid()) having count(*) > 0), 'admin'),
         b.name, s.offers_mode, s.retailer, s.region
    from public.stores s left join public.brands b on b.id = s.brand_id
   where s.id in (select private.my_store_ids())
   order by s.name;
$function$;
revoke all on function public.my_stores() from public, anon;
grant execute on function public.my_stores() to authenticated;
