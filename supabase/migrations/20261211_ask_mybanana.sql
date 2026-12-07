-- Ask MyBanana: an AI assistant for shoppers, grounded in an admin-approved knowledge base.
-- Shoppers use it without an account (device id + an anonymous session id, as elsewhere in the app).
-- Events are structured counts with no transcripts or contact details. Shopper issue reports are stored with
-- confirmed store/brand only ("Unknown" stays unknown) and are visible to the store's chain QA, the confirmed
-- brand's quality team and My Banana. Coupons and rewards are reused from the existing system, never duplicated.

-- ---------- settings ----------
create table if not exists public.ask_settings (
  id smallint primary key default 1 check (id = 1),
  ask_on boolean not null default true,
  model text not null default 'claude-haiku-5-5' check (char_length(model) <= 60),
  max_answer_tokens integer not null default 400 check (max_answer_tokens between 100 and 1500),
  session_daily_limit integer not null default 30 check (session_daily_limit between 1 and 500),   -- questions per session per day
  daily_limit integer not null default 2000 check (daily_limit between 1 and 100000),            -- AI questions per day, all shoppers
  monthly_token_limit bigint not null default 20000000 check (monthly_token_limit > 0),
  retention_days integer not null default 30 check (retention_days between 1 and 365),            -- unanswered questions and transcripts
  keep_transcripts boolean not null default false,
  report_retention_days integer not null default 365 check (report_retention_days between 30 and 1825),
  updated_at timestamptz not null default now()
);
insert into public.ask_settings (id) values (1) on conflict do nothing;

