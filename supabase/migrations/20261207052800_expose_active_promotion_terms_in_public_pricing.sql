-- Expose every currently active campaign and its conditions in public pricing previews.
-- Discounts remain applied only when quantity, plan, duration and date rules are satisfied.
create or replace function public.get_public_membership_pricing()
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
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
  v_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,20);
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
  for v_promo in
   select * from public.branch_promotions
   where active and applies_to in ('membership','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
    and 1>=minimum_branches and 1>=minimum_memberships
   order by created_at desc
  loop
   if v_promo.annual_only then
    if v_promo.discount_type='percent' then v_annual_discount:=v_annual_discount+v_annual*v_promo.discount_value/100;
    else v_annual_discount:=v_annual_discount+least(v_annual,v_promo.discount_value); end if;
   else
    if v_promo.discount_type='percent' then
     v_monthly_discount:=v_monthly_discount+v_monthly*v_promo.discount_value/100;
     v_annual_discount:=v_annual_discount+v_annual*v_promo.discount_value/100;
    else
     v_monthly_discount:=v_monthly_discount+least(v_monthly,v_promo.discount_value);
     v_annual_discount:=v_annual_discount+least(v_annual,v_promo.discount_value);
    end if;
   end if;
   v_names:=array_append(v_names,v_promo.name);
  end loop;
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
revoke all on function public.get_public_membership_pricing() from public;
grant execute on function public.get_public_membership_pricing() to anon,authenticated;

create or replace function public.get_public_branch_pricing()
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
 v_plan public.branch_plan_pricing%rowtype; v_promo public.branch_promotions%rowtype;
 v_monthly numeric(12,2); v_annual numeric(12,2);
 v_monthly_discount numeric(12,2); v_annual_discount numeric(12,2);
 v_names text[]; v_details jsonb; v_result jsonb:='[]'::jsonb;
begin
 for v_plan in select * from public.branch_plan_pricing where enabled order by plan_price_usd
 loop
  v_monthly:=v_plan.additional_branch_price_usd;
  v_annual:=round(v_monthly*12*(1-v_plan.annual_discount_percent/100),2);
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
  for v_promo in select * from public.branch_promotions
   where active and applies_to in ('branches','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or v_plan.plan_id=any(plan_ids))
    and 1>=minimum_branches and 1>=minimum_memberships
   order by created_at desc
  loop
   if v_promo.annual_only then
    if v_promo.discount_type='percent' then v_annual_discount:=v_annual_discount+v_annual*v_promo.discount_value/100;
    else v_annual_discount:=v_annual_discount+least(v_annual,v_promo.discount_value); end if;
   else
    if v_promo.discount_type='percent' then
     v_monthly_discount:=v_monthly_discount+v_monthly*v_promo.discount_value/100;
     v_annual_discount:=v_annual_discount+v_annual*v_promo.discount_value/100;
    else
     v_monthly_discount:=v_monthly_discount+least(v_monthly,v_promo.discount_value);
     v_annual_discount:=v_annual_discount+least(v_annual,v_promo.discount_value);
    end if;
   end if;
   v_names:=array_append(v_names,v_promo.name);
  end loop;
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan.plan_id,'plan_label',v_plan.plan_label,
   'included_branches',v_plan.included_branches,
   'additional_branch_price_usd',round(v_monthly,2),
   'annual_discount_percent',v_plan.annual_discount_percent,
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
revoke all on function public.get_public_branch_pricing() from public;
grant execute on function public.get_public_branch_pricing() to anon,authenticated;
