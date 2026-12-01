-- Quality concerns: a chain buyer or a store manager sends a concern about a store's bananas to the quality team
-- of the brand that store carries. The producer replies and sets a status. Sending a concern names that store
-- to that brand for that one concern; the store's other data stays unnamed.
create table if not exists public.quality_concerns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete set null,
  store_name text,
  retailer text,
  sent_by uuid default auth.uid(),
  sender_email text,
  sender_kind text check (sender_kind in ('store', 'chain', 'admin')),
  issues text[] not null check (cardinality(issues) between 1 and 6
    and issues <@ array['bruising','too_many_spots','split_peel','color_off','stem_damage','other']::text[]),
  date_from date not null,
  date_to date not null,
  note text check (note is null or char_length(note) <= 1000),
  photo_paths text[] not null default '{}',
  counts jsonb not null default '{}'::jsonb,
  status text not null default 'new' check (status in ('new', 'looking', 'resolved')),
  reply text check (reply is null or char_length(reply) <= 1000),
  replied_by_email text,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (date_to >= date_from and date_to - date_from <= 90)
);
create index if not exists quality_concerns_brand on public.quality_concerns(brand_id, created_at desc);
create index if not exists quality_concerns_store on public.quality_concerns(store_id, created_at desc);

-- Filled by the database, not the sender: brand, store name, who sent it, the store's photos and counts for the dates.
create or replace function private.concern_fill() returns trigger
language plpgsql security definer set search_path to '' as $$
declare s record;
begin
  select st.name, st.retailer, st.brand_id into s from public.stores st where st.id = new.store_id;
  if s.brand_id is null then raise exception 'This store has no banana brand set, so there is no brand quality team to send to.'; end if;
  new.brand_id := s.brand_id; new.store_name := s.name; new.retailer := s.retailer;
  new.sent_by := auth.uid();
  select u.email into new.sender_email from auth.users u where u.id = auth.uid();
  new.sender_kind := case
    when exists (select 1 from public.store_users su where su.store_id = new.store_id and su.email = lower(new.sender_email)) then 'store'
    when exists (select 1 from private.my_partner() p where p.kind = 'chain') then 'chain'
    else 'admin' end;
  new.status := 'new'; new.reply := null; new.replied_by_email := null; new.replied_at := null;
  new.photo_paths := coalesce((select array_agg(x.path) from (
      select (select p.storage_path from public.scan_photos p where p.scan_id = q.scan_id and p.photo_deleted_at is null order by p.storage_path limit 1) as path
        from public.quality_reports q
       where q.store_id = new.store_id and not q.is_sample and q.issues && new.issues
         and q.created_at::date between new.date_from and new.date_to
       order by q.created_at desc limit 6) x where x.path is not null), '{}');
  new.counts := jsonb_build_object(
    'scans', (select count(*) from public.scans sc where sc.store_id = new.store_id and sc.created_at::date between new.date_from and new.date_to),
    'reports', (select coalesce(jsonb_object_agg(i, n), '{}') from (select unnest(q.issues) i, count(*) n from public.quality_reports q
                 where q.store_id = new.store_id and not q.is_sample and q.created_at::date between new.date_from and new.date_to group by 1) a),
    'walked_away_condition', (select count(*) from public.scans sc where sc.store_id = new.store_id and sc.take_home = 'no_condition' and sc.created_at::date between new.date_from and new.date_to));
  return new;
end $$;
drop trigger if exists quality_concerns_fill on public.quality_concerns;
create trigger quality_concerns_fill before insert on public.quality_concerns for each row execute function private.concern_fill();

alter table public.quality_concerns enable row level security;
drop policy if exists quality_concerns_send on public.quality_concerns;
create policy quality_concerns_send on public.quality_concerns for insert to authenticated
  with check ((select private.can_store(store_id)));
drop policy if exists quality_concerns_read on public.quality_concerns;
create policy quality_concerns_read on public.quality_concerns for select to authenticated
  using ((select private.can_store(store_id)) or brand_id in (select private.my_brand_ids()));
drop policy if exists quality_concerns_admin_delete on public.quality_concerns;
create policy quality_concerns_admin_delete on public.quality_concerns for delete to authenticated using ((select private.is_admin()));
grant select, insert, delete on public.quality_concerns to authenticated;

-- The producer answers: status and a reply. Senders cannot change a concern after sending.
create or replace function public.answer_concern(p_id uuid, p_status text, p_reply text)
returns void language plpgsql security definer set search_path to '' as $$
declare b uuid;
begin
  select brand_id into b from public.quality_concerns where id = p_id;
  if b is null or b not in (select private.my_brand_ids()) then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'looking', 'resolved') then raise exception 'bad status'; end if;
  update public.quality_concerns
     set status = p_status,
         reply = case when nullif(btrim(p_reply), '') is null then reply else left(btrim(p_reply), 1000) end,
         replied_by_email = case when nullif(btrim(p_reply), '') is null then replied_by_email else (select u.email from auth.users u where u.id = auth.uid()) end,
         replied_at = case when nullif(btrim(p_reply), '') is null then replied_at else now() end,
         updated_at = now()
   where id = p_id;
end $$;
revoke all on function public.answer_concern(uuid, text, text) from public;
grant execute on function public.answer_concern(uuid, text, text) to authenticated;

-- The producer may open the photos attached to a concern about its brand (even without the paid feedback option).
drop policy if exists scan_photos_bucket_concern_read on storage.objects;
create policy scan_photos_bucket_concern_read on storage.objects for select to authenticated using (
  bucket_id = 'scan-photos'
  and exists (select 1 from public.quality_concerns c
               where name = any(c.photo_paths) and c.brand_id in (select private.my_brand_ids())));