-- ---------- approved knowledge ----------
create table if not exists public.ask_knowledge (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('stages', 'storage', 'appearance', 'recipes', 'features', 'stores', 'producers')),
  title text not null check (char_length(title) between 3 and 160),
  answer text not null check (char_length(answer) between 3 and 2000),
  stage smallint check (stage between 1 and 4),
  store_id uuid references public.stores(id) on delete cascade,
  brand_id uuid references public.brands(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ask_knowledge_status_idx on public.ask_knowledge(status, category);

create table if not exists public.ask_destinations (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 2 and 60),
  url text not null check (url ~ '^(https://|mailto:)'),
  kind text not null default 'support' check (kind in ('support', 'recipe', 'brand', 'store', 'app')),
  brand_id uuid references public.brands(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- sessions, events, usage ----------
create table if not exists public.ask_sessions (
  id uuid primary key,                                   -- made on the phone; anonymous
  device_id uuid references public.devices(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  started_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists ask_sessions_store_idx on public.ask_sessions(store_id, started_at);

create table if not exists public.ask_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.ask_sessions(id) on delete cascade,
  event text not null check (event in ('opened', 'question', 'recommendation', 'stage_viewed', 'helpful', 'feedback', 'link_click',
                                       'offer_displayed', 'offer_opened')),
  store_id uuid references public.stores(id) on delete set null,
  brand_id uuid references public.brands(id) on delete set null,   -- only when the shopper confirmed it
  category text check (category is null or char_length(category) <= 40),
  stage smallint check (stage between 1 and 4),
  plan text check (plan is null or plan in ('today', 'few_days', 'later_week')),
  use text check (use is null or use in ('fresh', 'lunches', 'smoothies', 'baking')),
  helpful boolean,
  answered boolean,
  destination_id uuid references public.ask_destinations(id) on delete set null,
  campaign text check (campaign is null or char_length(campaign) <= 60),
  created_at timestamptz not null default now()
);
create index if not exists ask_events_idx on public.ask_events(event, created_at);
create index if not exists ask_events_store_idx on public.ask_events(store_id, created_at);

create table if not exists public.ask_usage (
  day date primary key,
  questions integer not null default 0,
  ai_calls integer not null default 0,
  tokens_in bigint not null default 0,
  tokens_out bigint not null default 0,
  errors integer not null default 0
);

-- questions the knowledge base could not answer (text kept only for retention_days, contact details masked)
create table if not exists public.ask_unanswered (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.ask_sessions(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,
  question text not null check (char_length(question) <= 600),
  category text,
  status text not null default 'new' check (status in ('new', 'answered', 'dismissed')),
  knowledge_id uuid references public.ask_knowledge(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.ask_transcripts (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.ask_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  body text not null check (char_length(body) <= 4000),
  created_at timestamptz not null default now()
);

-- ---------- shopper issue reports ----------
create table if not exists public.ask_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.ask_sessions(id) on delete set null,
  device_id uuid references public.devices(id) on delete set null,
  store_id uuid references public.stores(id) on delete set null,        -- null = unknown store
  store_from_qr boolean not null default false,
  brand_id uuid references public.brands(id) on delete set null,        -- null = unknown brand (never inferred)
  category text not null check (category in ('bruising', 'scarring', 'too_green', 'too_ripe', 'split', 'mold', 'damaged', 'taste', 'other')),
  description text check (description is null or char_length(description) <= 1000),
  photo_path text check (photo_path is null or char_length(photo_path) <= 300),
  wants_reply boolean not null default false,
  contact_name text check (contact_name is null or char_length(contact_name) <= 80),
  contact text check (contact is null or char_length(contact) <= 160),
  status text not null default 'new' check (status in ('new', 'reviewing', 'resolved', 'closed')),
  resolution text check (resolution is null or char_length(resolution) <= 600),
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ask_reports_store_idx on public.ask_reports(store_id, created_at);
create index if not exists ask_reports_brand_idx on public.ask_reports(brand_id, created_at);

-- ---------- RLS: admin only; everyone else through functions ----------
alter table public.ask_settings enable row level security;
alter table public.ask_knowledge enable row level security;
alter table public.ask_destinations enable row level security;
alter table public.ask_sessions enable row level security;
alter table public.ask_events enable row level security;
alter table public.ask_usage enable row level security;
alter table public.ask_unanswered enable row level security;
alter table public.ask_transcripts enable row level security;
alter table public.ask_reports enable row level security;
create policy ask_settings_admin on public.ask_settings for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy ask_knowledge_admin on public.ask_knowledge for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy ask_destinations_admin on public.ask_destinations for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy ask_unanswered_admin on public.ask_unanswered for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy ask_reports_admin on public.ask_reports for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy ask_usage_admin on public.ask_usage for select to authenticated using ((select private.is_admin()));
create policy ask_events_admin on public.ask_events for select to authenticated using ((select private.is_admin()));
grant select, update on public.ask_settings to authenticated;
grant select, insert, update, delete on public.ask_knowledge, public.ask_destinations to authenticated;
grant select, update, delete on public.ask_unanswered, public.ask_reports to authenticated;
grant select on public.ask_usage, public.ask_events to authenticated;

-- ---------- helpers ----------
create or replace function private.ask_mask(t text) returns text language sql immutable set search_path to '' as $$
  select regexp_replace(regexp_replace(coalesce(t, ''), '[^\s@]+@[^\s@]+\.[^\s@]+', '[email]', 'g'), '\+?\d[\d\s().-]{7,}\d', '[phone]', 'g');
$$;
create or replace function private.ask_touch(p_session uuid, p_device uuid, p_store uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  insert into public.ask_sessions (id, device_id, store_id)
    values (p_session, case when exists (select 1 from public.devices d where d.id = p_device) then p_device end,
            case when exists (select 1 from public.stores s where s.id = p_store and s.active) then p_store end)
  on conflict (id) do update set last_at = now(), store_id = coalesce(excluded.store_id, public.ask_sessions.store_id);
end $$;

-- What the assistant may offer: only existing features that are switched on for this store. Never invents offers.
create or replace function public.ask_context(p_device uuid, p_store uuid) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'on', (select a.ask_on from public.ask_settings a where a.id = 1),
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'city', s.city, 'brand_id', s.brand_id,
                 'brand', (select b.name from public.brands b where b.id = s.brand_id and b.kind = 'brand')) from public.stores s where s.id = p_store and s.active),
    'coupons', coalesce((select s.coupons_on from public.stores s where s.id = p_store and s.active), false),
    'rewards', coalesce((select r.rewards_on from public.rewards_settings r where r.id = 1), false)
               and coalesce((select s.rewards_accepted from public.stores s where s.id = p_store and s.active), false),
    'brands', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name) from public.brands b where b.kind = 'brand' and b.active), '[]'),
    'stages', (select jsonb_agg(jsonb_build_object('stage', k.stage, 'title', k.title, 'answer', k.answer) order by k.stage) from public.ask_knowledge k
                where k.status = 'approved' and k.category = 'stages' and k.stage is not null),
    'storage', (select jsonb_agg(jsonb_build_object('stage', k.stage, 'answer', k.answer) order by k.stage) from public.ask_knowledge k
                where k.status = 'approved' and k.category = 'storage' and k.stage is not null),
    'recipes', (select jsonb_agg(jsonb_build_object('stage', k.stage, 'answer', k.answer) order by k.stage, k.updated_at desc) from public.ask_knowledge k
                where k.status = 'approved' and k.category = 'recipes' and k.stage is not null),
    'destinations', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'label', d.label, 'url', d.url, 'kind', d.kind)) from public.ask_destinations d where d.active), '[]'));
