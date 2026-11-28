-- Keep the order and customer-facing tracking row in sync atomically.
create or replace function private.sync_order_tracking_from_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.order_tracking
     set status = new.status,
         shipping_note = left(coalesce(new.shipping_note, ''), 240),
         updated_at = now()
   where order_id = new.id
     and store_id = new.store_id;
  return new;
end;
$$;

drop trigger if exists orders_sync_tracking_after_update on public.orders;
create trigger orders_sync_tracking_after_update
after update of status, shipping_note on public.orders
for each row
when (old.status is distinct from new.status or old.shipping_note is distinct from new.shipping_note)
execute function private.sync_order_tracking_from_order();

-- Repair rows that were previously left pending because the client updated
-- order_tracking by its UUID primary key instead of the order_id foreign key.
update public.order_tracking t
   set status = o.status,
       shipping_note = left(coalesce(o.shipping_note, ''), 240),
       updated_at = now()
  from public.orders o
 where o.id = t.order_id
   and o.store_id = t.store_id
   and (t.status is distinct from o.status
        or t.shipping_note is distinct from o.shipping_note);

-- Public order links use the human-readable order ID in ?pedido=...
-- Expose only non-sensitive tracking fields and require both the order ID
-- and the store slug. Customer phone/address/payment details are never returned.
create or replace function public.get_public_order_tracking_by_id(
  p_order_id text,
  p_store_slug text
)
returns table(
  id text,
  store_name text,
  status text,
  shipping_note text,
  items_summary text,
  cover_image_url text,
  total_amount numeric,
  currency text,
  items_count integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select t.order_id,
         t.store_name,
         t.status,
         t.shipping_note,
         t.items_summary,
         t.cover_image_url,
         t.total_amount,
         t.currency,
         t.items_count,
         t.created_at,
         t.updated_at
    from public.order_tracking t
    join public.stores s on s.id = t.store_id
   where t.order_id = p_order_id
     and s.slug = lower(trim(p_store_slug))
     and s.status = 'active'
     and s.published = true
   limit 1;
$function$;

revoke all on function public.get_public_order_tracking_by_id(text, text) from public;
grant execute on function public.get_public_order_tracking_by_id(text, text) to anon, authenticated;
