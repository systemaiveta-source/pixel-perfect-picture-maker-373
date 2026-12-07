alter table public.business_branch_groups
 add column if not exists promotional_branch_discount_type text,
 add column if not exists promotional_branch_discount_value numeric(12,2),
 add column if not exists promotional_branch_annual_only boolean not null default false,
 add column if not exists promotional_benefits_expires_at timestamptz;

CREATE OR REPLACE FUNCTION private.calculate_membership_payment_quote(p_store_id text, p_subscription_plan_id text, p_duration_months integer, p_apply_promotion boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_store public.stores%rowtype; v_plan jsonb; v_rule public.branch_plan_pricing%rowtype;
 v_membership_base numeric(12,2); v_branch_base numeric(12,2):=0;
 v_membership_discount numeric(12,2):=0; v_branch_discount numeric(12,2):=0;
 v_branch_count integer:=1; v_membership_count integer:=1; v_additional integer:=0;
 v_membership_promo public.branch_promotions%rowtype; v_branch_promo public.branch_promotions%rowtype;
 v_annual_percent numeric(5,2); v_total numeric(12,2);
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'La duración debe ser mensual o anual.'; end if;
 select * into v_store from public.stores where id=p_store_id;
 if not found or (v_store.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
  raise exception 'No tienes permiso para cotizar esta membresía.' using errcode='42501';
 end if;
 select plans.value into v_plan from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) plans(value)
 where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id and coalesce((plans.value->>'enabled')::boolean,false) limit 1;
 if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
 if coalesce((v_plan->>'priceUsd')::numeric,0)<=0 then raise exception 'El precio del plan no es válido.'; end if;
 v_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,0);
 v_membership_base:=case when p_duration_months=12
  then round((v_plan->>'priceUsd')::numeric*12*(1-v_annual_percent/100),2)
  else round((v_plan->>'priceUsd')::numeric,2) end;
 select count(*) into v_branch_count from public.business_branches
  where primary_store_id=coalesce(v_store.primary_store_id,v_store.id) and status in ('active','pending_payment');
 v_branch_count:=greatest(v_branch_count,1);
 v_additional:=greatest(v_branch_count-1,0);
 select count(*) into v_membership_count from public.stores
  where owner_uid=v_store.owner_uid and membership_status='active'
   and (business_group_id=v_store.business_group_id or id=v_store.id);
 v_membership_count:=greatest(v_membership_count,1);
 select * into v_rule from public.branch_plan_pricing where plan_id=p_subscription_plan_id and enabled;
 if v_additional>0 and not found then raise exception 'No existe una tarifa activa para las sucursales adicionales de este plan.'; end if;
 if found then
  if p_duration_months=12 then
   v_branch_base:=round(v_additional*v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2);
  else v_branch_base:=round(v_additional*v_rule.additional_branch_price_usd,2); end if;
 end if;
 if coalesce(p_apply_promotion,false) then
  select * into v_membership_promo from public.branch_promotions
   where active and applies_to in ('membership','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
    and (not annual_only or p_duration_months=12)
    and v_branch_count+coalesce(bonus_branches,0)>=minimum_branches and v_membership_count>=minimum_memberships
   order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
  if found then
   if v_membership_promo.discount_type='percent' then v_membership_discount:=v_membership_base*v_membership_promo.discount_value/100;
   else v_membership_discount:=least(v_membership_base,v_membership_promo.discount_value); end if;
  end if;
  select * into v_branch_promo from public.branch_promotions
   where active and applies_to in ('branches','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
    and (not annual_only or p_duration_months=12)
    and v_branch_count+coalesce(bonus_branches,0)>=minimum_branches and v_membership_count>=minimum_memberships
   order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
  if found and v_branch_base>0 then
   if v_branch_promo.discount_type='percent' then v_branch_discount:=v_branch_base*v_branch_promo.discount_value/100;
   else v_branch_discount:=least(v_branch_base,v_branch_promo.discount_value); end if;
  end if;
 end if;
 v_membership_discount:=least(v_membership_discount,v_membership_base);
 v_branch_discount:=least(v_branch_discount,v_branch_base);
 v_total:=greatest(v_membership_base-v_membership_discount+v_branch_base-v_branch_discount,0);
 return jsonb_build_object(
  'plan_id',p_subscription_plan_id,'duration_months',p_duration_months,'promotion_applied',coalesce(p_apply_promotion,false),
  'membership_base_usd',round(v_membership_base,2),'branch_base_usd',round(v_branch_base,2),
  'base_amount_usd',round(v_membership_base+v_branch_base,2),
  'membership_promotion_discount_usd',round(v_membership_discount,2),'branch_promotion_discount_usd',round(v_branch_discount,2),
  'promotion_discount_usd',round(v_membership_discount+v_branch_discount,2),
  'membership_promotion_name',case when v_membership_promo.id is not null then v_membership_promo.name else null end,
  'membership_promotion_id',case when v_membership_promo.id is not null then v_membership_promo.id else null end,
  'branch_promotion_name',case when v_branch_promo.id is not null then v_branch_promo.name else null end,
  'branch_promotion_id',case when v_branch_promo.id is not null then v_branch_promo.id else null end,
  'bonus_branches',coalesce(v_membership_promo.bonus_branches,v_branch_promo.bonus_branches,0),
  'promotion_snapshot',case when v_membership_promo.id is not null or v_branch_promo.id is not null then jsonb_build_object(
    'id',coalesce(v_membership_promo.id,v_branch_promo.id),'name',coalesce(v_membership_promo.name,v_branch_promo.name),
    'description',coalesce(v_membership_promo.description,v_branch_promo.description),
    'banner_image_url',coalesce(v_membership_promo.banner_image_url,v_branch_promo.banner_image_url),
    'bonus_branches',coalesce(v_membership_promo.bonus_branches,v_branch_promo.bonus_branches,0),
    'discount_type',v_membership_promo.discount_type,'discount_value',v_membership_promo.discount_value,
    'branch_promotion_id',v_branch_promo.id,'branch_discount_type',v_branch_promo.discount_type,
    'branch_discount_value',v_branch_promo.discount_value,'branch_annual_only',v_branch_promo.annual_only,
    'ends_at',coalesce(v_membership_promo.ends_at,v_branch_promo.ends_at)
  ) else '{}'::jsonb end,
  'branch_count',v_branch_count,'additional_branches',v_additional,'membership_count',v_membership_count,
  'annual_discount_percent',case when p_duration_months=12 then v_annual_percent else 0 end,
  'branch_annual_discount_percent',case when p_duration_months=12 then coalesce(v_rule.annual_discount_percent,v_annual_percent) else 0 end,
  'total_usd',round(v_total,2)
 );
end; $function$
;
CREATE OR REPLACE FUNCTION public.submit_membership_payment_with_promotion_choice(p_store_id text, p_subscription_plan_id text, p_receipt_image_url text, p_reference_number text DEFAULT ''::text, p_payment_method_id text DEFAULT ''::text, p_duration_months integer DEFAULT 1, p_documents jsonb DEFAULT '[]'::jsonb, p_apply_promotion boolean DEFAULT false)
 RETURNS SETOF payment_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_store public.stores%rowtype; v_plan jsonb; v_method jsonb;
 v_req public.payment_requests%rowtype; v_quote jsonb; v_amount numeric(12,2); v_doc_count integer;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='28000'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
 select * into v_store from public.stores where id=p_store_id and owner_uid=v_uid for update;
 if not found then raise exception 'La tienda no existe o no pertenece a tu cuenta.' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_store_id));
 if exists(select 1 from public.payment_requests where store_id=p_store_id and request_type='subscription' and status='pending') then
  raise exception 'Ya tienes una solicitud de membresía pendiente de aprobación.'; end if;
 select m.value into v_method from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) m(value)
 where ps.id='plans' and m.value->>'id'=p_payment_method_id and coalesce((m.value->>'enabled')::boolean,false)
  and coalesce((m.value->>'subscriptions')::boolean,false) limit 1;
 if v_method is null then raise exception 'El método de pago no está habilitado para membresías.'; end if;
 select p.value into v_plan from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) p(value)
 where ps.id='plans' and p.value->>'id'=p_subscription_plan_id and coalesce((p.value->>'enabled')::boolean,false) limit 1;
 if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
 v_quote:=private.calculate_membership_payment_quote(p_store_id,p_subscription_plan_id,p_duration_months,p_apply_promotion);
 v_amount:=coalesce((v_quote->>'total_usd')::numeric,0);
 if v_amount<=0 then raise exception 'El total no es válido. Contacta al administrador.'; end if;
 if p_duration_months=12 then
  if jsonb_typeof(p_documents)<>'array' or jsonb_array_length(p_documents)<>2 then raise exception 'Adjunta la cédula y el RUC o registro comercial.'; end if;
  select count(*) into v_doc_count from jsonb_to_recordset(p_documents) d(document_type text,storage_path text)
  where d.document_type in ('identity','business_registration') and d.storage_path like v_uid::text||'/%'
   and exists(select 1 from storage.objects o where o.bucket_id='store-verification-documents' and o.name=d.storage_path);
  if v_doc_count<>2
   or (select count(*) from jsonb_to_recordset(p_documents) d(document_type text,storage_path text) where d.document_type='identity')<>1
   or (select count(*) from jsonb_to_recordset(p_documents) d(document_type text,storage_path text) where d.document_type='business_registration')<>1
  then raise exception 'Los documentos no se encontraron o no corresponden a la cuenta.'; end if;
  insert into public.store_verification_documents(store_id,owner_uid,document_type,storage_path,status)
  select p_store_id,v_uid,d.document_type,d.storage_path,'pending' from jsonb_to_recordset(p_documents) d(document_type text,storage_path text);
 end if;
 insert into public.payment_requests(
  uid,owner_name,owner_email,whatsapp_number,store_id,store_name,plan,amount_usd,duration_months,
  request_type,subscription_plan_id,payment_method_id,payment_method_name,payment_checkout_url,
  bank_name,bank_account,reference_number,receipt_image_url,status,
  promotion_applied,promotion_id,promotion_snapshot,bonus_branches
 ) values (
  v_uid,left(coalesce((select owner_name from public.profiles where uid=v_uid),''),160),
  left(coalesce((select email from public.profiles where uid=v_uid),''),240),left(v_store.whatsapp_number,80),
  p_store_id,v_store.store_name,v_plan->>'plan',v_amount,p_duration_months,'subscription',p_subscription_plan_id,
  p_payment_method_id,left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'checkoutUrl',''),500),
  left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'details',''),240),
  left(coalesce(p_reference_number,''),120),left(p_receipt_image_url,1000),'pending',
  coalesce(p_apply_promotion,false),coalesce(nullif(v_quote->>'membership_promotion_id','')::uuid,nullif(v_quote->>'branch_promotion_id','')::uuid),
  coalesce(v_quote->'promotion_snapshot','{}'::jsonb),coalesce((v_quote->>'bonus_branches')::integer,0)
 ) returning * into v_req;
 return next v_req;
