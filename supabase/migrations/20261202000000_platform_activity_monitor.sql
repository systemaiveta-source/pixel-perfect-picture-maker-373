-- Global activity stream and live visitor presence for WhatsShop.
create table if not exists public.platform_activity (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (char_length(event_type) between 1 and 48),
  route text,
  visitor_id text,
  actor_uid uuid,
  created_at timestamptz not null default now()
);

create index if not exists platform_activity_created_at_idx
  on public.platform_activity (created_at desc);
create index if not exists platform_activity_event_type_idx
  on public.platform_activity (event_type, created_at desc);

alter table public.platform_activity enable row level security;

drop policy if exists "platform_activity_insert_visitor" on public.platform_activity;
create policy "platform_activity_insert_visitor"
  on public.platform_activity for insert to anon, authenticated
  with check (
    event_type = 'route_view'
    and char_length(coalesce(route, '')) <= 240
    and char_length(coalesce(visitor_id, '')) <= 80
    and ((auth.uid() is null and actor_uid is null) or actor_uid = auth.uid())
  );

drop policy if exists "platform_activity_admin_read" on public.platform_activity;
create policy "platform_activity_admin_read"
  on public.platform_activity for select to authenticated
  using (public.is_platform_admin());

grant insert on public.platform_activity to anon, authenticated;
grant select on public.platform_activity to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.platform_activity;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- Persist business events at the database layer so they remain available
-- after the admin dashboard disconnects. Never copy customer/order PII.
create or replace function public.capture_platform_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  activity_kind text;
  activity_label text;
begin
  if tg_table_name = 'consultations' then
    activity_kind := 'consultation';
    activity_label := 'Consulta de producto';
  elsif tg_table_name = 'orders' then
    activity_kind := 'order';
    activity_label := 'Nuevo pedido';
  elsif tg_table_name = 'stores' then
    activity_kind := 'store';
    activity_label := case when tg_op = 'INSERT' then 'Nueva tienda' else 'Tienda actualizada' end;
  elsif tg_table_name = 'products' then
    activity_kind := 'product';
    activity_label := case when tg_op = 'INSERT' then 'Nuevo producto' else 'Producto actualizado' end;
  else
    return new;
  end if;

  insert into public.platform_activity (event_type, route, actor_uid)
  values (activity_kind, activity_label, auth.uid());

  return new;
end;
$$;

drop trigger if exists platform_activity_consultations_insert on public.consultations;
create trigger platform_activity_consultations_insert
after insert on public.consultations
for each row execute function public.capture_platform_activity();

drop trigger if exists platform_activity_orders_insert on public.orders;
create trigger platform_activity_orders_insert
after insert on public.orders
for each row execute function public.capture_platform_activity();

drop trigger if exists platform_activity_stores_change on public.stores;
create trigger platform_activity_stores_change
after insert or update on public.stores
for each row execute function public.capture_platform_activity();

drop trigger if exists platform_activity_products_change on public.products;
create trigger platform_activity_products_change
after insert or update on public.products
for each row execute function public.capture_platform_activity();


-- Extend the existing event stream with privacy-safe country and membership funnel data.
alter table public.platform_activity
  add column if not exists country_code text;

create index if not exists platform_activity_country_created_idx
  on public.platform_activity (country_code, created_at desc);

drop policy if exists "platform_activity_insert_visitor" on public.platform_activity;
create policy "platform_activity_insert_visitor"
  on public.platform_activity for insert to anon, authenticated
  with check (
    event_type = any (array[
      'route_view',
      'membership_plan_selected',
      'membership_checkout_started',
      'membership_payment_submitted'
    ]::text[])
    and char_length(coalesce(route, '')) <= 240
    and char_length(coalesce(visitor_id, '')) <= 80
    and (country_code is null or country_code ~ '^\\+[0-9]{1,4}$')
    and ((auth.uid() is null and actor_uid is null) or actor_uid = auth.uid())
  );

-- Record successful membership approvals without storing customer or payment details.
create or replace function public.capture_membership_payment_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'approved' and old.status is distinct from new.status
     and coalesce(new.request_type, 'subscription') <> 'verification' then
    insert into public.platform_activity (event_type, route, actor_uid)
    values ('membership_paid', '/admin/membresias', new.uid);
  end if;
  return new;
end;
$$;

drop trigger if exists platform_membership_payment_approved on public.payment_requests;
create trigger platform_membership_payment_approved
after update of status on public.payment_requests
for each row execute function public.capture_membership_payment_activity();
