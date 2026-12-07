-- Restore annual membership document validation and consistent promotion thresholds.

CREATE OR REPLACE FUNCTION private.calculate_membership_payment_amount(p_store_id text, p_subscription_plan_id text, p_duration_months integer)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_store public.stores%rowtype;
  v_plan jsonb;
  v_price numeric(12,2);
  v_amount numeric(12,2);
  v_discount numeric(12,2):=0;
  v_branches integer;
  v_promo public.branch_promotions%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  select * into v_store from public.stores where id=p_store_id;
  if not found or (v_store.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
    raise exception 'No tienes permiso para cotizar esta membresía.' using errcode='42501';
  end if;
  select plans.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) as plans(value)
  where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id
    and coalesce((plans.value->>'enabled')::boolean,false)
  limit 1;
  if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
  v_price:=coalesce((v_plan->>'priceUsd')::numeric,0);
  if v_price<=0 then raise exception 'El precio del plan no es válido.'; end if;
  if p_duration_months=1 then v_amount:=round(v_price,2);
  elsif p_duration_months=12 then v_amount:=round(v_price*12*(1-coalesce((v_plan->>'annualDiscountPercent')::numeric,20)/100),2);
  else raise exception 'La duración debe ser mensual o anual.'; end if;
  select greatest(count(*),1)::integer into v_branches from public.business_branches
    where primary_store_id=p_store_id and status in ('active','pending_payment');
  for v_promo in
    select * from public.branch_promotions
    where active and applies_to in ('membership','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_branches>=minimum_branches and v_branches>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_amount*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_amount,v_promo.discount_value); end if;
  end loop;
  return round(greatest(v_amount-least(v_discount,v_amount),0),2);
end;
$function$


grant execute on function private.calculate_membership_payment_amount(text,text,integer) to authenticated;

revoke execute on function private.calculate_membership_payment_amount(text,text,integer) from anon;

CREATE OR REPLACE FUNCTION public.submit_membership_payment_with_promotions(p_store_id text, p_subscription_plan_id text, p_receipt_image_url text, p_reference_number text DEFAULT ''::text, p_payment_method_id text DEFAULT ''::text, p_duration_months integer DEFAULT 1, p_documents jsonb DEFAULT '[]'::jsonb)
 RETURNS SETOF payment_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_store public.stores%rowtype;
  v_plan jsonb;
  v_method jsonb;
  v_req public.payment_requests%rowtype;
  v_amount numeric(12,2);
  v_doc_count integer;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='28000'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_store from public.stores where id=p_store_id and owner_uid=v_uid for update;
  if not found then raise exception 'La tienda no existe o no pertenece a tu cuenta.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_store_id));
  if exists(select 1 from public.payment_requests where store_id=p_store_id and request_type='subscription' and status='pending') then
    raise exception 'Ya tienes una solicitud de membresía pendiente de aprobación.';
  end if;
  select methods.value into v_method from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) as methods(value)
  where ps.id='plans' and methods.value->>'id'=p_payment_method_id
    and coalesce((methods.value->>'enabled')::boolean,false)
    and coalesce((methods.value->>'subscriptions')::boolean,false) limit 1;
  if v_method is null then raise exception 'El método de pago no está habilitado para membresías.'; end if;
  select plans.value into v_plan from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) as plans(value)
  where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id
    and coalesce((plans.value->>'enabled')::boolean,false) limit 1;
  if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
  v_amount:=private.calculate_membership_payment_amount(p_store_id,p_subscription_plan_id,p_duration_months);
  if v_amount<=0 then raise exception 'La promoción cubre el total. Contacta al administrador para activar tu membresía.'; end if;
  if p_duration_months=12 then
    if jsonb_typeof(p_documents)<>'array' or jsonb_array_length(p_documents)<>2 then raise exception 'Adjunta la cédula y el RUC o registro comercial.'; end if;
    select count(*) into v_doc_count from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text)
    where d.document_type in ('identity','business_registration') and d.storage_path like v_uid::text||'/%'
      and exists(select 1 from storage.objects o where o.bucket_id='store-verification-documents' and o.name=d.storage_path);
    if v_doc_count<>2
      or (select count(*) from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text) where d.document_type='identity')<>1
      or (select count(*) from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text) where d.document_type='business_registration')<>1 then
      raise exception 'Los documentos no se encontraron o no corresponden a la cuenta.';
    end if;
    insert into public.store_verification_documents(store_id,owner_uid,document_type,storage_path,status)
    select p_store_id,v_uid,d.document_type,d.storage_path,'pending' from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text);
  end if;
  insert into public.payment_requests(
    uid,owner_name,owner_email,whatsapp_number,store_id,store_name,plan,amount_usd,duration_months,
    request_type,subscription_plan_id,payment_method_id,payment_method_name,payment_checkout_url,
    bank_name,bank_account,reference_number,receipt_image_url,status
  ) values (
    v_uid,left(coalesce((select owner_name from public.profiles where uid=v_uid),''),160),
    left(coalesce((select email from public.profiles where uid=v_uid),''),240),
    left(v_store.whatsapp_number,80),p_store_id,v_store.store_name,v_plan->>'plan',v_amount,p_duration_months,
    'subscription',p_subscription_plan_id,p_payment_method_id,left(coalesce(v_method->>'name',''),120),
    left(coalesce(v_method->>'checkoutUrl',''),500),left(coalesce(v_method->>'name',''),120),
    left(coalesce(v_method->>'details',''),240),left(coalesce(p_reference_number,''),120),
    left(p_receipt_image_url,1000),'pending'
  ) returning * into v_req;
  return next v_req;
