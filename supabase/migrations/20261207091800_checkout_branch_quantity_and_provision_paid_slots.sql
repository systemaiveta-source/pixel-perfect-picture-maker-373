alter table public.payment_requests add column if not exists purchased_branch_slots integer not null default 0 check (purchased_branch_slots between 0 and 100);
alter table public.business_branch_groups add column if not exists purchased_branch_slots_total integer not null default 0, add column if not exists purchased_branch_slots_remaining integer not null default 0, add column if not exists purchased_branch_slots_expires_at timestamptz, add column if not exists purchased_branch_monthly_price_usd numeric(12,2) not null default 0, add column if not exists promotional_branch_slots_remaining integer not null default 0, add column if not exists branch_slot_entitlements_managed boolean not null default false;
CREATE OR REPLACE FUNCTION private.calculate_membership_payment_quote(p_store_id text, p_subscription_plan_id text, p_duration_months integer, p_apply_promotion boolean, p_branch_quantity integer)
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
 v_requested_branch_count integer; v_branch_unit numeric(12,2):=0;
 v_annual_percent numeric(5,2); v_total numeric(12,2);
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'La duración debe ser mensual o anual.'; end if;
 if coalesce(p_branch_quantity,0)<0 or p_branch_quantity>100 then raise exception 'La cantidad de sucursales no es válida.'; end if;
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
 v_requested_branch_count:=v_branch_count+coalesce(p_branch_quantity,0);
 v_additional:=coalesce(p_branch_quantity,0);
 select count(*) into v_membership_count from public.stores
  where owner_uid=v_store.owner_uid and membership_status='active'
   and (business_group_id=v_store.business_group_id or id=v_store.id);
 v_membership_count:=greatest(v_membership_count,1);
 select * into v_rule from public.branch_plan_pricing where plan_id=p_subscription_plan_id and enabled;
 if v_additional>0 and not found then raise exception 'No existe una tarifa activa para las sucursales adicionales de este plan.'; end if;
 if found then
  v_branch_unit:=case when p_duration_months=12 then round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2) else round(v_rule.additional_branch_price_usd,2) end;
  v_branch_base:=round(v_additional*v_branch_unit,2);
  if v_requested_branch_count>v_rule.included_branches then raise exception 'Tu plan permite un máximo de % sucursales en total.',v_rule.included_branches; end if;
 end if;
 if coalesce(p_apply_promotion,false) then
  select * into v_membership_promo from public.branch_promotions
   where active and applies_to in ('membership','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
    and (not annual_only or p_duration_months=12)
    and v_requested_branch_count+coalesce(bonus_branches,0)>=minimum_branches and v_membership_count>=minimum_memberships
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
    and v_requested_branch_count+coalesce(bonus_branches,0)>=minimum_branches and v_membership_count>=minimum_memberships
   order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
  if found and v_branch_base>0 then
   if v_branch_promo.discount_type='percent' then v_branch_discount:=v_branch_base*v_branch_promo.discount_value/100;
   else v_branch_discount:=least(v_branch_base,v_branch_promo.discount_value*greatest(p_branch_quantity,1)); end if;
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
  'bonus_branches',greatest(coalesce(v_membership_promo.bonus_branches,0),coalesce(v_branch_promo.bonus_branches,0)),
    'branch_quantity',coalesce(p_branch_quantity,0),'branch_base_usd',round(v_branch_base,2),
    'branch_discount_usd',round(v_branch_discount,2),
    'branch_unit_monthly_price_usd',case when p_branch_quantity>0 then round((v_branch_base-v_branch_discount)/p_branch_quantity/p_duration_months,2) else 0 end,
  'promotion_snapshot',case when v_membership_promo.id is not null or v_branch_promo.id is not null or coalesce(p_branch_quantity,0)>0 then jsonb_build_object(
    'id',coalesce(v_membership_promo.id,v_branch_promo.id),'name',coalesce(v_membership_promo.name,v_branch_promo.name),
    'description',coalesce(v_membership_promo.description,v_branch_promo.description),
    'banner_image_url',coalesce(v_membership_promo.banner_image_url,v_branch_promo.banner_image_url),
    'bonus_branches',coalesce(v_membership_promo.bonus_branches,v_branch_promo.bonus_branches,0),
    'discount_type',v_membership_promo.discount_type,'discount_value',v_membership_promo.discount_value,
    'branch_promotion_id',v_branch_promo.id,'branch_discount_type',v_branch_promo.discount_type,
    'branch_discount_value',v_branch_promo.discount_value,'branch_annual_only',v_branch_promo.annual_only,
    'branch_quantity',coalesce(p_branch_quantity,0),'branch_base_usd',round(v_branch_base,2),
    'branch_discount_usd',round(v_branch_discount,2),
    'branch_unit_monthly_price_usd',case when p_branch_quantity>0 then round((v_branch_base-v_branch_discount)/p_branch_quantity/p_duration_months,2) else 0 end,
    'ends_at',coalesce(v_membership_promo.ends_at,v_branch_promo.ends_at)
  ) else '{}'::jsonb end,
  'branch_count',v_requested_branch_count,'additional_branches',v_additional,'purchased_branch_slots',coalesce(p_branch_quantity,0),'branch_unit_monthly_price_usd',case when p_branch_quantity>0 then round((v_branch_base-v_branch_discount)/p_branch_quantity/p_duration_months,2) else 0 end,'membership_count',v_membership_count,
  'annual_discount_percent',case when p_duration_months=12 then v_annual_percent else 0 end,
  'branch_annual_discount_percent',case when p_duration_months=12 then coalesce(v_rule.annual_discount_percent,v_annual_percent) else 0 end,
  'total_usd',round(v_total,2)
 );
