create table if not exists public.platform_customers (
  id uuid primary key default gen_random_uuid(),
  normalized_phone text not null unique check (normalized_phone ~ '^[0-9]{5,20}$'),
  phone text not null,
  customer_name text not null default '',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  total_orders integer not null default 0 check (total_orders >= 0),
  last_store_id text,
  updated_at timestamptz not null default now()
);
alter table public.platform_customers enable row level security;
drop policy if exists platform_customers_admin_read on public.platform_customers;
create policy platform_customers_admin_read on public.platform_customers
for select to authenticated using (private.is_platform_admin());
revoke all on public.platform_customers from anon, authenticated;
grant select on public.platform_customers to authenticated;
create or replace function public.capture_platform_customer_from_order()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_phone text;
begin
  v_phone := regexp_replace(coalesce(new.customer_phone, ''), '[^0-9]', '', 'g');
  if length(v_phone) between 5 and 20 then
    insert into public.platform_customers
      (normalized_phone, phone, customer_name, first_seen_at, last_seen_at, total_orders, last_store_id, updated_at)
    values (v_phone, new.customer_phone, coalesce(new.customer_name, ''), coalesce(new.created_at, now()), coalesce(new.created_at, now()), 1, new.store_id, now())
    on conflict (normalized_phone) do update set
      phone = excluded.phone,
      customer_name = case when excluded.customer_name <> '' then excluded.customer_name else platform_customers.customer_name end,
      last_seen_at = greatest(platform_customers.last_seen_at, excluded.last_seen_at),
      total_orders = platform_customers.total_orders + 1,
      last_store_id = excluded.last_store_id,
      updated_at = now();
  end if;
  return new;
end; $$;
drop trigger if exists trg_capture_platform_customer_from_order on public.orders;
create trigger trg_capture_platform_customer_from_order after insert on public.orders
for each row execute function public.capture_platform_customer_from_order();
