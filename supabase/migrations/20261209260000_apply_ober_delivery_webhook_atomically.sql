-- Apply a signed OBER event and persist its receipt atomically.
-- The Edge Function verifies HMAC before calling this service-role-only RPC.
create or replace function public.apply_ober_delivery_webhook_event(
  p_event_id text,
  p_order_id text,
  p_delivery_id text,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_inserted_event text;
  v_allowed text[];
begin
  if p_event_id is null or coalesce(length(p_event_id), 0) = 0 or length(p_event_id) > 160
     or coalesce(length(p_order_id), 0) = 0 or length(p_order_id) > 120
     or coalesce(length(p_delivery_id), 0) = 0 or length(p_delivery_id) > 120
     or p_status is null or p_status not in ('searching','accepted','at_pickup','picked_up','in_transit','delivered','cancelled','no_driver') then
    raise exception 'Invalid OBER delivery webhook event' using errcode = '22023';
  end if;

  select *
    into v_order
    from public.orders
   where id = p_order_id
     and external_delivery_provider = 'ober'
   for update;

  if not found or v_order.external_delivery_id <> p_delivery_id then
    return jsonb_build_object('received', false, 'not_found', true);
  end if;

  insert into public.ober_delivery_webhook_events(event_id, order_id, event_type)
  values (p_event_id, p_order_id, p_status)
  on conflict (event_id) do nothing
  returning event_id into v_inserted_event;

  if v_inserted_event is null then
    return jsonb_build_object('received', true, 'duplicate', true);
  end if;

  v_allowed := case p_status
    when 'searching' then array['not_requested','dispatch_pending','searching']
    when 'accepted' then array['searching','accepted']
    when 'at_pickup' then array['accepted','at_pickup']
    when 'picked_up' then array['at_pickup','picked_up']
    when 'in_transit' then array['picked_up','in_transit']
    when 'delivered' then array['in_transit','delivered']
    when 'cancelled' then array['not_requested','dispatch_pending','searching','accepted','at_pickup','picked_up','in_transit']
    when 'no_driver' then array['searching','no_driver']
    else array[]::text[]
  end;

  if coalesce(v_order.external_delivery_status, 'not_requested') = any(v_allowed) then
    update public.orders
       set external_delivery_status = p_status,
           external_delivery_updated_at = now()
     where id = p_order_id
       and external_delivery_provider = 'ober'
       and external_delivery_id = p_delivery_id;
    return jsonb_build_object('received', true, 'updated', true, 'status', p_status);
  end if;

  return jsonb_build_object(
    'received', true,
    'stale_event_ignored', true,
    'current_status', v_order.external_delivery_status
  );
end;
$$;

revoke all on function public.apply_ober_delivery_webhook_event(text,text,text,text) from public, anon, authenticated;
grant execute on function public.apply_ober_delivery_webhook_event(text,text,text,text) to service_role;
