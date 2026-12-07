create or replace function public.get_business_branch_quote(
 p_primary_store_id text,p_branch_count integer default 1,p_annual boolean default false,p_membership_quantity integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
 v_store public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype; v_plan_id text;
 v_additional integer; v_memberships integer; v_base numeric(12,2); v_branches numeric(12,2);
 v_member_discount numeric(12,2):=0; v_branch_discount numeric(12,2):=0;
 v_total numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
 select * into v_store from public.stores where id=p_primary_store_id;
 if not found then raise exception 'Tienda no encontrada.'; end if;
 if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_store.membership_plan_id,case when v_store.plan='free' then 'initial' when v_store.plan='pro' then 'gold' when v_store.plan='business' then 'business' when v_store.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay precios activos para este plan.'; end if;
 if coalesce(p_branch_count,1)<1 or p_branch_count>v_rule.included_branches then
  return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
   'max_branches',v_rule.included_branches,'included_branches',1,'branch_count',p_branch_count,
   'additional_branches',greatest(coalesce(p_branch_count,1)-1,0),
   'additional_branch_price_usd',v_rule.additional_branch_price_usd,
   'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),
   'total_usd',0,'can_add_branch',false,'limit_reached',true);
 end if;
 v_additional:=greatest(coalesce(p_branch_count,1)-1,0);
 v_base:=v_rule.plan_price_usd*greatest(coalesce(p_membership_quantity,1),1);
 v_branches:=v_additional*v_rule.additional_branch_price_usd;
 select count(*) into v_memberships from public.stores
  where owner_uid=v_store.owner_uid and membership_status='active'
   and (business_group_id=v_store.business_group_id or id=p_primary_store_id);
 for v_promo in select * from public.branch_promotions
  where active and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids)) and (not annual_only or p_annual)
   and p_branch_count>=minimum_branches
   and greatest(coalesce(p_membership_quantity,1),v_memberships)>=minimum_memberships
   and applies_to in ('both','membership','branches') order by created_at desc
 loop
  if v_promo.applies_to in ('membership','both') then
   if v_promo.discount_type='percent' then v_member_discount:=v_member_discount+v_base*v_promo.discount_value/100;
   else v_member_discount:=v_member_discount+least(v_base,v_promo.discount_value); end if;
  end if;
  if v_promo.applies_to in ('branches','both') then
   if v_promo.discount_type='percent' then v_branch_discount:=v_branch_discount+v_branches*v_promo.discount_value/100;
   else v_branch_discount:=v_branch_discount+least(v_branches,v_promo.discount_value); end if;
  end if;
 end loop;
 v_member_discount:=least(v_member_discount,v_base); v_branch_discount:=least(v_branch_discount,v_branches);
 v_total:=greatest(v_base-v_member_discount+v_branches-v_branch_discount,0);
 if p_annual then v_total:=round(v_total*12*(1-v_rule.annual_discount_percent/100),2); end if;
 return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
  'plan_price_usd',v_rule.plan_price_usd,'max_branches',v_rule.included_branches,
  'included_branches',1,'branch_count',p_branch_count,'additional_branches',v_additional,
  'additional_branch_price_usd',v_rule.additional_branch_price_usd,
  'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),
  'membership_count',v_memberships,'membership_subtotal_usd',v_base,
  'branches_subtotal_usd',v_branches,'promotion_discount_usd',round(v_member_discount+v_branch_discount,2),
  'annual',p_annual,'annual_discount_percent',v_rule.annual_discount_percent,
  'total_usd',v_total,'can_add_branch',true,'limit_reached',false);
end;
$$;