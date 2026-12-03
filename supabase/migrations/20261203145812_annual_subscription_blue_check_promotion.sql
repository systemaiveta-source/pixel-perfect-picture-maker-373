-- Give every successfully approved annual subscription the blue verified-store badge for one year.
-- The entitlement is granted only after the payment request is approved by a platform admin.
CREATE OR REPLACE FUNCTION public.admin_approve_payment_request(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_req public.payment_requests%rowtype;
  v_base_expiry timestamptz;
  v_expires_at timestamptz;
  v_agent_id uuid;
  v_percent numeric(5,2);
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into v_req from public.payment_requests where id = p_request_id for update;
  if not found then raise exception 'Solicitud no encontrada' using errcode = 'P0002'; end if;
  if v_req.status <> 'pending' then raise exception 'La solicitud ya fue procesada' using errcode = 'P0001'; end if;

  if v_req.request_type = 'verification' then
    if not exists (select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
       or not exists (select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
      raise exception 'Primero debes aprobar el documento de identidad y el registro comercial de la tienda.';
    end if;
    select greatest(coalesce(s.verification_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry
      from public.stores s where s.id=v_req.store_id for update;
    if not found then raise exception 'Tienda no encontrada' using errcode='P0002'; end if;
    v_expires_at := v_base_expiry + pg_catalog.make_interval(months=>v_req.duration_months);
    update public.stores set is_verified=true,verification_expires_at=v_expires_at,updated_at=pg_catalog.now() where id=v_req.store_id;
    update public.payment_requests set status='approved',admin_note='Depósito verificado y documentos comerciales aprobados; insignia azul activada',updated_at=pg_catalog.now() where id=p_request_id;
    insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
    values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_VERIFICATION','payment_request',p_request_id::text,
      pg_catalog.format('Verificación aprobada ($%s USD · %s meses) para /tienda/%s hasta %s',v_req.amount_usd,v_req.duration_months,v_req.store_id,v_expires_at));
    return;
  end if;

  select greatest(coalesce(p.subscription_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry from public.profiles p where p.uid=v_req.uid;
  v_expires_at := coalesce(v_base_expiry,pg_catalog.now()) + pg_catalog.make_interval(months=>v_req.duration_months);
  update public.payment_requests
    set status='approved',
        admin_note=case when v_req.duration_months >= 12
          then 'Depósito verificado y suscripción anual activada; check azul gratis por 12 meses'
          else 'Depósito verificado y suscripción activada' end,
        updated_at=pg_catalog.now()
    where id=p_request_id;
  update public.stores set status='active',published=true,plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now() where id=v_req.store_id;
  if v_req.duration_months >= 12 then
    update public.stores
      set is_verified=true,
          verification_expires_at=greatest(coalesce(verification_expires_at,pg_catalog.now()),pg_catalog.now()) + interval '12 months',
          updated_at=pg_catalog.now()
      where id=v_req.store_id;
  end if;
  update public.store_settings set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.profiles set plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now() where uid=v_req.uid;
  update public.categories set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.products set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;

  select r.agent_id into v_agent_id from public.sales_agent_referrals r where r.store_id=v_req.store_id;
  if v_agent_id is not null then
    select c.commission_percent into v_percent from public.sales_agent_default_commissions c
    where lower(c.plan)=lower(v_req.plan);
    if not found then
      select c.commission_percent into v_percent from public.sales_agent_plan_commissions c
      where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan);
    end if;
    if coalesce(v_percent,0)>0 then
      insert into public.sales_agent_commissions(agent_id,payment_request_id,store_id,amount_usd,commission_percent,commission_amount_usd,status)
      values(v_agent_id,p_request_id,v_req.store_id,v_req.amount_usd,v_percent,round(v_req.amount_usd*v_percent/100,2),'available')
      on conflict(payment_request_id) do nothing;
    end if;
  end if;

  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_PAYMENT','payment_request',p_request_id::text,
    pg_catalog.format('Comprobante aprobado ($%s USD · %s meses · %s) y tienda /tienda/%s activada hasta %s%s',
      v_req.amount_usd,v_req.duration_months,v_req.plan,v_req.store_id,v_expires_at,
      case when v_req.duration_months >= 12 then '; check azul promocional gratis activado por 12 meses' else '' end));
end;
$function$;