$$;

-- Structured analytics. Server checks every value; brand only when the shopper confirmed it; no free text.
create or replace function public.ask_event(p_session uuid, p_device uuid, p_store uuid, p_event text, p jsonb) returns boolean
language plpgsql security definer set search_path to '' as $$
declare st uuid;
begin
  if p_session is null or p_event not in ('opened', 'recommendation', 'stage_viewed', 'helpful', 'link_click', 'offer_displayed', 'offer_opened') then return false; end if;
  perform private.ask_touch(p_session, p_device, p_store);
  select s.store_id into st from public.ask_sessions s where s.id = p_session;
  insert into public.ask_events (session_id, event, store_id, brand_id, category, stage, plan, use, helpful, destination_id, campaign)
  values (p_session, p_event, st,
    case when (p->>'brand_confirmed')::boolean and exists (select 1 from public.brands b where b.id::text = p->>'brand_id') then (p->>'brand_id')::uuid end,
    left(p->>'category', 40),
    case when p->>'stage' ~ '^[1-4]$' then (p->>'stage')::smallint end,
    case when p->>'plan' in ('today', 'few_days', 'later_week') then p->>'plan' end,
    case when p->>'use' in ('fresh', 'lunches', 'smoothies', 'baking') then p->>'use' end,
    (p->>'helpful')::boolean,
    case when exists (select 1 from public.ask_destinations d where d.id::text = p->>'destination_id') then (p->>'destination_id')::uuid end,
    case when p_event in ('offer_displayed', 'offer_opened') then left(p->>'campaign', 60) end);
  return true;
exception when others then return false;
end $$;

-- A shopper-confirmed issue report. Store and brand stay null ("unknown") unless given; nothing is inferred.
create or replace function public.ask_report(p_session uuid, p_device uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare st uuid; br uuid; rid uuid; ph text; recent int;
begin
  if p_session is null or coalesce(p->>'confirmed', '') <> 'true' then return jsonb_build_object('ok', false, 'message', 'Please review and confirm the report first.'); end if;
  if p->>'category' not in ('bruising', 'scarring', 'too_green', 'too_ripe', 'split', 'mold', 'damaged', 'taste', 'other') then return jsonb_build_object('ok', false, 'message', 'Pick what was wrong.'); end if;
  select count(*) into recent from public.ask_reports r where r.device_id = p_device and r.created_at > now() - interval '1 hour';
  if recent >= 5 then return jsonb_build_object('ok', false, 'message', 'You have sent several reports in the last hour. Please try again later.'); end if;
  select s.id into st from public.stores s where s.id::text = p->>'store_id' and s.active;
  select b.id into br from public.brands b where b.id::text = p->>'brand_id' and b.kind = 'brand';
  ph := case when p->>'photo' like 'ask/' || p_session::text || '/%' then left(p->>'photo', 300) end;
  perform private.ask_touch(p_session, p_device, st);
  insert into public.ask_reports (session_id, device_id, store_id, store_from_qr, brand_id, category, description, photo_path, wants_reply, contact_name, contact)
  values (p_session, case when exists (select 1 from public.devices d where d.id = p_device) then p_device end, st, st is not null and coalesce((p->>'store_from_qr')::boolean, false), br,
    p->>'category', left(nullif(trim(p->>'description'), ''), 1000), ph, coalesce((p->>'wants_reply')::boolean, false),
    case when (p->>'wants_reply')::boolean then left(nullif(trim(p->>'contact_name'), ''), 80) end,
    case when (p->>'wants_reply')::boolean then left(nullif(trim(p->>'contact'), ''), 160) end)
  returning id into rid;
  insert into public.ask_events (session_id, event, store_id, brand_id, category) values (p_session, 'feedback', st, br, p->>'category');
  return jsonb_build_object('ok', true, 'id', rid);
end $$;

-- ---------- server-only (edge function, service role) ----------
create or replace function public.ask_server_begin(p_session uuid, p_device uuid, p_store uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare a public.ask_settings; today date := (now() at time zone 'America/New_York')::date; u public.ask_usage; mine int; month_tokens bigint;
begin
  select * into a from public.ask_settings where id = 1;
  if not a.ask_on then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  perform private.ask_touch(p_session, p_device, p_store);
  insert into public.ask_usage (day) values (today) on conflict do nothing;
  select * into u from public.ask_usage where day = today;
  select count(*) into mine from public.ask_events e where e.session_id = p_session and e.event = 'question' and e.created_at > now() - interval '1 day';
  select coalesce(sum(x.tokens_in + x.tokens_out), 0) into month_tokens from public.ask_usage x where x.day >= date_trunc('month', today)::date;
  if mine >= a.session_daily_limit then return jsonb_build_object('ok', false, 'reason', 'session_limit'); end if;
  if u.questions >= a.daily_limit or month_tokens >= a.monthly_token_limit then return jsonb_build_object('ok', false, 'reason', 'daily_limit'); end if;
  update public.ask_usage set questions = questions + 1 where day = today;
  return jsonb_build_object('ok', true, 'model', a.model, 'max_tokens', a.max_answer_tokens, 'keep_transcripts', a.keep_transcripts,
    'store_id', (select s.store_id from public.ask_sessions s where s.id = p_session),
    'knowledge', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'category', k.category, 'title', k.title, 'answer', k.answer, 'stage', k.stage,
         'store', (select s.name from public.stores s where s.id = k.store_id), 'brand', (select b.name from public.brands b where b.id = k.brand_id)))
       from public.ask_knowledge k where k.status = 'approved' and (k.store_id is null or k.store_id = p_store)), '[]'));
