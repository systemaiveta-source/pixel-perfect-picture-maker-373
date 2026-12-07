CREATE OR REPLACE FUNCTION private.calculate_membership_payment_quote(p_store_id text, p_subscription_plan_id text, p_duration_months integer)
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
  else
   v_branch_base:=round(v_additional*v_rule.additional_branch_price_usd,2);
  end if;
 end if;
 select * into v_membership_promo from public.branch_promotions
  where active and applies_to in ('membership','both')
   and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
   and (not annual_only or p_duration_months=12)
   and v_branch_count>=minimum_branches and v_membership_count>=minimum_memberships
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
   and v_branch_count>=minimum_branches and v_membership_count>=minimum_memberships
  order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
 if found and v_branch_base>0 then
  if v_branch_promo.discount_type='percent' then v_branch_discount:=v_branch_base*v_branch_promo.discount_value/100;
  else v_branch_discount:=least(v_branch_base,v_branch_promo.discount_value); end if;
 end if;
 v_membership_discount:=least(v_membership_discount,v_membership_base);
 v_branch_discount:=least(v_branch_discount,v_branch_base);
 v_total:=greatest(v_membership_base-v_membership_discount+v_branch_base-v_branch_discount,0);
 return jsonb_build_object(
  'plan_id',p_subscription_plan_id,'duration_months',p_duration_months,
  'membership_base_usd',round(v_membership_base,2),'branch_base_usd',round(v_branch_base,2),
  'base_amount_usd',round(v_membership_base+v_branch_base,2),
  'membership_promotion_discount_usd',round(v_membership_discount,2),
  'branch_promotion_discount_usd',round(v_branch_discount,2),
  'promotion_discount_usd',round(v_membership_discount+v_branch_discount,2),
  'membership_promotion_name',case when v_membership_promo.id is not null then v_membership_promo.name else null end,
  'membership_promotion_discount_type',v_membership_promo.discount_type,
  'membership_promotion_ends_at',v_membership_promo.ends_at,
  'branch_promotion_name',case when v_branch_promo.id is not null then v_branch_promo.name else null end,
  'branch_promotion_discount_type',v_branch_promo.discount_type,
  'branch_promotion_ends_at',v_branch_promo.ends_at,
  'branch_count',v_branch_count,'additional_branches',v_additional,'membership_count',v_membership_count,
  'annual_discount_percent',case when p_duration_months=12 then v_annual_percent else 0 end,
  'branch_annual_discount_percent',case when p_duration_months=12 then coalesce(v_rule.annual_discount_percent,v_annual_percent) else 0 end,
  'total_usd',round(v_total,2)
 );
end; $function$;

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
 v_promo public.branch_promotions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 select * into v_main from public.stores where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false;
 if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
  raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_main.membership_plan_id,case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold' when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay una tarifa activa para este plan.'; end if;
 select count(*) into v_branch_count from public.business_branches where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
 v_branch_count:=greatest(v_branch_count,1);
 if v_branch_count>=v_rule.included_branches then raise exception 'Tu plan permite un máximo de % sucursales.',v_rule.included_branches; end if;
 select count(*) into v_memberships from public.stores where owner_uid=v_main.owner_uid and membership_status='active' and coalesce(membership_plan_id,v_plan_id)=v_plan_id and (business_group_id=v_main.business_group_id or id=p_primary_store_id);
 v_base:=case when p_duration_months=12 then round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2) else round(v_rule.additional_branch_price_usd,2) end;
 select * into v_promo from public.branch_promotions
  where active and applies_to in ('branches','both') and (starts_at is null or starts_at<=now())
   and (ends_at is null or ends_at>now()) and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
   and (not annual_only or p_duration_months=12) and v_branch_count+1>=minimum_branches
   and greatest(v_memberships,1)>=minimum_memberships
  order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
 if found then
  if v_promo.discount_type='percent' then v_promo_discount:=v_base*v_promo.discount_value/100;
  else v_promo_discount:=least(v_base,v_promo.discount_value); end if;
 end if;
 v_total:=greatest(v_base-least(v_promo_discount,v_base),0);
 return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
  'max_branches',v_rule.included_branches,'branch_count',v_branch_count+1,
  'additional_branch_price_usd',v_rule.additional_branch_price_usd,
  'monthly_base_usd',v_rule.additional_branch_price_usd,'annual_base_usd',round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2),
  'promotion_name',case when v_promo.id is not null then v_promo.name else null end,
  'promotion_discount_usd',round(v_promo_discount,2),'monthly_promotion_discount_usd',case when p_duration_months=1 then round(v_promo_discount,2) else 0 end,
  'annual_promotion_discount_usd',case when p_duration_months=12 then round(v_promo_discount,2) else 0 end,
  'monthly_after_promotion_usd',case when p_duration_months=1 then v_total else v_rule.additional_branch_price_usd end,
  'duration_months',p_duration_months,'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
  'membership_count',v_memberships,'total_usd',round(v_total,2),'requires_payment',true);
