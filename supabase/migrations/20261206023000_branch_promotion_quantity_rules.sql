create or replace function public.submit_business_branch_payment_request(
  p_branch_id uuid,
  p_receipt_image_url text,
  p_reference_number text default '',
  p_payment_method_id text default '',
  p_duration_months integer default 1
)
returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_branch public.business_branches%rowtype;
  v_rule public.branch_plan_pricing%rowtype;
  v_method jsonb;
  v_monthly numeric(12,2);
  v_discount numeric(12,2):=0;
  v_amount numeric(12,2);
  v_count integer;
  v_promo public.branch_promotions%rowtype;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid for update;
  if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
  if v_branch.status not in ('pending_payment','active') then raise exception 'La sucursal no está disponible para pago.'; end if;
  if exists(select 1 from public.business_branch_payment_requests where branch_id=p_branch_id and status='pending') then
    raise exception 'Ya existe una solicitud de pago pendiente para esta sucursal.';
  end if;
  select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
  if not found then raise exception 'No existe una tarifa activa para este plan.'; end if;
  select methods.value into v_method
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(ps.payment_methods) as methods(value)
  where ps.id='plans' and methods.value->>'id'=p_payment_method_id
    and coalesce((methods.value->>'enabled')::boolean,false)=true
    and coalesce((methods.value->>'subscriptions')::boolean,false)=true
  limit 1;
  if v_method is null then raise exception 'El método de pago no está disponible para membresías.'; end if;

  v_monthly:=v_branch.monthly_price_usd;
  select count(*) into v_count from public.business_branches
    where primary_store_id=v_branch.primary_store_id and status in ('active','pending_payment');
  for v_promo in
    select * from public.branch_promotions
    where active and applies_to in ('branches','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_branch.plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_count>=minimum_branches
      and v_count>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
  end loop;
  v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
  if p_duration_months=12 then
    v_amount:=round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2);
  else
    v_amount:=round(v_monthly,2);
  end if;
  if v_amount<=0 then raise exception 'La promoción cubre el total; solicita activación al administrador.'; end if;
  insert into public.business_branch_payment_requests(
    branch_id,owner_uid,amount_usd,duration_months,payment_method_id,payment_method_name,
    receipt_image_url,reference_number
  ) values (
    p_branch_id,v_uid,v_amount,p_duration_months,p_payment_method_id,
    coalesce(v_method->>'name','Método de pago'),left(trim(p_receipt_image_url),1000),
    left(coalesce(trim(p_reference_number),''),120)
  ) returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.submit_membership_payment_with_promotions(
  p_store_id text,
  p_subscription_plan_id text,
  p_receipt_image_url text,
  p_reference_number text default '',
  p_payment_method_id text default '',
  p_duration_months integer default 1,
  p_documents jsonb default '[]'::jsonb
)
returns setof public.payment_requests
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_store public.stores%rowtype;
  v_plan jsonb;
  v_method jsonb;
  v_req public.payment_requests%rowtype;
  v_price numeric(12,2);
  v_amount numeric(12,2);
  v_discount numeric(12,2):=0;
  v_branches integer;
  v_promo public.branch_promotions%rowtype;
  v_plan_code text;
  v_duration integer:=p_duration_months;
  v_doc_count integer;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='28000'; end if;
  if v_duration not in (1,12) then raise exception 'Duración no válida.'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_store from public.stores where id=p_store_id and owner_uid=v_uid for update;
  if not found then raise exception 'La tienda no existe o no pertenece a tu cuenta.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_store_id));
  if exists(select 1 from public.payment_requests where store_id=p_store_id and request_type='subscription' and status='pending') then
    raise exception 'Ya tienes una solicitud de membresía pendiente de aprobación.';
  end if;
  select methods.value into v_method
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) as methods(value)
  where ps.id='plans' and methods.value->>'id'=p_payment_method_id
    and coalesce((methods.value->>'enabled')::boolean,false)
    and coalesce((methods.value->>'subscriptions')::boolean,false)
  limit 1;
  if v_method is null then raise exception 'El método de pago no está habilitado para membresías.'; end if;
  select plans.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) as plans(value)
  where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id
    and coalesce((plans.value->>'enabled')::boolean,false)
  limit 1;
  if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
  v_plan_code:=v_plan->>'plan';
  v_price:=coalesce((v_plan->>'priceUsd')::numeric,0);
  if v_price<=0 then raise exception 'El precio de esta membresía no es válido.'; end if;
  v_amount:=case when v_duration=12 then round(v_price*12*(1-coalesce((v_plan->>'annualDiscountPercent')::numeric,20)/100),2) else round(v_price,2) end;
  select greatest(count(*),1)::integer into v_branches
  from public.business_branches where primary_store_id=p_store_id and status in ('active','pending_payment');
  for v_promo in
    select * from public.branch_promotions
    where active and applies_to in ('membership','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
      and (not annual_only or v_duration=12)
      and v_branches>=minimum_branches
      and v_branches>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_amount*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_amount,v_promo.discount_value); end if;
  end loop;
  v_amount:=round(greatest(v_amount-least(v_discount,v_amount),0),2);
  if v_amount<=0 then raise exception 'La promoción cubre el total. Contacta al administrador para activar tu membresía.'; end if;
  if v_duration=12 then
    if jsonb_typeof(p_documents)<>'array' or jsonb_array_length(p_documents)<>2 then raise exception 'Adjunta la cédula y el RUC o registro comercial.'; end if;
    select count(*) into v_doc_count
    from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text)
    where d.document_type in ('identity','business_registration') and d.storage_path like v_uid::text || '/%'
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
    left(coalesce((select email from public.profiles where uid=v_uid),''),240),left(v_store.whatsapp_number,80),
    p_store_id,v_store.store_name,v_plan_code,v_amount,v_duration,'subscription',p_subscription_plan_id,
    p_payment_method_id,left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'checkoutUrl',''),500),
    left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'details',''),240),
    left(coalesce(p_reference_number,''),120),left(p_receipt_image_url,1000),'pending'
  ) returning * into v_req;
  return next v_req;
end;
$function$;

revoke all on function public.submit_business_branch_payment_request(uuid,text,text,text,integer) from public,anon;
grant execute on function public.submit_business_branch_payment_request(uuid,text,text,text,integer) to authenticated;
revoke all on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) from public,anon;
grant execute on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) to authenticated;