end; $function$
; CREATE OR REPLACE FUNCTION private.calculate_membership_payment_quote(p_store_id text,p_subscription_plan_id text,p_duration_months integer,p_apply_promotion boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select private.calculate_membership_payment_quote(p_store_id,p_subscription_plan_id,p_duration_months,p_apply_promotion,0); $function$; CREATE OR REPLACE FUNCTION public.get_membership_payment_quote(p_store_id text,p_subscription_plan_id text,p_duration_months integer,p_apply_promotion boolean,p_branch_quantity integer) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select private.calculate_membership_payment_quote(p_store_id,p_subscription_plan_id,p_duration_months,p_apply_promotion,p_branch_quantity); $function$; CREATE OR REPLACE FUNCTION public.get_membership_payment_quote(p_store_id text,p_subscription_plan_id text,p_duration_months integer,p_apply_promotion boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $function$ select private.calculate_membership_payment_quote(p_store_id,p_subscription_plan_id,p_duration_months,p_apply_promotion,0); $function$; CREATE OR REPLACE FUNCTION public.submit_membership_payment_with_promotion_choice(p_store_id text, p_subscription_plan_id text, p_receipt_image_url text, p_reference_number text, p_payment_method_id text, p_duration_months integer, p_documents jsonb, p_apply_promotion boolean, p_branch_quantity integer)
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
 v_quote:=private.calculate_membership_payment_quote(p_store_id,p_subscription_plan_id,p_duration_months,p_apply_promotion,p_branch_quantity);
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
  promotion_applied,promotion_id,promotion_snapshot,bonus_branches,purchased_branch_slots
 ) values (
  v_uid,left(coalesce((select owner_name from public.profiles where uid=v_uid),''),160),
  left(coalesce((select email from public.profiles where uid=v_uid),''),240),left(v_store.whatsapp_number,80),
  p_store_id,v_store.store_name,v_plan->>'plan',v_amount,p_duration_months,'subscription',p_subscription_plan_id,
  p_payment_method_id,left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'checkoutUrl',''),500),
  left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'details',''),240),
  left(coalesce(p_reference_number,''),120),left(p_receipt_image_url,1000),'pending',
  coalesce(p_apply_promotion,false),coalesce(nullif(v_quote->>'membership_promotion_id','')::uuid,nullif(v_quote->>'branch_promotion_id','')::uuid),
  coalesce(v_quote->'promotion_snapshot','{}'::jsonb),coalesce((v_quote->>'bonus_branches')::integer,0),coalesce((v_quote->>'purchased_branch_slots')::integer,0)
 ) returning * into v_req;
 return next v_req;