end; $function$;

CREATE OR REPLACE FUNCTION public.get_business_branch_payment_quote(p_branch_id uuid, p_duration_months integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_uid uuid:=auth.uid(); v_branch public.business_branches%rowtype; v_rule public.branch_plan_pricing%rowtype;
 v_count integer; v_memberships integer; v_base numeric(12,2); v_promo_discount numeric(12,2):=0;
 v_total numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid;
 if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
 if not found then raise exception 'Tarifa de sucursal no disponible.'; end if;
 select count(*) into v_count from public.business_branches where primary_store_id=v_branch.primary_store_id and status in ('active','pending_payment');
 select count(*) into v_memberships from public.stores s join public.stores m on m.id=v_branch.primary_store_id where s.owner_uid=v_branch.owner_uid and s.membership_status='active' and (s.business_group_id=m.business_group_id or s.id=m.id);
 v_base:=case when p_duration_months=12 then round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2) else round(v_rule.additional_branch_price_usd,2) end;
 select * into v_promo from public.branch_promotions where active and applies_to in ('branches','both')
  and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
  and (cardinality(plan_ids)=0 or v_branch.plan_id=any(plan_ids))
  and (not annual_only or p_duration_months=12) and v_count>=minimum_branches
  and greatest(v_memberships,1)>=minimum_memberships
  order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
 if found then
  if v_promo.discount_type='percent' then v_promo_discount:=v_base*v_promo.discount_value/100;
  else v_promo_discount:=least(v_base,v_promo.discount_value); end if;
 end if;
 v_total:=greatest(v_base-least(v_promo_discount,v_base),0);
 return jsonb_build_object('branch_id',v_branch.id,'plan_id',v_branch.plan_id,
  'monthly_base_usd',v_rule.additional_branch_price_usd,
  'annual_base_usd',round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2),
  'promotion_name',case when v_promo.id is not null then v_promo.name else null end,
  'monthly_promotion_discount_usd',case when p_duration_months=1 then round(v_promo_discount,2) else 0 end,
  'annual_promotion_discount_usd',case when p_duration_months=12 then round(v_promo_discount,2) else 0 end,
  'promotion_discount_usd',round(v_promo_discount,2),'duration_months',p_duration_months,
  'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
  'total_usd',round(v_total,2),'branch_count',v_count,'membership_count',v_memberships);
end; $function$;

