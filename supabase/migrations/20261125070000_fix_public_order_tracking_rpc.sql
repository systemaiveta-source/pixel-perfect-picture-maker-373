-- Keep public tracking token-based and return the order ID expected by the original UI.
drop function if exists public.get_public_order_tracking(uuid);

create function public.get_public_order_tracking(p_tracking_code uuid)
returns table (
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
as $$
  select t.order_id, t.store_name, t.status, t.shipping_note, t.items_summary,
         t.cover_image_url, t.total_amount, t.currency, t.items_count,
         t.created_at, t.updated_at
  from public.order_tracking t
  join public.stores s on s.id = t.store_id
  where t.tracking_code = p_tracking_code
    and s.status = 'active'
    and s.published = true
  limit 1;
$$;

revoke all on function public.get_public_order_tracking(uuid) from public;
grant execute on function public.get_public_order_tracking(uuid) to anon, authenticated;