end; $function$
; CREATE OR REPLACE FUNCTION public.submit_membership_payment_with_promotion_choice(p_store_id text,p_subscription_plan_id text,p_receipt_image_url text,p_reference_number text DEFAULT '',p_payment_method_id text DEFAULT '',p_duration_months integer DEFAULT 1,p_documents jsonb DEFAULT '[]'::jsonb,p_apply_promotion boolean DEFAULT false) RETURNS SETOF public.payment_requests LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $function$ select * from public.submit_membership_payment_with_promotion_choice(p_store_id,p_subscription_plan_id,p_receipt_image_url,p_reference_number,p_payment_method_id,p_duration_months,p_documents,p_apply_promotion,0); $function$; CREATE OR REPLACE FUNCTION public.get_public_membership_pricing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_plan jsonb; v_result jsonb:='[]'::jsonb; v_plan_id text; v_monthly numeric(12,2);
 v_annual numeric(12,2); v_annual_percent numeric(5,2); v_details jsonb;
 v_monthly_discount numeric(12,2); v_annual_discount numeric(12,2); v_branch_rule public.branch_plan_pricing%rowtype;
begin
 for v_plan in
  select p.value from public.platform_settings ps cross join lateral jsonb_array_elements(
   case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) p(value)
  where ps.id='plans' and coalesce((p.value->>'enabled')::boolean,false)
  order by coalesce((p.value->>'priceUsd')::numeric,0)
 loop
  v_plan_id:=v_plan->>'id'; v_monthly:=coalesce((v_plan->>'priceUsd')::numeric,0);
  select * into v_branch_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
  if v_monthly<=0 then continue; end if;
  v_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,0);
  v_annual:=round(v_monthly*12*(1-v_annual_percent/100),2);
  v_monthly_discount:=0; v_annual_discount:=0;
  select coalesce(jsonb_agg(jsonb_build_object(
   'id',p.id,'name',p.name,'description',p.description,'banner_image_url',p.banner_image_url,
   'discount_type',p.discount_type,'discount_value',p.discount_value,'annual_only',p.annual_only,
   'starts_at',p.starts_at,'ends_at',p.ends_at,'minimum_branches',p.minimum_branches,
   'minimum_memberships',p.minimum_memberships,'bonus_branches',p.bonus_branches,
   'eligible_for_single_store',(1+coalesce(p.bonus_branches,0)>=p.minimum_branches and 1>=p.minimum_memberships)
  ) order by p.created_at desc),'[]'::jsonb) into v_details
  from public.branch_promotions p
  where p.active and p.applies_to in ('membership','both')
   and (p.starts_at is null or p.starts_at<=now()) and (p.ends_at is null or p.ends_at>now())
   and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids));
  select case when not p.annual_only then (case when p.discount_type='percent' then v_monthly*p.discount_value/100 else least(v_monthly,p.discount_value) end) else 0 end,
         case when p.discount_type='percent' then v_annual*p.discount_value/100 else least(v_annual,p.discount_value) end
   into v_monthly_discount,v_annual_discount
  from public.branch_promotions p
  where p.active and p.applies_to in ('membership','both')
   and (p.starts_at is null or p.starts_at<=now()) and (p.ends_at is null or p.ends_at>now())
   and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids))
   and 1+coalesce(p.bonus_branches,0)>=p.minimum_branches and p.minimum_memberships<=1
   order by p.created_at desc limit 1;
  v_monthly_discount:=least(coalesce(v_monthly_discount,0),v_monthly);
  v_annual_discount:=least(coalesce(v_annual_discount,0),v_annual);
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan_id,'label',coalesce(v_plan->>'label',v_plan->>'name',v_plan_id),
   'monthly_base_usd',round(v_monthly,2),'annual_base_usd',v_annual,
   'monthly_promotion_discount_usd',round(v_monthly_discount,2),
   'annual_promotion_discount_usd',round(v_annual_discount,2),
   'monthly_promotion_total_usd',round(greatest(v_monthly-v_monthly_discount,0),2),
   'annual_promotion_total_usd',round(greatest(v_annual-v_annual_discount,0),2),
   'monthly_total_usd',round(v_monthly,2),'annual_total_usd',v_annual,
   'annual_discount_percent',v_annual_percent,'promotion_details',v_details,
   'max_branches',coalesce(v_branch_rule.included_branches,1),'additional_branch_price_usd',coalesce(v_branch_rule.additional_branch_price_usd,0),'branch_annual_discount_percent',coalesce(v_branch_rule.annual_discount_percent,0),
   'branch_promotion_details',coalesce((select jsonb_agg(jsonb_build_object('id',bp.id,'name',bp.name,'description',bp.description,'banner_image_url',bp.banner_image_url,'discount_type',bp.discount_type,'discount_value',bp.discount_value,'annual_only',bp.annual_only,'starts_at',bp.starts_at,'ends_at',bp.ends_at,'minimum_branches',bp.minimum_branches,'minimum_memberships',bp.minimum_memberships,'bonus_branches',bp.bonus_branches) order by bp.created_at desc) from public.branch_promotions bp where bp.active and bp.applies_to in ('branches','both') and (bp.starts_at is null or bp.starts_at<=now()) and (bp.ends_at is null or bp.ends_at>now()) and (cardinality(bp.plan_ids)=0 or v_plan_id=any(bp.plan_ids))),'[]'::jsonb),
   'promotion_names',coalesce((select jsonb_agg(p.name) from public.branch_promotions p
     where p.active and p.applies_to in ('membership','both') and (p.starts_at is null or p.starts_at<=now())
      and (p.ends_at is null or p.ends_at>now()) and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids))),'[]'::jsonb)
  ));
 end loop;
 return v_result;
