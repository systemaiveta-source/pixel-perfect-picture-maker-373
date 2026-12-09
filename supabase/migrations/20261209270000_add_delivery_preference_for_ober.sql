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
  v_updated_id text;
begin
  if p_delivery_preference not in ('store', 'ober') then
    raise exception 'La modalidad de entrega no es válida.';
  end if;

  if p_delivery_preference = 'ober' and not exists (
    select 1 from public.orders
    where id = p_order_id
      and delivery_latitude is not null
      and delivery_longitude is not null
  ) then
    raise exception 'Comparte la ubicación GPS antes de solicitar OBER.';
  end if;

  update public.orders o
     set delivery_preference = p_delivery_preference,
         updated_at = now()
    from public.order_tracking t
   where o.id = p_order_id
     and t.order_id = o.id
     and t.tracking_code = p_tracking_code
     and o.status = 'pending'
     and coalesce(o.external_delivery_id, '') = ''
     and coalesce(o.external_delivery_status, 'not_requested') = 'not_requested'
  returning o.id into v_updated_id;

  if v_updated_id is null then
    raise exception 'No se pudo actualizar la modalidad de entrega del pedido.';
  end if;

  return true;
end;
$$;

revoke all on function public.set_public_order_delivery_preference(text, uuid, text) from public;
grant execute on function public.set_public_order_delivery_preference(text, uuid, text) to anon, authenticated;