end $$;

create or replace function public.ask_server_finish(p_session uuid, p jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare today date := (now() at time zone 'America/New_York')::date; st uuid; keep boolean;
begin
  select s.store_id into st from public.ask_sessions s where s.id = p_session;
  insert into public.ask_events (session_id, event, store_id, category, answered)
    values (p_session, 'question', st, left(p->>'category', 40), (p->>'answered')::boolean);
  update public.ask_usage set ai_calls = ai_calls + coalesce((p->>'ai_call')::int, 0), tokens_in = tokens_in + coalesce((p->>'tokens_in')::bigint, 0),
         tokens_out = tokens_out + coalesce((p->>'tokens_out')::bigint, 0), errors = errors + coalesce((p->>'error')::int, 0) where day = today;
  if coalesce((p->>'answered')::boolean, true) = false and coalesce(p->>'question', '') <> '' then
    insert into public.ask_unanswered (session_id, store_id, question, category) values (p_session, st, left(private.ask_mask(p->>'question'), 600), left(p->>'category', 40));
  end if;
  select a.keep_transcripts into keep from public.ask_settings a where a.id = 1;
  if keep and coalesce(p->>'question', '') <> '' then
    insert into public.ask_transcripts (session_id, role, body) values (p_session, 'user', left(private.ask_mask(p->>'question'), 4000)), (p_session, 'assistant', left(coalesce(p->>'answer', ''), 4000));
  end if;
end $$;

-- ---------- insights (server-side permissions) ----------
create or replace function private.ask_chain_store_ids(p_retailer text) returns setof uuid
language sql stable security definer set search_path to '' as $$
  select s.id from public.stores s
   where lower(s.retailer) = lower(p_retailer)
     and ((select private.is_admin()) or exists (select 1 from private.my_partner() p where p.kind = 'chain' and lower(p.retailer) = lower(s.retailer)
                                                  and (p.region is null or p.region = s.region)));
$$;

create or replace function private.ask_summary(p_stores uuid[], p_brand uuid, p_since timestamptz) returns jsonb
language sql stable security definer set search_path to '' as $$
  with e as (select * from public.ask_events x where x.created_at >= p_since
              and (p_stores is null or x.store_id = any(p_stores)) and (p_brand is null or x.brand_id = p_brand))
  select jsonb_build_object(
    'sessions', (select count(distinct session_id) from e),
    'interactions', (select count(*) from e),
    'opened', (select count(*) from e where event = 'opened'),
    'questions', (select count(*) from e where event = 'question'),
    'answered', (select count(*) from e where event = 'question' and answered),
    'categories', (select coalesce(jsonb_object_agg(c, n), '{}') from (select category c, count(*) n from e where event = 'question' and category is not null group by 1 order by 2 desc limit 12) a),
    'recommendations', (select count(*) from e where event = 'recommendation'),
    'stages', (select coalesce(jsonb_object_agg(stage, n), '{}') from (select stage, count(*) n from e where event = 'recommendation' and stage is not null group by 1) a),
    'plans', (select coalesce(jsonb_object_agg(plan, n), '{}') from (select plan, count(*) n from e where event = 'recommendation' and plan is not null group by 1) a),
    'uses', (select coalesce(jsonb_object_agg(use, n), '{}') from (select use, count(*) n from e where event = 'recommendation' and use is not null group by 1) a),
    'stage_views', (select count(*) from e where event = 'stage_viewed'),
    'helpful_yes', (select count(*) from e where event = 'helpful' and helpful),
    'helpful_no', (select count(*) from e where event = 'helpful' and not helpful),
    'link_clicks', (select count(*) from e where event = 'link_click'),
    'offers_displayed', (select count(*) from e where event = 'offer_displayed'),
    'offers_opened', (select count(*) from e where event = 'offer_opened'));
$$;

create or replace function public.ask_insights_chain(p_retailer text, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare ids uuid[]; since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  ids := array(select private.ask_chain_store_ids(p_retailer));
  if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'not allowed'; end if;
  return private.ask_summary(ids, null, since) || jsonb_build_object(
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'store', s.name, 'brand', coalesce(b.name, 'Unknown'), 'category', r.category, 'description', r.description,
        'photo', r.photo_path, 'wants_reply', r.wants_reply, 'contact', case when r.wants_reply then concat_ws(' · ', r.contact_name, r.contact) end,
        'status', r.status, 'resolution', r.resolution, 'at', r.created_at) order by r.created_at desc)
      from public.ask_reports r join public.stores s on s.id = r.store_id left join public.brands b on b.id = r.brand_id
     where r.store_id = any(ids) and r.created_at >= since), '[]'),
    'coupons_on', exists (select 1 from public.stores s where s.id = any(ids) and s.coupons_on),
    'coupon_activity', case when exists (select 1 from public.stores s where s.id = any(ids) and s.coupons_on)
       then (select jsonb_build_object('shown', count(*) filter (where e.event = 'offer_displayed'), 'opened', count(*) filter (where e.event = 'offer_opened'))
               from public.ask_events e where e.store_id = any(ids) and e.created_at >= since) end);
