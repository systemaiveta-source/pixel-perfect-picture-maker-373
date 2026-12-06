-- Keep membership quotations and payment submission on identical promotion rules.
-- A membership checkout represents one membership; branch-count thresholds apply
-- to the store's branch group, while minimum_memberships applies to this checkout.
create or replace function private.calculate_membership_payment_amount(
  p_store_id text,
  p_subscription_plan_id text,
  p_duration_months integer
)
returns numeric
language plpgsql
security definer
set search_path=''
as $function$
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
      and v_branches>=minimum_branches and 1>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_amount*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_amount,v_promo.discount_value); end if;
  end loop;
  return round(greatest(v_amount-least(v_discount,v_amount),0),2);
end;
$function$;

-- Annual subscriptions already receive the blue verification badge after approval.
-- Do not require verification documents for that promotional entitlement; optional
-- paid verification requests continue to use their own document-review workflow.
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
  v_amount numeric(12,2);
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
$function$;

revoke all on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) from public,anon;
grant execute on function public.submit_membership_payment_with_promotions(text,text,text,text,text,integer,jsonb) to authenticated;