end; $function$
; CREATE OR REPLACE FUNCTION public.admin_approve_payment_request(p_request_id uuid)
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
 if (v_req.promotion_applied and v_req.promotion_snapshot<>'{}'::jsonb) or coalesce(v_req.purchased_branch_slots,0)>0 then
  select * into v_store from public.stores where id=v_req.store_id for update;
  v_plan_id:=coalesce(v_store.membership_plan_id,v_req.subscription_plan_id);
  select id into v_group_id from public.business_branch_groups where primary_store_id=v_req.store_id for update;
  if v_group_id is null then
   insert into public.business_branch_groups(owner_uid,primary_store_id,promotional_included_branches,promotional_branch_discount_type,promotional_branch_discount_value,promotional_branch_annual_only,promotional_benefits_expires_at,purchased_branch_slots_total,purchased_branch_slots_remaining,purchased_branch_slots_expires_at,purchased_branch_monthly_price_usd,promotional_branch_slots_remaining,branch_slot_entitlements_managed)
   values(v_req.uid,v_req.store_id,v_req.bonus_branches,nullif(v_req.promotion_snapshot->>'branch_discount_type',''),nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,false),v_expires_at,coalesce(v_req.purchased_branch_slots,0),coalesce(v_req.purchased_branch_slots,0),v_expires_at,coalesce(nullif(v_req.promotion_snapshot->>'branch_unit_monthly_price_usd','')::numeric,0),v_req.bonus_branches,true) returning id into v_group_id;
   update public.stores set business_group_id=v_group_id,membership_plan_id=v_plan_id where id=v_req.store_id;
  else
   update public.business_branch_groups set promotional_included_branches=promotional_included_branches+v_req.bonus_branches,
    promotional_branch_slots_remaining=promotional_branch_slots_remaining+v_req.bonus_branches,
    promotional_branch_discount_type=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_type',''),promotional_branch_discount_type),
    promotional_branch_discount_value=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,promotional_branch_discount_value),
    promotional_branch_annual_only=coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,promotional_branch_annual_only),
    promotional_benefits_expires_at=v_expires_at,purchased_branch_slots_total=purchased_branch_slots_total+coalesce(v_req.purchased_branch_slots,0),
    purchased_branch_slots_remaining=purchased_branch_slots_remaining+coalesce(v_req.purchased_branch_slots,0),purchased_branch_slots_expires_at=v_expires_at,
    purchased_branch_monthly_price_usd=case when v_req.purchased_branch_slots>0 then coalesce(nullif(v_req.promotion_snapshot->>'branch_unit_monthly_price_usd','')::numeric,purchased_branch_monthly_price_usd) else purchased_branch_monthly_price_usd end,
    branch_slot_entitlements_managed=true,updated_at=now() where id=v_group_id;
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
; CREATE OR REPLACE FUNCTION public.consume_paid_branch_addon_before_activation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
declare v_rule public.branch_plan_pricing%rowtype; v_count integer; v_req public.business_branch_payment_requests%rowtype; v_group public.business_branch_groups%rowtype; v_expiry timestamptz; v_price numeric(10,2); v_bonus integer:=0;
begin
 if new.is_primary then return new; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
 if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
 select * into v_group from public.business_branch_groups where id=new.group_id for update;
 v_bonus:=case when v_group.promotional_benefits_expires_at>now() then coalesce(v_group.promotional_included_branches,0) else 0 end;
 select count(*) into v_count from public.business_branches where primary_store_id=new.primary_store_id and status in ('active','pending_payment','suspended');
 if v_group.branch_slot_entitlements_managed then
  if v_count>v_rule.included_branches+v_bonus then raise exception 'Tu plan permite un máximo de % sucursales en total.',v_rule.included_branches+v_bonus; end if;
  select subscription_expires_at into v_expiry from public.stores where id=new.primary_store_id for update;
  if v_group.promotional_benefits_expires_at>now() and coalesce(v_group.promotional_branch_slots_remaining,0)>0 then
   update public.business_branch_groups set promotional_branch_slots_remaining=promotional_branch_slots_remaining-1,updated_at=now() where id=new.group_id; v_price:=0;
  elsif v_group.purchased_branch_slots_expires_at>now() and coalesce(v_group.purchased_branch_slots_remaining,0)>0 then
   update public.business_branch_groups set purchased_branch_slots_remaining=purchased_branch_slots_remaining-1,updated_at=now() where id=new.group_id; v_price:=coalesce(v_group.purchased_branch_monthly_price_usd,0);
  else
   select * into v_req from public.business_branch_payment_requests where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid and branch_id is null and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
   if not found then raise exception 'No tienes sucursales adquiridas disponibles. Compra una sucursal adicional para continuar.'; end if;
   update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id; v_price:=round(v_req.amount_usd/greatest(v_req.duration_months,1),2);
  end if;
  update public.business_branches set monthly_price_usd=v_price,status='active',updated_at=now() where id=new.id;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now() where id=new.branch_store_id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
 end if;
 if v_count<=v_rule.included_branches+coalesce(v_bonus,0) then
  select subscription_expires_at into v_expiry from public.stores where id=new.primary_store_id for update;
  update public.business_branches set monthly_price_usd=0,status='active',updated_at=now() where id=new.id;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now() where id=new.branch_store_id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
 end if;
 select * into v_req from public.business_branch_payment_requests where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid and branch_id is null and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
 if not found then raise exception 'Debes comprar y tener verificada la membresía de esta sucursal antes de crearla.'; end if;
 update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id;
 select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=new.branch_store_id for update;
 update public.business_branches set monthly_price_usd=round(v_req.amount_usd/greatest(v_req.duration_months,1),2),status='active',updated_at=now() where id=new.id;
 update public.stores set status='active',published=true,subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now() where id=new.branch_store_id;
 update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 return new;
