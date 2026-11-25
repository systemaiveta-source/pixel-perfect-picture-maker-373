-- Approve a payment and activate every related record atomically.
create or replace function public.admin_approve_payment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.payment_requests%rowtype;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select * into v_req
  from public.payment_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'La solicitud ya fue procesada' using errcode = 'P0001';
  end if;

  update public.payment_requests
  set status = 'approved',
      admin_note = 'Depósito verificado y catálogo activado',
      updated_at = pg_catalog.now()
  where id = p_request_id;

  update public.stores
  set status = 'active', published = true, plan = v_req.plan, updated_at = pg_catalog.now()
  where id = v_req.store_id;

  update public.store_settings
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  update public.profiles
  set plan = v_req.plan, updated_at = pg_catalog.now()
  where uid = v_req.uid;

  update public.categories
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  update public.products
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  insert into public.activity_logs (actor_uid, actor_email, action, target_type, target_id, details)
  values (
    auth.uid(),
    coalesce(auth.jwt() ->> 'email', ''),
    'APPROVE_PAYMENT',
    'payment_request',
    p_request_id::text,
    pg_catalog.format('Comprobante aprobado ($%s USD · %s) y tienda /tienda/%s activada', v_req.amount_usd, v_req.plan, v_req.store_id)
  );
end;
$$;

revoke all on function public.admin_approve_payment_request(uuid) from public, anon;
grant execute on function public.admin_approve_payment_request(uuid) to authenticated;