CREATE OR REPLACE FUNCTION public.get_business_branch_quote(p_primary_store_id text, p_branch_count integer DEFAULT 1, p_annual boolean DEFAULT false, p_membership_quantity integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_store public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype; v_plan_id text; v_plan jsonb;
 v_additional integer; v_memberships integer; v_member_base numeric(12,2); v_branch_base numeric(12,2);
 v_member_discount numeric(12,2):=0; v_branch_discount numeric(12,2):=0;
 v_member_annual_percent numeric(5,2):=20; v_branch_annual_percent numeric(5,2):=20;
 v_member_promo public.branch_promotions%rowtype; v_branch_promo public.branch_promotions%rowtype;
 v_total numeric(12,2); v_duration integer:=case when p_annual then 12 else 1 end;
begin
 select * into v_store from public.stores where id=p_primary_store_id;
 if not found then raise exception 'Tienda no encontrada.'; end if;
 if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_store.membership_plan_id,
  case when v_store.plan='free' then 'initial' when v_store.plan='pro' then 'gold'
   when v_store.plan='business' then 'business' when v_store.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay precios activos para este plan.'; end if;
 select plans.value into v_plan from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) plans(value)
 where ps.id='plans' and plans.value->>'id'=v_plan_id and coalesce((plans.value->>'enabled')::boolean,false) limit 1;
 if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
 v_member_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,0);
 v_branch_annual_percent:=coalesce(v_rule.annual_discount_percent,0);
 if coalesce(p_branch_count,1)<1 or p_branch_count>v_rule.included_branches then
  return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
   'max_branches',v_rule.included_branches,'included_branches',1,'branch_count',p_branch_count,
   'additional_branches',greatest(coalesce(p_branch_count,1)-1,0),
   'additional_branch_price_usd',v_rule.additional_branch_price_usd,
   'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),
   'total_usd',0,'can_add_branch',false,'limit_reached',true);
 end if;
 v_additional:=greatest(coalesce(p_branch_count,1)-1,0);
 select count(*) into v_memberships from public.stores
  where owner_uid=v_store.owner_uid and membership_status='active'
   and (business_group_id=v_store.business_group_id or id=p_primary_store_id);
 v_member_base:=(v_plan->>'priceUsd')::numeric*greatest(coalesce(p_membership_quantity,1),1);
 v_branch_base:=v_additional*v_rule.additional_branch_price_usd;
 if p_annual then
  v_member_base:=round(v_member_base*12*(1-v_member_annual_percent/100),2);
  v_branch_base:=round(v_branch_base*12*(1-v_branch_annual_percent/100),2);
 end if;
 select * into v_member_promo from public.branch_promotions
  where active and applies_to in ('membership','both')
   and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
   and (not annual_only or p_annual) and p_branch_count>=minimum_branches
   and greatest(coalesce(p_membership_quantity,1),v_memberships,1)>=minimum_memberships
  order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
 if found then
  if v_member_promo.discount_type='percent' then v_member_discount:=v_member_base*v_member_promo.discount_value/100;
  else v_member_discount:=least(v_member_base,v_member_promo.discount_value); end if;
 end if;
 select * into v_branch_promo from public.branch_promotions
  where active and applies_to in ('branches','both')
   and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
   and (not annual_only or p_annual) and p_branch_count>=minimum_branches
   and greatest(coalesce(p_membership_quantity,1),v_memberships,1)>=minimum_memberships
  order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
 if found then
  if v_branch_promo.discount_type='percent' then v_branch_discount:=v_branch_base*v_branch_promo.discount_value/100;
  else v_branch_discount:=least(v_branch_base,v_branch_promo.discount_value); end if;
 end if;
 v_member_discount:=least(v_member_discount,v_member_base); v_branch_discount:=least(v_branch_discount,v_branch_base);
 v_total:=greatest(v_member_base-v_member_discount+v_branch_base-v_branch_discount,0);
 return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
  'plan_price_usd',(v_plan->>'priceUsd')::numeric,'max_branches',v_rule.included_branches,
  'included_branches',1,'branch_count',p_branch_count,'additional_branches',v_additional,
  'additional_branch_price_usd',v_rule.additional_branch_price_usd,
  'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),'membership_count',v_memberships,
  'membership_subtotal_usd',round(v_member_base,2),'membership_promotion_discount_usd',round(v_member_discount,2),
  'membership_promotion_name',case when v_member_promo.id is not null then v_member_promo.name else null end,
  'branches_subtotal_usd',round(v_branch_base,2),'branch_promotion_discount_usd',round(v_branch_discount,2),
  'branch_promotion_name',case when v_branch_promo.id is not null then v_branch_promo.name else null end,
  'promotion_discount_usd',round(v_member_discount+v_branch_discount,2),
  'annual',p_annual,'duration_months',v_duration,
  'annual_discount_percent',case when p_annual then v_member_annual_percent else 0 end,
  'branch_annual_discount_percent',case when p_annual then v_branch_annual_percent else 0 end,
  'total_usd',round(v_total,2),'can_add_branch',true,'limit_reached',false);
end; $function$;

CREATE OR REPLACE FUNCTION public.get_public_branch_pricing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_plan public.branch_plan_pricing%rowtype; v_promo public.branch_promotions%rowtype;
 v_monthly numeric(12,2); v_annual numeric(12,2);
 v_monthly_discount numeric(12,2); v_annual_discount numeric(12,2);
 v_names text[]; v_details jsonb; v_result jsonb:='[]'::jsonb;