end; $function$; CREATE OR REPLACE FUNCTION public.create_business_branch(p_primary_store_id text, p_branch_name text, p_branch_slug text, p_whatsapp_number text, p_store_address text, p_city text, p_region text, p_country_code text, p_logo_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_main public.stores%rowtype;
  v_group_id uuid;
  v_branch_id uuid;
  v_branch_store_id text;
  v_plan_id text;
  v_rule public.branch_plan_pricing%rowtype;
  v_bonus integer := 0;
  v_count integer;
  v_monthly_price numeric(10,2);
  v_status text;
  v_new_store public.stores%rowtype;
  v_settings public.store_settings%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  select * into v_main from public.stores
   where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false
   for update;
  if not found then raise exception 'Tienda principal no encontrada.'; end if;
  if v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false) then
    raise exception 'No tienes permiso para administrar esta empresa.' using errcode='42501';
  end if;
  if v_main.subscription_expires_at is not null and v_main.subscription_expires_at<=now() then
    raise exception 'La membresía de la tienda principal está vencida.';
  end if;

  insert into public.accounting_settings(store_id,owner_uid,currency)
  values (v_main.id,v_main.owner_uid,case when coalesce(v_main.store_country_code,v_main.country_code)='+505' then 'NIO' else 'USD' end)
  on conflict (store_id) do nothing;
  if length(trim(coalesce(p_branch_name,'')))<2 or length(trim(p_branch_name))>80 then
    raise exception 'El nombre de la sucursal debe tener entre 2 y 80 caracteres.';
  end if;
  if p_branch_slug !~ '^[a-z0-9-]{3,60}$' then raise exception 'El enlace de sucursal no es válido.'; end if;
  if exists(select 1 from public.stores where id=p_branch_slug or slug=p_branch_slug) then
    raise exception 'Ese enlace ya está ocupado. Elige otro.';
  end if;
  if length(regexp_replace(coalesce(p_whatsapp_number,''),'[^0-9]','','g'))<7 then
    raise exception 'Agrega un número de WhatsApp válido para esta sucursal.';
  end if;

  v_plan_id := coalesce(v_main.membership_plan_id,
    case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold'
         when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled=true;
  if not found then raise exception 'El plan actual no tiene una configuración de sucursales activa.'; end if;

  v_group_id := v_main.business_group_id;
  if v_group_id is null then
    v_group_id := gen_random_uuid();
    insert into public.business_branch_groups(id,owner_uid,primary_store_id)
    values(v_group_id,v_main.owner_uid,v_main.id);
    update public.stores set business_group_id=v_group_id, membership_plan_id=v_plan_id where id=v_main.id;
    insert into public.business_branches(
      group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,
      store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary
    ) values (
      v_group_id,v_main.owner_uid,v_main.id,v_main.id,v_main.store_name,v_main.whatsapp_number,
      v_main.store_address,v_main.city,v_main.region,v_main.store_country_code,v_plan_id,0,'active',true
    );
  end if;

  select case when promotional_benefits_expires_at>now() then coalesce(promotional_included_branches,0) else 0 end into v_bonus
    from public.business_branch_groups where id=v_group_id;
  select count(*) into v_count from public.business_branches
    where group_id=v_group_id and status in ('active','pending_payment','suspended');
  if v_count>=v_rule.included_branches+coalesce(v_bonus,0) then raise exception 'Tu plan permite un máximo de % sucursales en total.',v_rule.included_branches+coalesce(v_bonus,0); end if;
  v_monthly_price := v_rule.additional_branch_price_usd;
  v_status := 'pending_payment';
  v_branch_store_id := p_branch_slug;
  v_branch_id := gen_random_uuid();

  insert into public.stores
  select (jsonb_populate_record(
    null::public.stores,
    to_jsonb(v_main) || jsonb_build_object(
      'id',v_branch_store_id,'slug',p_branch_slug,'store_name',trim(p_branch_name),'logo_url',coalesce(nullif(trim(p_logo_url),''),v_main.logo_url),
      'whatsapp_number',trim(p_whatsapp_number),'store_address',coalesce(trim(p_store_address),''),
      'city',coalesce(trim(p_city),''),'region',coalesce(trim(p_region),''),
      'store_country_code',coalesce(nullif(trim(p_country_code),''),v_main.store_country_code),
      'country_code',coalesce(nullif(trim(p_country_code),''),v_main.country_code),
      'published',v_status='active',
      'status',case when v_status='active' then 'active' else 'pending_approval' end,
      'business_group_id',v_group_id,'is_business_branch',true,'primary_store_id',v_main.id,
      'membership_plan_id',v_plan_id,'parent_store_id',null,'agent_id',null,
      'products_count',v_main.products_count,'orders_count',0,
      'created_at',now(),'updated_at',now()
    )
  )).*;

  insert into public.store_settings
  select (jsonb_populate_record(
    null::public.store_settings,
    to_jsonb(ss) || jsonb_build_object('store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'is_public',v_status='active','location_line',coalesce(nullif(concat_ws(', ',nullif(trim(p_store_address),''),nullif(trim(p_city),''),nullif(trim(p_region),'')),''),ss.location_line))
  )).* from public.store_settings ss where ss.store_id=v_main.id;

  insert into public.categories
  select (jsonb_populate_record(
    null::public.categories,
    to_jsonb(c) || jsonb_build_object('id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'primary_category_id',c.id,'created_at',now(),'updated_at',now())
  )).* from public.categories c where c.store_id=v_main.id;

  insert into public.products
  select (jsonb_populate_record(
    null::public.products,
    to_jsonb(p) || jsonb_build_object(
      'id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'primary_product_id',p.id,
      'stock_quantity',case when p.stock_quantity is null then null else 0 end,
      'stock_status',case when p.stock_quantity is null then p.stock_status else 'out_of_stock' end,
      'created_at',now(),'updated_at',now()
    )
  )).* from public.products p where p.store_id=v_main.id;

  insert into public.accounting_settings
  select (jsonb_populate_record(
    null::public.accounting_settings,
    to_jsonb(ast) || jsonb_build_object('store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'next_invoice_number',1,'updated_at',now())
  )).* from public.accounting_settings ast where ast.store_id=v_main.id;

  insert into public.accounting_accounts
  select (jsonb_populate_record(
    null::public.accounting_accounts,
    to_jsonb(aa) || jsonb_build_object('id',gen_random_uuid(),'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'created_at',now())
  )).* from public.accounting_accounts aa where aa.store_id=v_main.id and aa.is_system=false
  on conflict (store_id,account_code) do nothing;

  insert into public.accounting_contacts
  select (jsonb_populate_record(
    null::public.accounting_contacts,
    to_jsonb(ac) || jsonb_build_object('id',gen_random_uuid(),'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'created_at',now())
  )).* from public.accounting_contacts ac where ac.store_id=v_main.id;

  insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system,is_active)
  select target.store_id,target.owner_uid,seed.account_code,seed.name,seed.account_type,seed.normal_balance,true,true
  from (values (v_main.id,v_main.owner_uid),(v_branch_store_id,v_main.owner_uid)) as target(store_id,owner_uid)
  cross join (values
    ('1000','Caja','asset','debit'),('1010','Bancos','asset','debit'),
    ('1100','Cuentas por cobrar','asset','debit'),('1200','Inventario','asset','debit'),
    ('1210','Impuestos acreditables','asset','debit'),('2000','Cuentas por pagar','liability','credit'),
    ('2100','Impuestos por pagar','liability','credit'),('3000','Capital del propietario','equity','credit'),
    ('3100','Resultados acumulados','equity','credit'),('4000','Ventas','income','credit'),
    ('4100','Otros ingresos','income','credit'),('5000','Costo de mercancía vendida','cost_of_sales','debit'),
    ('6000','Alquiler','expense','debit'),('6010','Servicios básicos','expense','debit'),
    ('6020','Sueldos y salarios','expense','debit'),('6030','Publicidad y marketing','expense','debit'),
    ('6090','Otros gastos','expense','debit')
  ) as seed(account_code,name,account_type,normal_balance)
  on conflict (store_id,account_code) do nothing;

  insert into public.business_branches(
    id,group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,
    store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary
  ) values (
    v_branch_id,v_group_id,v_main.owner_uid,v_main.id,v_branch_store_id,trim(p_branch_name),
    trim(p_whatsapp_number),coalesce(trim(p_store_address),''),coalesce(trim(p_city),''),
    coalesce(trim(p_region),''),coalesce(nullif(trim(p_country_code),''),v_main.store_country_code),
    v_plan_id,v_monthly_price,v_status,false
  );

  select monthly_price_usd,status into v_monthly_price,v_status from public.business_branches where id=v_branch_id;

  return jsonb_build_object(
    'branch_id',v_branch_id,'store_id',v_branch_store_id,'slug',p_branch_slug,
    'branch_name',trim(p_branch_name),'monthly_price_usd',v_monthly_price,
    'status',v_status,'max_branches',v_rule.included_branches+coalesce(v_bonus,0),
    'branch_count',v_count+1,'plan_id',v_plan_id
  );
end;
$function$
;
REVOKE ALL ON FUNCTION public.submit_membership_payment_with_promotion_choice(text,text,text,text,text,integer,jsonb,boolean,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_membership_payment_with_promotion_choice(text,text,text,text,text,integer,jsonb,boolean,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.create_business_branch(text,text,text,text,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_business_branch(text,text,text,text,text,text,text,text,text) TO authenticated;