end; $function$
;
CREATE OR REPLACE FUNCTION public.admin_approve_payment_request(p_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_req public.payment_requests%rowtype; v_base_expiry timestamptz; v_expires_at timestamptz;
 v_agent_id uuid; v_percent numeric(5,2); v_store public.stores%rowtype;
 v_group_id uuid; v_plan_id text;
begin
 if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
 select * into v_req from public.payment_requests where id=p_request_id for update;
 if not found then raise exception 'Solicitud no encontrada' using errcode='P0002'; end if;
 if v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada' using errcode='P0001'; end if;
 if v_req.request_type='verification' then
  if not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
   or not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
   raise exception 'Primero debes aprobar el documento de identidad y el registro comercial de la tienda.'; end if;
  select greatest(coalesce(s.verification_expires_at,now()),now()) into v_base_expiry from public.stores s where s.id=v_req.store_id for update;
  if not found then raise exception 'Tienda no encontrada' using errcode='P0002'; end if;
  v_expires_at:=v_base_expiry+make_interval(months=>v_req.duration_months);
  update public.stores set is_verified=true,verification_expires_at=v_expires_at,updated_at=now() where id=v_req.store_id;
  update public.payment_requests set status='approved',admin_note='Depósito verificado y documentos comerciales aprobados; insignia azul activada',updated_at=now() where id=p_request_id;
  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_VERIFICATION','payment_request',p_request_id::text,
   format('Verificación aprobada ($%s USD · %s meses) para /tienda/%s hasta %s',v_req.amount_usd,v_req.duration_months,v_req.store_id,v_expires_at));
  return;
 end if;
 if v_req.duration_months>=12 then
  if not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
   or not exists(select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
   raise exception 'Primero debes aprobar la cédula y el RUC o registro comercial para activar el check azul gratuito del plan anual.'; end if;
 end if;
 select greatest(coalesce(p.subscription_expires_at,now()),now()) into v_base_expiry from public.profiles p where p.uid=v_req.uid;
 v_expires_at:=coalesce(v_base_expiry,now())+make_interval(months=>v_req.duration_months);
 update public.payment_requests set status='approved',
  admin_note=case when v_req.duration_months>=12 then 'Depósito verificado; suscripción anual activada y check azul gratuito aprobado por 12 meses'
   else 'Depósito verificado y suscripción activada' end,updated_at=now() where id=p_request_id;
 update public.stores set status='active',published=true,plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=now() where id=v_req.store_id;
 if v_req.duration_months>=12 then
  update public.stores set is_verified=true,verification_expires_at=greatest(coalesce(verification_expires_at,now()),now())+interval '12 months',updated_at=now() where id=v_req.store_id;
 end if;
 update public.store_settings set is_public=true,updated_at=now() where store_id=v_req.store_id;
 update public.profiles set plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=now() where uid=v_req.uid;
 update public.categories set is_public=true,updated_at=now() where store_id=v_req.store_id;
 update public.products set is_public=true,updated_at=now() where store_id=v_req.store_id;
 if v_req.promotion_applied and (v_req.bonus_branches>0 or nullif(v_req.promotion_snapshot->>'branch_discount_type','') is not null) then
  select * into v_store from public.stores where id=v_req.store_id for update;
  v_plan_id:=coalesce(v_store.membership_plan_id,v_req.subscription_plan_id);
  select id into v_group_id from public.business_branch_groups where primary_store_id=v_req.store_id for update;
  if v_group_id is null then
   insert into public.business_branch_groups(owner_uid,primary_store_id,promotional_included_branches,promotional_branch_discount_type,promotional_branch_discount_value,promotional_branch_annual_only,promotional_benefits_expires_at)
   values(v_req.uid,v_req.store_id,v_req.bonus_branches,nullif(v_req.promotion_snapshot->>'branch_discount_type',''),nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,false),v_expires_at) returning id into v_group_id;
   update public.stores set business_group_id=v_group_id,membership_plan_id=v_plan_id where id=v_req.store_id;
  else
   update public.business_branch_groups set promotional_included_branches=promotional_included_branches+v_req.bonus_branches,
    promotional_branch_discount_type=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_type',''),promotional_branch_discount_type),
    promotional_branch_discount_value=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,promotional_branch_discount_value),
    promotional_branch_annual_only=coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,promotional_branch_annual_only),
    promotional_benefits_expires_at=case when nullif(v_req.promotion_snapshot->>'branch_discount_type','') is not null or v_req.bonus_branches>0 then v_expires_at else promotional_benefits_expires_at end,
    updated_at=now() where id=v_group_id;
  end if;
  insert into public.business_branches(group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,
   store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary)
  values(v_group_id,v_req.uid,v_req.store_id,v_req.store_id,v_store.store_name,v_store.whatsapp_number,
   coalesce(v_store.store_address,''),coalesce(v_store.city,''),coalesce(v_store.region,''),coalesce(v_store.store_country_code,v_store.country_code,'+505'),
   v_plan_id,0,'active',true) on conflict do nothing;
 end if;
 select r.agent_id into v_agent_id from public.sales_agent_referrals r where r.store_id=v_req.store_id;
 if v_agent_id is not null then
  select c.commission_percent into v_percent from public.sales_agent_default_commissions c where lower(c.plan)=lower(v_req.plan);
  if not found then select c.commission_percent into v_percent from public.sales_agent_plan_commissions c where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan); end if;
  if coalesce(v_percent,0)>0 then
   insert into public.sales_agent_commissions(agent_id,payment_request_id,store_id,amount_usd,commission_percent,commission_amount_usd,status)
   values(v_agent_id,p_request_id,v_req.store_id,v_req.amount_usd,v_percent,round(v_req.amount_usd*v_percent/100,2),'available')
   on conflict(payment_request_id) do nothing;
  end if;
 end if;
 insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
 values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_PAYMENT','payment_request',p_request_id::text,
  format('Comprobante aprobado ($%s USD · %s meses · %s) y tienda /tienda/%s activada hasta %s%s',
   v_req.amount_usd,v_req.duration_months,v_req.plan,v_req.store_id,v_expires_at,
   case when v_req.duration_months>=12 then '; check azul promocional gratis activado por 12 meses' else '' end));
