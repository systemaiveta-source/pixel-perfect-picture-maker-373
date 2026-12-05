insert into public.platform_customers
  (normalized_phone, phone, customer_name, first_seen_at, last_seen_at, total_orders, last_store_id, updated_at)
select regexp_replace(customer_phone, '[^0-9]', '', 'g'),
  (array_agg(customer_phone order by created_at desc))[1],
  (array_agg(customer_name order by created_at desc))[1],
  min(created_at), max(created_at), count(*)::integer,
  (array_agg(store_id order by created_at desc))[1], now()
from public.orders
where length(regexp_replace(coalesce(customer_phone,''), '[^0-9]', '', 'g')) between 5 and 20
group by regexp_replace(customer_phone, '[^0-9]', '', 'g')
on conflict (normalized_phone) do nothing;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='platform_customers') then
    alter publication supabase_realtime add table public.platform_customers;
  end if;
end $$;