end $$;

create or replace function public.ask_insights_brand(p_brand uuid, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365))); adm boolean := (select private.is_admin());
begin
  if not adm and (p_brand is null or p_brand not in (select private.my_brand_ids())) then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'summary', private.ask_summary(null, p_brand, since),
    'issues', (select coalesce(jsonb_object_agg(c, n), '{}') from (select r.category c, count(*) n from public.ask_reports r where r.brand_id = p_brand and r.created_at >= since group by 1) a),
    'locations', (select coalesce(jsonb_agg(jsonb_build_object('store', case when adm or s.brands_may_see then s.name else 'Store ' || chr(64 + least(26, k::int)) end, 'region', s.region, 'reports', n) order by n desc), '[]')
       from (select r.store_id, count(*) n, row_number() over (order by r.store_id) k from public.ask_reports r where r.brand_id = p_brand and r.store_id is not null and r.created_at >= since group by r.store_id) t
       join public.stores s on s.id = t.store_id),
    'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'category', r.category, 'description', r.description, 'photo', r.photo_path,
        'store', case when r.store_id is null then 'Unknown store' when adm or s.brands_may_see then s.name else 'A participating store' end,
        'contact', case when r.wants_reply then concat_ws(' · ', r.contact_name, r.contact) end, 'resolution', r.resolution,
        'status', r.status, 'at', r.created_at) order by r.created_at desc)
      from public.ask_reports r left join public.stores s on s.id = r.store_id where r.brand_id = p_brand and r.created_at >= since), '[]'),
    'education', coalesce((select jsonb_agg(jsonb_build_object('title', n.title, 'views', (select count(*) from public.news_events v where v.item_id = n.id and v.event = 'view' and v.created_at >= since),
        'done', (select count(*) from public.news_events v where v.item_id = n.id and v.event = 'done' and v.created_at >= since))) from public.news_items n where n.brand_id = p_brand), '[]'));
end $$;

