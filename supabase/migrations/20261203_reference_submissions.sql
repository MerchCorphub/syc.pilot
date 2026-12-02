-- Stage photos sent by store staff and FieldSpecs ("Teach the coach"). They teach the coach only after an admin approves them.
create table public.reference_submissions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  stage smallint not null check (stage between 1 and 4),
  hue numeric not null, spot numeric not null default 0, l numeric not null default 0, chroma numeric not null default 0, cct numeric not null default 0,
  photo_path text not null check (char_length(photo_path) <= 300),
  note text check (note is null or char_length(note) <= 300),
  sender_id uuid not null default auth.uid(),
  sender_email text,
  sender_kind text not null default 'store' check (sender_kind in ('store','fieldspec','admin')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  sample_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index reference_submissions_status_idx on public.reference_submissions(status, created_at desc);
create index reference_submissions_sender_idx on public.reference_submissions(sender_id, created_at desc);
alter table public.reference_submissions enable row level security;

create or replace function private.reference_submission_fill() returns trigger
language plpgsql security definer set search_path to '' as $$
declare em text; is_store boolean;
begin
  if not (new.store_id in (select private.my_store_ids())) then raise exception 'not your store'; end if;
  select email into em from auth.users where id = auth.uid();
  new.sender_id := auth.uid(); new.sender_email := lower(em);
  new.status := 'pending'; new.sample_id := null; new.reviewed_at := null; new.created_at := now();
  if new.photo_path not like 'reference/sub/' || auth.uid()::text || '/%' then raise exception 'bad photo path'; end if;
  select exists (select 1 from public.store_users su where su.store_id = new.store_id and su.email = lower(em)) into is_store;
  new.sender_kind := case when is_store then 'store' when (select private.is_admin()) then 'admin' else 'fieldspec' end;
  return new;
end $$;
create trigger reference_submission_fill before insert on public.reference_submissions for each row execute function private.reference_submission_fill();

create policy reference_submissions_insert on public.reference_submissions for insert to authenticated
  with check (store_id in (select private.my_store_ids()));
create policy reference_submissions_read_own on public.reference_submissions for select to authenticated
  using (sender_id = (select auth.uid()) or (select private.is_admin()));
create policy reference_submissions_admin_update on public.reference_submissions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy reference_submissions_admin_delete on public.reference_submissions for delete to authenticated
  using ((select private.is_admin()));
grant select, insert on public.reference_submissions to authenticated;
grant update, delete on public.reference_submissions to authenticated;

-- Admin approves (optionally correcting the stage): the photo joins the coach's reference pictures.
create or replace function public.approve_reference_submission(p_id uuid, p_stage smallint default null) returns uuid
language plpgsql security definer set search_path to '' as $$
declare r public.reference_submissions; sid uuid := gen_random_uuid();
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  select * into r from public.reference_submissions where id = p_id for update;
  if r.id is null then raise exception 'not found'; end if;
  if r.status = 'approved' then return r.sample_id; end if;
  if p_stage is not null and (p_stage < 1 or p_stage > 4) then raise exception 'bad stage'; end if;
  insert into public.reference_samples(id, stage, hue, spot, l, chroma, cct, photo_path, source)
    values (sid, coalesce(p_stage, r.stage), r.hue, r.spot, r.l, r.chroma, r.cct, r.photo_path, r.sender_kind);
  update public.reference_submissions set status = 'approved', stage = coalesce(p_stage, r.stage), sample_id = sid, reviewed_at = now() where id = p_id;
  return sid;
end $$;
revoke all on function public.approve_reference_submission(uuid, smallint) from public, anon;
grant execute on function public.approve_reference_submission(uuid, smallint) to authenticated;

-- Submitters may read back their own submitted photos (scan-photos bucket, reference/sub/<uid>/...).
create policy scan_photos_bucket_own_reference_read on storage.objects for select to authenticated
  using (bucket_id = 'scan-photos' and (storage.foldername(name))[1] = 'reference' and (storage.foldername(name))[2] = 'sub'
         and (storage.foldername(name))[3] = (select auth.uid())::text);