end;
$function$


revoke all on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) from public,anon;

grant execute on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) to authenticated;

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
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  select * into v_req from public.payment_requests where id=p_request_id for update;
  if not found then raise exception 'Solicitud no encontrada' using errcode='P0002'; end if;
  if v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada' using errcode='P0001'; end if;
  if v_req.request_type='verification' then
    if not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
       or not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
      raise exception 'Primero debes aprobar el documento de identidad y el registro comercial de la tienda.';
    end if;
    select greatest(coalesce(s.verification_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry
      from public.stores s where s.id=v_req.store_id for update;
    if not found then raise exception 'Tienda no encontrada' using errcode='P0002'; end if;
    v_expires_at:=v_base_expiry+pg_catalog.make_interval(months=>v_req.duration_months);
    update public.stores set is_verified=true,verification_expires_at=v_expires_at,updated_at=pg_catalog.now() where id=v_req.store_id;
    update public.payment_requests set status='approved',admin_note='Depósito verificado y documentos comerciales aprobados; insignia azul activada',updated_at=pg_catalog.now() where id=p_request_id;
    insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
    values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_VERIFICATION','payment_request',p_request_id::text,
      pg_catalog.format('Verificación aprobada ($%s USD · %s meses) para /tienda/%s hasta %s',v_req.amount_usd,v_req.duration_months,v_req.store_id,v_expires_at));
    return;
  end if;
  if v_req.duration_months>=12 then
    if not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
       or not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
      raise exception 'Primero debes aprobar la cédula y el RUC o registro comercial para activar el check azul gratuito del plan anual.';
    end if;
  end if;
  select greatest(coalesce(p.subscription_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry from public.profiles p where p.uid=v_req.uid;
  v_expires_at:=coalesce(v_base_expiry,pg_catalog.now())+pg_catalog.make_interval(months=>v_req.duration_months);
  update public.payment_requests set status='approved',
    admin_note=case when v_req.duration_months>=12 then 'Depósito verificado; suscripción anual activada y check azul gratuito aprobado por 12 meses'
      else 'Depósito verificado y suscripción activada' end,
    updated_at=pg_catalog.now() where id=p_request_id;
  update public.stores set status='active',published=true,plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now()
    where id=v_req.store_id;
  if v_req.duration_months>=12 then
    update public.stores set is_verified=true,
      verification_expires_at=greatest(coalesce(verification_expires_at,pg_catalog.now()),pg_catalog.now())+interval '12 months',
      updated_at=pg_catalog.now() where id=v_req.store_id;
  end if;
  update public.store_settings set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.profiles set plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now() where uid=v_req.uid;
  update public.categories set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.products set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  select r.agent_id into v_agent_id from public.sales_agent_referrals r where r.store_id=v_req.store_id;
  if v_agent_id is not null then
    select c.commission_percent into v_percent from public.sales_agent_default_commissions c where lower(c.plan)=lower(v_req.plan);
    if not found then
      select c.commission_percent into v_percent from public.sales_agent_plan_commissions c where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan);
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
      case when v_req.duration_months>=12 then '; check azul promocional gratis activado por 12 meses' else '' end));
end;
$function$

