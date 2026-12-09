-- Admin switch for the "Banana Coach for your store" card on the shopper home screen (off by default).
alter table public.home_settings add column if not exists show_store_card boolean not null default false;
create or replace function public.app_flags() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('store_card', coalesce((select h.show_store_card from public.home_settings h where h.id = 1), false));
$$;
revoke execute on function public.app_flags() from public;
grant execute on function public.app_flags() to anon, authenticated;
