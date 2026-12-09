create or replace function public.set_public_order_delivery_location(
  p_order_id text, p_tracking_code uuid,
  p_latitude double precision, p_longitude double precision
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if p_latitude is null or p_longitude is null
     or p_latitude not between -90 and 90
     or p_longitude not between -180 and 180 then
    raise exception 'Coordenadas de entrega no válidas.';
  end if;
  if not exists (select 1 from public.order_tracking t where t.order_id=p_order_id and t.tracking_code=p_tracking_code) then
    raise exception 'El código de seguimiento no corresponde al pedido.';
  end if;
  update public.orders
     set delivery_latitude=p_latitude,
         delivery_longitude=p_longitude,
         updated_at=now()
   where id=p_order_id
     and coalesce(external_delivery_provider, '') = ''
     and coalesce(external_delivery_id, '') = ''
     and coalesce(external_delivery_status, 'not_requested') = 'not_requested';
  if not found then
    raise exception 'No se puede cambiar la ubicación: el pedido no existe o el despacho ya fue solicitado.';
  end if;
  return true;
end;
$$;
revoke all on function public.set_public_order_delivery_location(text,uuid,double precision,double precision) from public;
grant execute on function public.set_public_order_delivery_location(text,uuid,double precision,double precision) to anon, authenticated;
