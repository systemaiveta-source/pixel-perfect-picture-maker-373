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
 if v_req.promotion_applied and v_req.promotion_snapshot<>'{}'::jsonb then
  select * into v_store from public.stores where id=v_req.store_id for update;
  v_plan_id:=coalesce(v_store.membership_plan_id,v_req.subscription_plan_id);
  select id into v_group_id from public.business_branch_groups where primary_store_id=v_req.store_id for update;
  if v_group_id is null then
   insert into public.business_branch_groups(owner_uid,primary_store_id,promotional_included_branches,promotional_branch_discount_type,promotional_branch_discount_value,promotional_branch_annual_only,promotional_benefits_expires_at)
   values(v_req.uid,v_req.store_id,v_req.bonus_branches,nullif(v_req.promotion_snapshot->>'branch_discount_type',''),nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,false),v_expires_at) returning id into v_group_id;
   update public.stores set business_group_id=v_group_id,membership_plan_id=v_plan_id where id=v_req.store_id;
  else
   update public.business_branch_groups set promotional_included_branches=v_req.bonus_branches,
    promotional_branch_discount_type=nullif(v_req.promotion_snapshot->>'branch_discount_type',''),
    promotional_branch_discount_value=nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,
    promotional_branch_annual_only=coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,false),
    promotional_benefits_expires_at=v_expires_at,updated_at=now() where id=v_group_id;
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
 if found then
  v_bonus:=case when v_group.promotional_benefits_expires_at>now() then coalesce(v_group.promotional_included_branches,0) else 0 end;
  if v_group.promotional_benefits_expires_at>now() then
   v_stored_discount_type:=v_group.promotional_branch_discount_type; v_stored_discount_value:=v_group.promotional_branch_discount_value;
   v_stored_annual_only:=coalesce(v_group.promotional_branch_annual_only,false); v_stored_expires_at:=v_group.promotional_benefits_expires_at;
  end if;
 end if;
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
 select case when g.promotional_benefits_expires_at>now() then coalesce(g.promotional_included_branches,0) else 0 end into v_bonus from public.business_branch_groups g where g.id=new.group_id;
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