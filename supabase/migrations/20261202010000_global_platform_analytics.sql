-- Global platform analytics: country attribution and membership conversion funnel.
-- Anonymous events contain only a random session ID, route and optional country dial code.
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
    and (country_code is null or country_code ~ '^\+[0-9]{1,4}$')
    and ((auth.uid() is null and actor_uid is null) or actor_uid = auth.uid())
  );

-- A successful approval is recorded from the database, not trusted to the browser.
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


-- Keep a non-sensitive internal store reference so country-level merchant counts are distinct.
alter table public.platform_activity
  add column if not exists entity_id text;

create or replace function public.capture_platform_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  activity_kind text;
  activity_label text;
  activity_country text;
  activity_entity text;
  related_store_id text;
begin
  if tg_table_name = 'consultations' then
    activity_kind := 'consultation';
    activity_label := 'Consulta de producto';
    related_store_id := new.store_id;
  elsif tg_table_name = 'orders' then
    activity_kind := 'order';
    activity_label := 'Nuevo pedido';
    related_store_id := new.store_id;
  elsif tg_table_name = 'stores' then
    activity_kind := 'store';
    activity_label := case when tg_op = 'INSERT' then 'Nueva tienda' else 'Tienda actualizada' end;
    activity_country := coalesce(new.store_country_code, new.country_code);
    activity_entity := new.id;
  elsif tg_table_name = 'products' then
    activity_kind := 'product';
    activity_label := case when tg_op = 'INSERT' then 'Nuevo producto' else 'Producto actualizado' end;
    related_store_id := new.store_id;
  else
    return new;
  end if;

  if activity_country is null and related_store_id is not null then
    select coalesce(store_country_code, country_code)
      into activity_country
      from public.stores
      where id = related_store_id;
  end if;

  insert into public.platform_activity (event_type, route, actor_uid, country_code, entity_id)
  values (activity_kind, activity_label, auth.uid(), activity_country, activity_entity);

  return new;
end;
$$;
