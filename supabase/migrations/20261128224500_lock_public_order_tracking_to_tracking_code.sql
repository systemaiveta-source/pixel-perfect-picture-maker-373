-- Restrict public order tracking to the unguessable per-order tracking code.
-- Do not allow lookup by the internal, timestamp-based orders.id.
create or replace function public.get_public_order_tracking_by_id(p_order_id text, p_store_slug text)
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
   where t.tracking_code::text = trim(p_order_id)
     and s.slug = lower(trim(p_store_slug))
     and s.status = 'active'
     and s.published = true
   limit 1;
$function$;