end; $function$
;
CREATE OR REPLACE FUNCTION public.consume_paid_branch_addon_before_activation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rule public.branch_plan_pricing%rowtype; v_count integer; v_req public.business_branch_payment_requests%rowtype;
 v_expiry timestamptz; v_bonus integer:=0;
begin
 if new.is_primary then return new; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
 if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
 select coalesce(g.promotional_included_branches,0) into v_bonus from public.business_branch_groups g where g.id=new.group_id;
 select count(*) into v_count from public.business_branches
  where primary_store_id=new.primary_store_id and status in ('active','pending_payment','suspended');
 if v_count<=v_rule.included_branches+coalesce(v_bonus,0) then
  select subscription_expires_at into v_expiry from public.stores where id=new.primary_store_id for update;
  update public.business_branches set monthly_price_usd=0,status='active',updated_at=now() where id=new.id;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now() where id=new.branch_store_id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
 end if;
 select * into v_req from public.business_branch_payment_requests
  where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid and branch_id is null
   and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
 if not found then raise exception 'Debes comprar y tener verificada la membresía de esta sucursal antes de crearla.'; end if;
 update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id;
 select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=new.branch_store_id for update;
 update public.business_branches set monthly_price_usd=round(v_req.amount_usd/greatest(v_req.duration_months,1),2),status='active',updated_at=now() where id=new.id;
 update public.stores set status='active',published=true,subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now() where id=new.branch_store_id;
 update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 return new;
