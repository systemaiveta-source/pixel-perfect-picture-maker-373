-- Persist the customer's chosen delivery provider without dispatching before merchant approval.
alter table public.orders
  add column if not exists delivery_preference text not null default 'store';

alter table public.orders
  drop constraint if exists orders_delivery_preference_check,
  add constraint orders_delivery_preference_check
    check (delivery_preference in ('store', 'ober'));

create or replace function public.set_public_order_delivery_preference(
  p_order_id text,
  p_tracking_code uuid,
  p_delivery_preference text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current_preference text;
  v_shipping_fee numeric;
  v_order_status text;
  v_external_delivery_id text;
  v_external_delivery_status text;
begin
  if p_delivery_preference not in ('store', 'ober') then
    raise exception 'La modalidad de entrega no es válida.';
  end if;

  select o.delivery_preference, coalesce(o.shipping_fee, 0), o.status,
         coalesce(o.external_delivery_id, ''), coalesce(o.external_delivery_status, 'not_requested')
    into v_current_preference, v_shipping_fee, v_order_status,
         v_external_delivery_id, v_external_delivery_status
    from public.orders o
    join public.order_tracking t on t.order_id = o.id
   where o.id = p_order_id
     and t.tracking_code = p_tracking_code
   for update of o;

  if not found then
    raise exception 'No se encontró el pedido o el código de seguimiento no coincide.';
  end if;

  -- The public tracking token makes retries safe without charging/removing
  -- the merchant's shipping amount twice.
  if v_current_preference = p_delivery_preference then
    return true;
  end if;

  if v_order_status <> 'pending' or v_external_delivery_id <> ''
     or v_external_delivery_status <> 'not_requested' then
    raise exception 'La modalidad de entrega ya no se puede modificar.';
  end if;

  if p_delivery_preference = 'ober' then
    if not exists (
      select 1 from public.orders
       where id = p_order_id
         and delivery_latitude is not null
         and delivery_longitude is not null
    ) then
      raise exception 'Comparte la ubicación GPS antes de solicitar OBER.';
    end if;

    -- OBER's driver fee is separate from the store's own shipping amount.
    -- Remove the store shipping fee from the merchandise order and tracking total.
    update public.orders
       set delivery_preference = 'ober',
           total_amount = greatest(0, total_amount - v_shipping_fee),
           shipping_fee = 0,
           shipping_method = '',
           updated_at = now()
     where id = p_order_id;

    update public.order_tracking
       set total_amount = greatest(0, total_amount - v_shipping_fee),
           updated_at = now()
     where order_id = p_order_id;
  else
    update public.orders
       set delivery_preference = 'store',
           updated_at = now()
     where id = p_order_id;
  end if;

  return true;
end;
$$;
revoke all on function public.set_public_order_delivery_preference(text, uuid, text) from public;
grant execute on function public.set_public_order_delivery_preference(text, uuid, text) to anon, authenticated;
