-- Correct branch maximums, separately priced additional branches, and independent promotion thresholds.
-- Existing payment methods remain sourced from platform_settings.payment_methods.
create or replace function public.consume_paid_branch_addon_before_activation()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
  v_rule public.branch_plan_pricing%rowtype;
  v_count integer;
begin
  if new.is_primary then return new; end if;
  select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
  if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
  select count(*) into v_count from public.business_branches
    where primary_store_id=new.primary_store_id and status in ('active','pending_payment','suspended');
  if v_count > v_rule.included_branches then
    raise exception 'Tu plan permite un máximo de % sucursales. Actualiza tu plan para agregar otra.',v_rule.included_branches;
  end if;
  update public.business_branches set monthly_price_usd=v_rule.additional_branch_price_usd,
    status=case when status in ('cancelled','suspended') then status else 'pending_payment' end,
    updated_at=now() where id=new.id;
  update public.stores set status='pending_approval',published=false,updated_at=now()
    where id=new.branch_store_id;
  update public.store_settings set is_public=false,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=false,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=false,updated_at=now() where store_id=new.branch_store_id;
  return new;
end;
$$;

create or replace function public.get_business_branch_addon_quote(p_primary_store_id text,p_duration_months integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  v_uid uuid:=auth.uid(); v_main public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype;
  v_plan_id text; v_branch_count integer; v_memberships integer; v_monthly numeric(12,2);
  v_discount numeric(12,2):=0; v_total numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  select * into v_main from public.stores where id=p_primary_store_id and parent_store_id is null
    and coalesce(is_business_branch,false)=false;
  if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
    raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501';
  end if;
  v_plan_id:=coalesce(v_main.membership_plan_id,
    case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold'
    when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
  if not found then raise exception 'No hay una tarifa activa para este plan.'; end if;
  select count(*) into v_branch_count from public.business_branches
    where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
  v_branch_count:=greatest(v_branch_count,1);
  if v_branch_count>=v_rule.included_branches then
    raise exception 'Tu plan permite un máximo de % sucursales.',v_rule.included_branches;
  end if;
  select count(*) into v_memberships from public.stores
    where owner_uid=v_main.owner_uid and membership_status='active'
      and coalesce(membership_plan_id,v_plan_id)=v_plan_id
      and (business_group_id=v_main.business_group_id or id=p_primary_store_id);
  v_monthly:=v_rule.additional_branch_price_usd;
  for v_promo in select * from public.branch_promotions
    where active and applies_to in ('branches','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_branch_count+1>=minimum_branches and v_memberships>=minimum_memberships
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
  end loop;
  v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
  v_total:=case when p_duration_months=12
    then round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2) else round(v_monthly,2) end;
  return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
    'max_branches',v_rule.included_branches,'branch_count',v_branch_count+1,
    'additional_branch_price_usd',v_rule.additional_branch_price_usd,
    'monthly_base_usd',v_rule.additional_branch_price_usd,
    'monthly_promotion_discount_usd',round(v_discount,2),
    'monthly_after_promotion_usd',round(v_monthly,2),'duration_months',p_duration_months,
    'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
    'membership_count',v_memberships,'total_usd',v_total,'requires_payment',true);
end;
$$;

create or replace function public.get_business_branch_quote(
 p_primary_store_id text,p_branch_count integer default 1,p_annual boolean default false,p_membership_quantity integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
 v_store public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype; v_plan_id text;
 v_existing integer; v_additional integer; v_memberships integer;
 v_base numeric(12,2); v_branches numeric(12,2); v_member_discount numeric(12,2):=0;
 v_branch_discount numeric(12,2):=0; v_total numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
 select * into v_store from public.stores where id=p_primary_store_id;
 if not found then raise exception 'Tienda no encontrada.'; end if;
 if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_store.membership_plan_id,case when v_store.plan='free' then 'initial' when v_store.plan='pro' then 'gold' when v_store.plan='business' then 'business' when v_store.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay precios activos para este plan.'; end if;
 if coalesce(p_branch_count,1)<1 or p_branch_count>v_rule.included_branches then
   raise exception 'El plan % permite un máximo de % sucursales.',v_rule.plan_label,v_rule.included_branches;
 end if;
 select count(*) into v_existing from public.business_branches where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
 v_existing:=greatest(v_existing,1);
 v_additional:=greatest(coalesce(p_branch_count,1)-1,0);
 v_base:=v_rule.plan_price_usd*greatest(coalesce(p_membership_quantity,1),1);
 v_branches:=v_additional*v_rule.additional_branch_price_usd;
 select count(*) into v_memberships from public.stores
   where owner_uid=v_store.owner_uid and membership_status='active'
     and coalesce(membership_plan_id,v_plan_id)=v_plan_id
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
  'annual',p_annual,'annual_discount_percent',v_rule.annual_discount_percent,'total_usd',v_total);
end;
$$;

create or replace function private.calculate_membership_payment_amount(p_store_id text,p_subscription_plan_id text,p_duration_months integer)
returns numeric language plpgsql security definer set search_path=''
as $$
declare
 v_uid uuid:=auth.uid(); v_store public.stores%rowtype; v_plan jsonb;
 v_price numeric(12,2); v_amount numeric(12,2); v_discount numeric(12,2):=0;
 v_branch_count integer; v_membership_count integer; v_promo public.branch_promotions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 select * into v_store from public.stores where id=p_store_id;
 if not found or (v_store.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
  raise exception 'No tienes permiso para cotizar esta membresía.' using errcode='42501'; end if;
 select plans.value into v_plan from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) plans(value)
 where ps.id='plans' and plans.value->>'id'=p_subscription_plan_id and coalesce((plans.value->>'enabled')::boolean,false) limit 1;
 if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
 v_price:=coalesce((v_plan->>'priceUsd')::numeric,0);
 if v_price<=0 then raise exception 'El precio del plan no es válido.'; end if;
 if p_duration_months=1 then v_amount:=round(v_price,2);
 elsif p_duration_months=12 then v_amount:=round(v_price*12*(1-coalesce((v_plan->>'annualDiscountPercent')::numeric,20)/100),2);
 else raise exception 'La duración debe ser mensual o anual.'; end if;
 select count(*) into v_branch_count from public.business_branches
  where primary_store_id=coalesce(v_store.primary_store_id,v_store.id) and status in ('active','pending_payment');
 v_branch_count:=greatest(v_branch_count,1);
 select count(*) into v_membership_count from public.stores
  where owner_uid=v_store.owner_uid and membership_status='active'
   and (business_group_id=v_store.business_group_id or id=v_store.id);
 v_membership_count:=greatest(v_membership_count,1);
 for v_promo in select * from public.branch_promotions
  where active and applies_to in ('membership','both')
   and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or p_subscription_plan_id=any(plan_ids))
   and (not annual_only or p_duration_months=12)
   and v_branch_count>=minimum_branches and v_membership_count>=minimum_memberships
  order by created_at desc
 loop
  if v_promo.discount_type='percent' then v_discount:=v_discount+v_amount*v_promo.discount_value/100;
  else v_discount:=v_discount+least(v_amount,v_promo.discount_value); end if;
 end loop;
 return round(greatest(v_amount-least(v_discount,v_amount),0),2);
