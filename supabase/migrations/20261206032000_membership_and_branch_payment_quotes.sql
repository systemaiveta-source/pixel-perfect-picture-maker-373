create or replace function public.get_business_branch_payment_quote(p_branch_id uuid,p_duration_months integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_branch public.business_branches%rowtype;
  v_rule public.branch_plan_pricing%rowtype;
  v_count integer;
  v_monthly numeric(12,2);
  v_discount numeric(12,2):=0;
  v_amount numeric(12,2);
  v_promo public.branch_promotions%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid;
  if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
  select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
  if not found then raise exception 'Tarifa de sucursal no disponible.'; end if;
  select count(*) into v_count from public.business_branches
    where primary_store_id=v_branch.primary_store_id and status in ('active','pending_payment');
  v_monthly:=v_branch.monthly_price_usd;
  for v_promo in
    select * from public.branch_promotions
    where active and applies_to in ('branches','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_branch.plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_count>=minimum_branches and v_count>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
  end loop;
  v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
  v_amount:=case when p_duration_months=12 then round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2) else round(v_monthly,2) end;
  return jsonb_build_object(
    'branch_id',v_branch.id,'plan_id',v_branch.plan_id,'monthly_base_usd',v_branch.monthly_price_usd,
    'monthly_promotion_discount_usd',round(v_discount,2),'monthly_after_promotion_usd',round(v_monthly,2),
    'duration_months',p_duration_months,'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
    'total_usd',v_amount,'branch_count',v_count
  );
end;
$function$;

create or replace function public.get_membership_payment_quote(p_store_id text,p_subscription_plan_id text,p_duration_months integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_plan jsonb;
  v_base numeric(12,2);
  v_total numeric(12,2);
begin
  v_total:=private.calculate_membership_payment_amount(p_store_id,p_subscription_plan_id,p_duration_months);
  select plans.value into v_plan from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) as plans(value)
  where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id limit 1;
  if v_plan is null then raise exception 'Plan no encontrado.'; end if;
  v_base:=case when p_duration_months=12
    then round((v_plan->>'priceUsd')::numeric*12*(1-coalesce((v_plan->>'annualDiscountPercent')::numeric,20)/100),2)
    else round((v_plan->>'priceUsd')::numeric,2) end;
  return jsonb_build_object('plan_id',p_subscription_plan_id,'duration_months',p_duration_months,
    'base_amount_usd',v_base,'promotion_discount_usd',round(v_base-v_total,2),'total_usd',v_total);
end;
$function$;

revoke all on function public.get_business_branch_payment_quote(uuid,integer) from public,anon;
grant execute on function public.get_business_branch_payment_quote(uuid,integer) to authenticated;
revoke all on function public.get_membership_payment_quote(text,text,integer) from public,anon;
grant execute on function public.get_membership_payment_quote(text,text,integer) to authenticated;