end; $function$
;
CREATE OR REPLACE FUNCTION public.get_business_branch_addon_quote(p_primary_store_id text, p_duration_months integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_main public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype;
 v_plan_id text; v_branch_count integer; v_memberships integer;
 v_base numeric(12,2); v_promo_discount numeric(12,2):=0; v_total numeric(12,2);
 v_promo public.branch_promotions%rowtype; v_group public.business_branch_groups%rowtype;
 v_bonus integer:=0; v_stored_discount_type text; v_stored_discount_value numeric(12,2); v_stored_annual_only boolean:=false; v_stored_expires_at timestamptz;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 select * into v_main from public.stores where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false;
 if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
  raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_main.membership_plan_id,case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold' when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay una tarifa activa para este plan.'; end if;
 select * into v_group from public.business_branch_groups where primary_store_id=p_primary_store_id;
 if found then v_bonus:=coalesce(v_group.promotional_included_branches,0); v_stored_discount_type:=v_group.promotional_branch_discount_type; v_stored_discount_value:=v_group.promotional_branch_discount_value; v_stored_annual_only:=coalesce(v_group.promotional_branch_annual_only,false); v_stored_expires_at:=v_group.promotional_benefits_expires_at; end if;
 select count(*) into v_branch_count from public.business_branches where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
 v_branch_count:=greatest(v_branch_count,1);
 if v_branch_count>=v_rule.included_branches+v_bonus then raise exception 'Tu plan permite un máximo de % sucursales.',v_rule.included_branches+v_bonus; end if;
 select count(*) into v_memberships from public.stores where owner_uid=v_main.owner_uid and membership_status='active' and coalesce(membership_plan_id,v_plan_id)=v_plan_id and (business_group_id=v_main.business_group_id or id=p_primary_store_id);
 v_base:=case when p_duration_months=12 then round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2) else round(v_rule.additional_branch_price_usd,2) end;
 if v_stored_discount_type is not null and v_stored_expires_at>now() and (not v_stored_annual_only or p_duration_months=12) then
  if v_stored_discount_type='percent' then v_promo_discount:=v_base*v_stored_discount_value/100;
  else v_promo_discount:=least(v_base,v_stored_discount_value); end if;
 else
  select * into v_promo from public.branch_promotions
   where active and applies_to in ('branches','both') and (starts_at is null or starts_at<=now())
    and (ends_at is null or ends_at>now()) and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
    and (not annual_only or p_duration_months=12) and v_branch_count+1+v_bonus>=minimum_branches
    and greatest(v_memberships,1)>=minimum_memberships
   order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
  if found then
   if v_promo.discount_type='percent' then v_promo_discount:=v_base*v_promo.discount_value/100;
   else v_promo_discount:=least(v_base,v_promo.discount_value); end if;
  end if;
 end if;
 v_total:=greatest(v_base-least(v_promo_discount,v_base),0);
 return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
  'max_branches',v_rule.included_branches+v_bonus,'branch_count',v_branch_count+1,
  'additional_branch_price_usd',v_rule.additional_branch_price_usd,
  'monthly_base_usd',v_rule.additional_branch_price_usd,'annual_base_usd',round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2),
  'promotion_name',case when v_promo.id is not null then v_promo.name when v_stored_discount_type is not null and v_stored_expires_at>now() then 'Promoción de membresía' else null end,
  'promotion_discount_usd',round(v_promo_discount,2),'monthly_promotion_discount_usd',case when p_duration_months=1 then round(v_promo_discount,2) else 0 end,
  'annual_promotion_discount_usd',case when p_duration_months=12 then round(v_promo_discount,2) else 0 end,
  'monthly_after_promotion_usd',case when p_duration_months=1 then v_total else v_rule.additional_branch_price_usd end,
  'duration_months',p_duration_months,'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
  'membership_count',v_memberships,'total_usd',round(v_total,2),'requires_payment',true);
end; $function$
;