end;
$$;

-- Preserve the configured payment-method flow; only correct the branch charge and promotion eligibility.
create or replace function public.get_business_branch_payment_quote(p_branch_id uuid,p_duration_months integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
 v_uid uuid:=auth.uid(); v_branch public.business_branches%rowtype; v_rule public.branch_plan_pricing%rowtype;
 v_count integer; v_memberships integer; v_monthly numeric(12,2); v_discount numeric(12,2):=0;
 v_amount numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid;
 if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
 if not found then raise exception 'Tarifa de sucursal no disponible.'; end if;
 select count(*) into v_count from public.business_branches where primary_store_id=v_branch.primary_store_id and status in ('active','pending_payment');
 select count(*) into v_memberships from public.stores s join public.stores m on m.id=v_branch.primary_store_id
  where s.owner_uid=v_branch.owner_uid and s.membership_status='active'
   and (s.business_group_id=m.business_group_id or s.id=m.id);
 v_monthly:=v_rule.additional_branch_price_usd;
 for v_promo in select * from public.branch_promotions
  where active and applies_to in ('branches','both')
   and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
   and (cardinality(plan_ids)=0 or v_branch.plan_id=any(plan_ids))
   and (not annual_only or p_duration_months=12)
   and v_count>=minimum_branches and v_memberships>=minimum_memberships
  order by created_at desc
 loop
  if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
  else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
 end loop;
 v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
 v_amount:=case when p_duration_months=12 then round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2) else round(v_monthly,2) end;
 return jsonb_build_object('branch_id',v_branch.id,'plan_id',v_branch.plan_id,
  'monthly_base_usd',v_rule.additional_branch_price_usd,'monthly_promotion_discount_usd',round(v_discount,2),
  'monthly_after_promotion_usd',round(v_monthly,2),'duration_months',p_duration_months,
  'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
  'total_usd',v_amount,'branch_count',v_count,'membership_count',v_memberships);
end;
$$;

create or replace function public.submit_business_branch_payment_request(
 p_branch_id uuid,p_receipt_image_url text,p_reference_number text default '',p_payment_method_id text default '',p_duration_months integer default 1)
returns uuid language plpgsql security definer set search_path=''
as $$
declare
 v_uid uuid:=auth.uid(); v_branch public.business_branches%rowtype; v_rule public.branch_plan_pricing%rowtype;
 v_method jsonb; v_quote jsonb; v_amount numeric(12,2); v_id uuid;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
 if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
 if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
 select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid for update;
 if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
 if v_branch.status not in ('pending_payment','active') then raise exception 'La sucursal no está disponible para pago.'; end if;
 if exists(select 1 from public.business_branch_payment_requests where branch_id=p_branch_id and status='pending') then
  raise exception 'Ya existe una solicitud de pago pendiente para esta sucursal.'; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
 if not found then raise exception 'No existe una tarifa activa para este plan.'; end if;
 select methods.value into v_method from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) methods(value)
 where ps.id='plans' and methods.value->>'id'=p_payment_method_id
  and coalesce((methods.value->>'enabled')::boolean,false)=true
  and coalesce((methods.value->>'subscriptions')::boolean,false)=true limit 1;
 if v_method is null then raise exception 'El método de pago no está disponible para membresías.'; end if;
 v_quote:=public.get_business_branch_payment_quote(p_branch_id,p_duration_months);
 v_amount:=(v_quote->>'total_usd')::numeric;
 if v_amount<=0 then raise exception 'El importe de esta sucursal no es válido.'; end if;
 insert into public.business_branch_payment_requests(branch_id,owner_uid,amount_usd,duration_months,
  payment_method_id,payment_method_name,receipt_image_url,reference_number)
 values(p_branch_id,v_uid,v_amount,p_duration_months,p_payment_method_id,
  coalesce(v_method->>'name','Método de pago'),left(trim(p_receipt_image_url),1000),left(coalesce(trim(p_reference_number),''),120))
 returning id into v_id;
 return v_id;
end;
$$;
