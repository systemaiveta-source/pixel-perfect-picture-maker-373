alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan = any (array['free'::text, 'pro'::text, 'business'::text, 'enterprise'::text]));
alter table public.stores drop constraint if exists stores_plan_check;
alter table public.stores add constraint stores_plan_check check (plan = any (array['free'::text, 'pro'::text, 'business'::text, 'enterprise'::text]));
alter table public.payment_requests drop constraint if exists payment_requests_plan_check;
alter table public.payment_requests add constraint payment_requests_plan_check check (plan = any (array['free'::text, 'pro'::text, 'business'::text, 'enterprise'::text]));
