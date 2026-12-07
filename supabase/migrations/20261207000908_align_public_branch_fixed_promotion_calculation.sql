-- Mirror branch payment quotes exactly: branch promotions reduce the monthly
-- branch rate first, then annual billing applies the plan's annual discount.
create or replace function public.get_public_branch_pricing()
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare
 v_plan public.branch_plan_pricing%rowtype; v_promo public.branch_promotions%rowtype;
 v_monthly numeric(12,2); v_monthly_discount numeric(12,2);
 v_annual_monthly_discount numeric(12,2); v_annual_base numeric(12,2);
 v_names text[]; v_result jsonb:='[]'::jsonb; v_promo_amount numeric(12,2);
begin
 for v_plan in select * from public.branch_plan_pricing where enabled order by plan_price_usd
 loop
  v_monthly:=v_plan.additional_branch_price_usd;
  v_annual_base:=round(v_monthly*12*(1-v_plan.annual_discount_percent/100),2);
  v_monthly_discount:=0; v_annual_monthly_discount:=0; v_names:=array[]::text[];
  for v_promo in select * from public.branch_promotions
   where active and applies_to in ('branches','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or v_plan.plan_id=any(plan_ids))
    and v_plan.included_branches+1>=minimum_branches
    and v_plan.included_branches+1>=minimum_memberships
   order by created_at desc
  loop
   if v_promo.discount_type='percent' then v_promo_amount:=v_monthly*v_promo.discount_value/100;
   else v_promo_amount:=least(v_monthly,v_promo.discount_value); end if;
   if v_promo.annual_only then
    v_annual_monthly_discount:=v_annual_monthly_discount+v_promo_amount;
   else
    v_monthly_discount:=v_monthly_discount+v_promo_amount;
    v_annual_monthly_discount:=v_annual_monthly_discount+v_promo_amount;
   end if;
   v_names:=array_append(v_names,v_promo.name);
  end loop;
  v_monthly_discount:=least(v_monthly_discount,v_monthly);
  v_annual_monthly_discount:=least(v_annual_monthly_discount,v_monthly);
  v_result:=v_result||jsonb_build_array(jsonb_build_object(
   'plan_id',v_plan.plan_id,'plan_label',v_plan.plan_label,
   'included_branches',v_plan.included_branches,
   'additional_branch_price_usd',round(v_monthly,2),
   'annual_discount_percent',v_plan.annual_discount_percent,
   'monthly_promotion_discount_usd',round(v_monthly_discount,2),
   'annual_promotion_discount_usd',round(v_annual_monthly_discount*12*(1-v_plan.annual_discount_percent/100),2),
   'monthly_total_usd',round(greatest(v_monthly-v_monthly_discount,0),2),
   'annual_total_usd',round(greatest(v_monthly-v_annual_monthly_discount,0)*12*(1-v_plan.annual_discount_percent/100),2),
   'promotion_names',to_jsonb(v_names)
  ));
 end loop;
 return v_result;
end;
$function$;
revoke all on function public.get_public_branch_pricing() from public;
grant execute on function public.get_public_branch_pricing() to anon,authenticated;
