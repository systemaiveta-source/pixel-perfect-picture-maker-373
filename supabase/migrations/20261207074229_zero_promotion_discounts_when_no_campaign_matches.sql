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
   'promotion_names',coalesce((select jsonb_agg(p.name) from public.branch_promotions p
     where p.active and p.applies_to in ('membership','both') and (p.starts_at is null or p.starts_at<=now())
      and (p.ends_at is null or p.ends_at>now()) and (cardinality(p.plan_ids)=0 or v_plan_id=any(p.plan_ids))),'[]'::jsonb)
  ));
 end loop;
 return v_result;
end; $function$
;