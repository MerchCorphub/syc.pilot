-- Talking QR codes: short audio guides a shopper hears after scanning a QR code (mybanana.app/listen/?g=<slug>).
-- Each guide has a script; if a recording is uploaded it plays, otherwise the phone reads the script aloud.
create table if not exists public.audio_guides (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}$'),
  title text not null check (char_length(title) between 2 and 120),
  script text not null check (char_length(script) between 10 and 4000),
  audio_path text check (audio_path is null or char_length(audio_path) <= 300),
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.audio_guides enable row level security;
drop policy if exists audio_guides_public_read on public.audio_guides;
create policy audio_guides_public_read on public.audio_guides for select to anon using (active);
drop policy if exists audio_guides_admin_all on public.audio_guides;
create policy audio_guides_admin_all on public.audio_guides for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant select on public.audio_guides to anon;
grant select, insert, update, delete on public.audio_guides to authenticated;

-- One row each time a guide is played (no shopper details).
create table if not exists public.audio_plays (
  id uuid primary key default gen_random_uuid(),
  guide_id uuid not null references public.audio_guides(id) on delete cascade,
  mode text not null check (mode in ('recording', 'voice')),
  created_at timestamptz not null default now()
);
create index if not exists audio_plays_guide on public.audio_plays(guide_id);
alter table public.audio_plays enable row level security;
drop policy if exists audio_plays_anon_insert on public.audio_plays;
create policy audio_plays_anon_insert on public.audio_plays for insert to anon with check (true);
drop policy if exists audio_plays_admin_all on public.audio_plays;
create policy audio_plays_admin_all on public.audio_plays for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant insert on public.audio_plays to anon;
grant select, insert, update, delete on public.audio_plays to authenticated;

-- Public bucket for the recordings (anyone can play; only admins can upload or delete).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audio-guides', 'audio-guides', true, 10485760, array['audio/mpeg','audio/mp4','audio/x-m4a','audio/aac','audio/wav','audio/x-wav','audio/webm','audio/ogg'])
on conflict (id) do nothing;
drop policy if exists audio_guides_bucket_admin_upload on storage.objects;
create policy audio_guides_bucket_admin_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'audio-guides' and (select private.is_admin()));
drop policy if exists audio_guides_bucket_admin_update on storage.objects;
create policy audio_guides_bucket_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'audio-guides' and (select private.is_admin()));
drop policy if exists audio_guides_bucket_admin_delete on storage.objects;
create policy audio_guides_bucket_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audio-guides' and (select private.is_admin()));

insert into public.audio_guides (slug, title, sort, script) values
('how-it-works', 'How My Banana works', 1,
'Welcome to My Banana. In less than a minute, your phone can show you how ripe these bananas are. Open my banana dot app, or scan the code on this sign. Pick your store, and if you like, the brand of bananas. Then tell us when you plan to eat them: today, tomorrow, in two or three days, or later this week. Hold your phone one to two feet from the bunch, in good light, and the app reads the color. You will see one of four ripeness stages, and whether that bunch fits your plan. It is a guide based on color, not a promise, so trust your own eyes too. If something looks wrong, like bruising or a split peel, you can tell us with one tap. No sign-up is needed. Thanks for trying My Banana.'),
('four-stages', 'The four banana stages', 2,
'Bananas change color as they ripen, and My Banana sorts them into four stages. Stage one is green: mostly green with some yellow. The fruit is firm, and it is a good pick if you plan to eat it later in the week. Stage two is firm ready: about half yellow and half green, good for eating in a day or two. Stage three is ripe ready: mostly yellow with just a little green, sweet and ready to eat today. Stage four is spotty: yellow with brown spots. It is the sweetest stage, and great for smoothies and banana bread. Pick the stage that matches when you plan to eat them.'),
('keep-fresh', 'Keeping bananas fresh at home', 3,
'Here are a few tips to keep your bananas at their best. Keep them at room temperature, out of direct sun. To slow ripening, keep them away from other fruit such as apples, which give off a natural gas that speeds ripening. To speed ripening, put them in a paper bag. Once they reach the ripeness you like, you can move them to the refrigerator. The peel will darken, but the fruit inside stays good for a few more days. Very ripe bananas can be peeled and frozen for smoothies and baking.')
on conflict (slug) do nothing;
