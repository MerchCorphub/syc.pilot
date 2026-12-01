-- Banana Coach, phase 1: the new shopper questions.
-- 1. Each store can carry the one banana brand it sells. When it does, shoppers are not asked for a brand.
alter table public.stores add column if not exists brand_id uuid references public.brands(id) on delete set null;

-- 2. Two answers on every result: did the shopper find bananas that fit, and are they taking them home.
alter table public.scans add column if not exists fit_answer text
  check (fit_answer is null or fit_answer in ('match', 'close', 'too_green', 'too_ripe'));
alter table public.scans add column if not exists take_home text
  check (take_home is null or take_home in ('yes', 'no_ripeness', 'no_condition'));

-- Shoppers are never signed in, so they set these through a guarded function (same rules as record_scan_feedback).
create or replace function public.record_scan_answers(p_scan_id uuid, p_device_id uuid, p_fit text, p_take_home text)
returns void language sql security definer set search_path to '' as $$
  update public.scans
     set fit_answer = case when p_fit in ('match', 'close', 'too_green', 'too_ripe') then p_fit else fit_answer end,
         take_home  = case when p_take_home in ('yes', 'no_ripeness', 'no_condition') then p_take_home else take_home end
   where id = p_scan_id
     and device_id = p_device_id
     and created_at > now() - interval '1 day';
$$;
revoke all on function public.record_scan_answers(uuid, uuid, text, text) from public;
grant execute on function public.record_scan_answers(uuid, uuid, text, text) to anon, authenticated;

-- 3. "How do they look?" now starts with "Looks great", so a report can be good news too.
alter table public.quality_reports drop constraint if exists quality_reports_issues_check;
alter table public.quality_reports add constraint quality_reports_issues_check check (
  cardinality(issues) between 1 and 7
  and issues <@ array['looks_great','bruising','too_many_spots','split_peel','color_off','stem_damage','other']::text[]);

-- 4. The result screen now asks these, so the end-of-visit survey stops repeating them.
--    They are switched off, not deleted, so past answers keep their questions.
update public.survey_questions set active = false
 where active and question_text in (
   'Which color stage do you like to buy?',
   'Did you buy this bunch?',
   'Did you notice any of these on the bananas you scanned?');

-- 5. A brand can write the thank-you message shoppers see after they answer (close the loop).
alter table public.brand_content drop constraint if exists brand_content_kind_check;
alter table public.brand_content add constraint brand_content_kind_check check (kind = any (array[
  'overview','article','ripeness','storage','recipe','video','faq','image','resource','waste','website','thank_you']));

-- 6. New anonymous events: brand taken from the store's setup, result answers sent, thank-you shown.
alter table public.engagement_events drop constraint if exists engagement_events_event_check;
alter table public.engagement_events add constraint engagement_events_event_check check (event = any (array[
  'session_started','brand_selected','brand_skipped','eating_time_selected','scan_completed','education_shown',
  'learn_more_opened','recipe_opened','cta_clicked','website_opened','brand_from_store','result_answers','thanks_shown']));