-- chain QA or brand QA updates the status of a report they can see
create or replace function public.ask_report_status(p_report uuid, p_status text, p_resolution text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare r public.ask_reports; ok boolean;
begin
  select * into r from public.ask_reports x where x.id = p_report;
  if r.id is null or p_status not in ('new', 'reviewing', 'resolved', 'closed') then return false; end if;
  ok := (select private.is_admin())
     or (r.brand_id is not null and r.brand_id in (select private.my_brand_ids()))
     or exists (select 1 from public.stores s join private.my_partner() p on p.kind = 'chain' and lower(p.retailer) = lower(s.retailer) and (p.region is null or p.region = s.region) where s.id = r.store_id);
  if not ok then raise exception 'not allowed'; end if;
  update public.ask_reports x set status = p_status, resolution = left(nullif(trim(p_resolution), ''), 600), updated_by = (select lower(u.email) from auth.users u where u.id = (select auth.uid())), updated_at = now() where x.id = r.id;
  return true;
end $$;

create or replace function public.ask_admin(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not (select private.is_admin()) then raise exception 'not allowed'; end if;
  return jsonb_build_object('summary', private.ask_summary(null, null, since),
    'usage', coalesce((select jsonb_agg(row_to_json(u) order by u.day desc) from public.ask_usage u where u.day >= (since at time zone 'America/New_York')::date), '[]'),
    'month_tokens', (select coalesce(sum(u.tokens_in + u.tokens_out), 0) from public.ask_usage u where u.day >= date_trunc('month', now() at time zone 'America/New_York')::date),
    'unanswered_new', (select count(*) from public.ask_unanswered q where q.status = 'new'),
    'reports_new', (select count(*) from public.ask_reports r where r.status = 'new'),
    'unbranded_reports', (select count(*) from public.ask_reports r where r.brand_id is null and r.created_at >= since),
    'coupon_stores', (select count(*) from public.stores s where s.coupons_on and s.active),
    'reward_stores', (select count(*) from public.stores s where s.rewards_accepted and s.active),
    'rewards_on', (select r.rewards_on from public.rewards_settings r where r.id = 1));
end $$;

-- retention: unanswered question text and transcripts after retention_days; reports after report_retention_days
create or replace function private.ask_purge() returns void language plpgsql security definer set search_path to '' as $$
declare a public.ask_settings;
begin
  select * into a from public.ask_settings where id = 1;
  delete from public.ask_unanswered q where q.created_at < now() - make_interval(days => a.retention_days);
  delete from public.ask_transcripts t where t.created_at < now() - make_interval(days => a.retention_days);
  update public.ask_reports r set contact_name = null, contact = null where r.created_at < now() - make_interval(days => a.retention_days) and r.contact is not null and r.status in ('resolved', 'closed');
  delete from public.ask_reports r where r.created_at < now() - make_interval(days => a.report_retention_days);
end $$;
select cron.unschedule('syc-ask-purge') where exists (select 1 from cron.job where jobname = 'syc-ask-purge');
select cron.schedule('syc-ask-purge', '40 8 * * *', 'select private.ask_purge()');

-- ---------- grants (Supabase grants new functions to anon/authenticated directly: revoke explicitly) ----------
revoke execute on function public.ask_context(uuid, uuid), public.ask_event(uuid, uuid, uuid, text, jsonb), public.ask_report(uuid, uuid, jsonb),
  public.ask_server_begin(uuid, uuid, uuid), public.ask_server_finish(uuid, jsonb), public.ask_insights_chain(text, integer), public.ask_insights_brand(uuid, integer),
  public.ask_report_status(uuid, text, text), public.ask_admin(integer) from public, anon, authenticated;
grant execute on function public.ask_context(uuid, uuid), public.ask_event(uuid, uuid, uuid, text, jsonb), public.ask_report(uuid, uuid, jsonb) to anon, authenticated;
grant execute on function public.ask_insights_chain(text, integer), public.ask_insights_brand(uuid, integer), public.ask_report_status(uuid, text, text), public.ask_admin(integer) to authenticated;
grant execute on function public.ask_server_begin(uuid, uuid, uuid), public.ask_server_finish(uuid, jsonb) to service_role;

-- ---------- report photos: ask/<session>/... (insert by anyone, read by admin and the people who can see the report) ----------
insert into storage.buckets (id, name, public) values ('ask-photos', 'ask-photos', false) on conflict do nothing;
create policy ask_photos_insert on storage.objects for insert to anon, authenticated with check (bucket_id = 'ask-photos' and (storage.foldername(name))[1] = 'ask');
create policy ask_photos_read on storage.objects for select to authenticated using (bucket_id = 'ask-photos' and exists (
  select 1 from public.ask_reports r left join public.stores s on s.id = r.store_id where r.photo_path = name and (
    (select private.is_admin()) or (r.brand_id is not null and r.brand_id in (select private.my_brand_ids()))
    or exists (select 1 from private.my_partner() p where p.kind = 'chain' and lower(p.retailer) = lower(s.retailer) and (p.region is null or p.region = s.region)))));

-- ---------- starter knowledge (approved by My Banana; edit in admin) ----------
insert into public.ask_knowledge (category, stage, title, answer, status, approved_by, approved_at) values
 ('stages', 1, 'Stage 1: Green', 'Mostly green peel and firm fruit. Not ready to eat yet for most people. Good if you want bananas later in the week, or for cooking.', 'approved', 'My Banana', now()),
 ('stages', 2, 'Stage 2: Firm Ready', 'Yellow with some green at the tips. Firm and mildly sweet. Good for lunches, snacks and slicing over the next few days.', 'approved', 'My Banana', now()),
 ('stages', 3, 'Stage 3: Ripe Ready', 'Fully yellow. Softer and sweeter. Ready to eat now, and good for cereal and smoothies.', 'approved', 'My Banana', now()),
 ('stages', 4, 'Stage 4: Spotty', 'Yellow with brown spots. At its sweetest and softest. Great for banana bread, pancakes and smoothies, or peel and freeze for later.', 'approved', 'My Banana', now()),
 ('storage', 1, 'Storing green bananas', 'Keep green bananas at room temperature and out of the fridge until they are ripe. Cold stops them ripening properly. To speed them up, put them in a paper bag with an apple.', 'approved', 'My Banana', now()),
 ('storage', 2, 'Storing Firm Ready bananas', 'Keep them at room temperature, away from heat and direct sun. Keep them away from apples and avocados if you want them to ripen more slowly.', 'approved', 'My Banana', now()),
 ('storage', 3, 'Storing Ripe Ready bananas', 'Eat them soon, or put them in the fridge to keep them a few more days. The peel darkens in the fridge, but the fruit inside stays good.', 'approved', 'My Banana', now()),
 ('storage', 4, 'Storing Spotty bananas', 'Use them soon, or peel them and freeze them in a bag for smoothies and baking.', 'approved', 'My Banana', now()),
 ('appearance', null, 'Why do bananas get brown spots?', 'Brown spots are a normal part of ripening. As bananas ripen, starch turns to sugar and spots appear. Spotty bananas are sweeter and softer.', 'approved', 'My Banana', now()),
 ('appearance', null, 'Why is the peel black after the fridge?', 'Cold darkens the peel. The fruit inside is usually still fine if it was ripe when it went in. The app cannot judge food safety from a photo, so if the fruit smells or looks wrong inside, do not eat it.', 'approved', 'My Banana', now()),
 ('appearance', null, 'Why are my bananas ripening so fast?', 'Warm rooms and fruits like apples and avocados speed up ripening. Keep bananas in a cooler spot away from other fruit, and put ripe ones in the fridge.', 'approved', 'My Banana', now()),
 ('recipes', 4, 'Uses for Spotty bananas', 'Spotty bananas work well in banana bread, muffins, pancakes, oatmeal and smoothies. You can also peel, slice and freeze them for later.', 'approved', 'My Banana', now()),
 ('recipes', 3, 'Uses for Ripe Ready bananas', 'Eat them fresh, slice them on cereal or yogurt, or blend them into smoothies.', 'approved', 'My Banana', now()),
 ('features', null, 'How do I scan bananas?', 'Open mybanana.app at the banana display or scan the store sign. Hold the phone 12 to 24 inches from the bananas and tap Scan. The app shows the stage and tips.', 'approved', 'My Banana', now()),
 ('features', null, 'What is Home Mode?', 'Home Mode follows a bunch from the store to your kitchen. After a scan, tap Follow this bunch at home. The app reminds you to check it and gives storage tips.', 'approved', 'My Banana', now()),
 ('features', null, 'Do I need an account?', 'No. You can scan, ask questions and send feedback without an account.', 'approved', 'My Banana', now());

insert into public.ask_destinations (label, url, kind) values ('Email My Banana support', 'mailto:support@mybanana.app', 'support') on conflict do nothing;