begin
 for v_plan in select * from public.branch_plan_pricing where enabled order by plan_price_usd
 loop
  v_monthly:=v_plan.additional_branch_price_usd;
  v_annual:=round(v_monthly*12*(1-coalesce(v_plan.annual_discount_percent,0)/100),2);
  v_monthly_discount:=0; v_annual_discount:=0; v_names:=array[]::text[];
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',p.name,'discount_type',p.discount_type,'discount_value',p.discount_value,
    'annual_only',p.annual_only,'starts_at',p.starts_at,'ends_at',p.ends_at,
    'minimum_branches',p.minimum_branches,'minimum_memberships',p.minimum_memberships,
    'eligible_for_single_branch',(1>=p.minimum_branches and 1>=p.minimum_memberships)
  ) order by p.created_at desc),'[]'::jsonb)
  into v_details
  from public.branch_promotions p
  where p.active and p.applies_to in ('branches','both')
    and (p.starts_at is null or p.starts_at<=now()) and (p.ends_at is null or p.ends_at>now())
    and (cardinality(p.plan_ids)=0 or v_plan.plan_id=any(p.plan_ids));
  select * into v_promo from public.branch_promotions where active and applies_to in ('branches','both') and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()) and (cardinality(plan_ids)=0 or v_plan.plan_id=any(plan_ids)) and 1>=minimum_branches and 1>=minimum_memberships order by minimum_branches desc, minimum_memberships desc, created_at desc limit 1;
 if found then
  if v_promo.annual_only then
   if v_promo.discount_type='percent' then v_annual_discount:=v_annual*v_promo.discount_value/100; else v_annual_discount:=least(v_annual,v_promo.discount_value); end if;
  else
   if v_promo.discount_type='percent' then v_monthly_discount:=v_monthly*v_promo.discount_value/100; v_annual_discount:=v_annual*v_promo.discount_value/100;
   else v_monthly_discount:=least(v_monthly,v_promo.discount_value); v_annual_discount:=least(v_annual,v_promo.discount_value); end if;
  end if;
  v_names:=array_append(v_names,v_promo.name);
 end if;
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan.plan_id,'plan_label',v_plan.plan_label,
   'included_branches',v_plan.included_branches,
   'additional_branch_price_usd',round(v_monthly,2),
   'annual_discount_percent',coalesce(v_plan.annual_discount_percent,0),
   'monthly_promotion_discount_usd',round(least(v_monthly_discount,v_monthly),2),
   'annual_promotion_discount_usd',round(least(v_annual_discount,v_annual),2),
   'monthly_total_usd',round(greatest(v_monthly-least(v_monthly_discount,v_monthly),0),2),
   'annual_total_usd',round(greatest(v_annual-least(v_annual_discount,v_annual),0),2),
   'promotion_names',to_jsonb(v_names),'promotion_details',v_details
  ));
 end loop;
 return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_membership_pricing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_plan jsonb; v_promo public.branch_promotions%rowtype;
 v_monthly numeric(12,2); v_annual numeric(12,2);
 v_monthly_discount numeric(12,2); v_annual_discount numeric(12,2);
 v_names text[]; v_details jsonb; v_result jsonb:='[]'::jsonb; v_plan_id text;
 v_annual_percent numeric(5,2);
begin
 for v_plan in
  select plans.value from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) as plans(value)
  where ps.id='plans' and coalesce((plans.value->>'enabled')::boolean,false)
  order by coalesce((plans.value->>'priceUsd')::numeric,0)
 loop
  v_plan_id:=v_plan->>'id'; v_monthly:=coalesce((v_plan->>'priceUsd')::numeric,0);
  v_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,0);
  if v_monthly<=0 then continue; end if;
  v_annual:=round(v_monthly*12*(1-v_annual_percent/100),2);
  v_monthly_discount:=0; v_annual_discount:=0; v_names:=array[]::text[];
  select coalesce(jsonb_agg(jsonb_build_object(
    'name',p.name,'discount_type',p.discount_type,'discount_value',p.discount_value,
    'annual_only',p.annual_only,'starts_at',p.starts_at,'ends_at',p.ends_at,
    'minimum_branches',p.minimum_branches,'minimum_memberships',p.minimum_memberships,
    'eligible_for_single_store',(1>=p.minimum_branches and 1>=p.minimum_memberships)
  ) order by p.created_at desc),'[]'::jsonb)
  into v_details
  from public.branch_promotions p
  where p.active and p.applies_to in ('membership','both')
    and (p.starts_at is null or p.starts_at<=now()) and (p.ends_at is null or p.ends_at>now())
    and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids));
  select * into v_promo from public.branch_promotions where active and applies_to in ('membership','both') and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()) and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids)) and 1>=minimum_branches and 1>=minimum_memberships order by minimum_branches desc, minimum_memberships desc, created_at desc limit 1;
 if found then
  if v_promo.annual_only then
   if v_promo.discount_type='percent' then v_annual_discount:=v_annual*v_promo.discount_value/100; else v_annual_discount:=least(v_annual,v_promo.discount_value); end if;
  else
   if v_promo.discount_type='percent' then v_monthly_discount:=v_monthly*v_promo.discount_value/100; v_annual_discount:=v_annual*v_promo.discount_value/100;
   else v_monthly_discount:=least(v_monthly,v_promo.discount_value); v_annual_discount:=least(v_annual,v_promo.discount_value); end if;
  end if;
  v_names:=array_append(v_names,v_promo.name);
 end if;
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan_id,'label',coalesce(v_plan->>'label',v_plan->>'name',v_plan_id),
   'monthly_base_usd',round(v_monthly,2),'annual_discount_percent',v_annual_percent,'annual_base_usd',v_annual,
   'monthly_promotion_discount_usd',round(least(v_monthly_discount,v_monthly),2),
   'annual_promotion_discount_usd',round(least(v_annual_discount,v_annual),2),
   'monthly_total_usd',round(greatest(v_monthly-least(v_monthly_discount,v_monthly),0),2),
   'annual_total_usd',round(greatest(v_annual-least(v_annual_discount,v_annual),0),2),
   'promotion_names',to_jsonb(v_names),'promotion_details',v_details
  ));
 end loop;
 return v_result;
end;
$function$;

revoke all on function private.calculate_membership_payment_quote(text,text,integer) from public, anon, authenticated;
