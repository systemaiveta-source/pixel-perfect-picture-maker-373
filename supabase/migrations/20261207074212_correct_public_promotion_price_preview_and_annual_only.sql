CREATE OR REPLACE FUNCTION public.get_public_membership_pricing()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_plan jsonb; v_result jsonb:='[]'::jsonb; v_plan_id text; v_monthly numeric(12,2);
 v_annual numeric(12,2); v_annual_percent numeric(5,2); v_details jsonb;
 v_monthly_discount numeric(12,2); v_annual_discount numeric(12,2);
begin
 for v_plan in
  select p.value from public.platform_settings ps cross join lateral jsonb_array_elements(
   case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) p(value)
  where ps.id='plans' and coalesce((p.value->>'enabled')::boolean,false)
  order by coalesce((p.value->>'priceUsd')::numeric,0)
 loop
  v_plan_id:=v_plan->>'id'; v_monthly:=coalesce((v_plan->>'priceUsd')::numeric,0);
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
  v_monthly_discount:=coalesce(least(v_monthly_discount,v_monthly),0);
  v_annual_discount:=coalesce(least(v_annual_discount,v_annual),0);
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan_id,'label',coalesce(v_plan->>'label',v_plan->>'name',v_plan_id),
   'monthly_base_usd',round(v_monthly,2),'annual_base_usd',v_annual,
   'monthly_promotion_discount_usd',round(v_monthly_discount,2),
   'annual_promotion_discount_usd',round(v_annual_discount,2),
   'monthly_promotion_total_usd',round(greatest(v_monthly-v_monthly_discount,0),2),
   'annual_promotion_total_usd',round(greatest(v_annual-v_annual_discount,0),2),
   'monthly_total_usd',round(v_monthly,2),'annual_total_usd',v_annual,
   'annual_discount_percent',v_annual_percent,'promotion_details',v_details,
   'promotion_names',coalesce((select jsonb_agg(p.name) from public.branch_promotions p
     where p.active and p.applies_to in ('membership','both') and (p.starts_at is null or p.starts_at<=now())
      and (p.ends_at is null or p.ends_at>now()) and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids))),'[]'::jsonb)
  ));
 end loop;
 return v_result;
end; $function$
;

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
  'bonus_branches',case when v_membership_promo.id is not null then v_membership_promo.bonus_branches else 0 end,
  'promotion_snapshot',case when v_membership_promo.id is not null then jsonb_build_object(
    'id',v_membership_promo.id,'name',v_membership_promo.name,'description',v_membership_promo.description,
    'banner_image_url',v_membership_promo.banner_image_url,'bonus_branches',v_membership_promo.bonus_branches,
    'discount_type',v_membership_promo.discount_type,'discount_value',v_membership_promo.discount_value,
    'branch_promotion_id',v_branch_promo.id,'branch_discount_type',v_branch_promo.discount_type,
    'branch_discount_value',v_branch_promo.discount_value,'ends_at',v_membership_promo.ends_at
  ) else '{}'::jsonb end,
  'branch_count',v_branch_count,'additional_branches',v_additional,'membership_count',v_membership_count,
  'annual_discount_percent',case when p_duration_months=12 then v_annual_percent else 0 end,
  'branch_annual_discount_percent',case when p_duration_months=12 then coalesce(v_rule.annual_discount_percent,v_annual_percent) else 0 end,
  'total_usd',round(v_total,2)
 );
end; $function$
;