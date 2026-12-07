CREATE OR REPLACE FUNCTION public.create_business_branch(p_primary_store_id text, p_branch_name text, p_branch_slug text, p_whatsapp_number text, p_store_address text DEFAULT ''::text, p_city text DEFAULT ''::text, p_region text DEFAULT ''::text, p_country_code text DEFAULT '+505'::text)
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
    where group_id=v_group_id and status in ('active','pending_payment');
  v_monthly_price := v_rule.additional_branch_price_usd;
  v_status := 'pending_payment';
  v_branch_store_id := p_branch_slug;
  v_branch_id := gen_random_uuid();

  insert into public.stores
  select (jsonb_populate_record(
    null::public.stores,
    to_jsonb(v_main) || jsonb_build_object(
      'id',v_branch_store_id,'slug',p_branch_slug,'store_name',trim(p_branch_name),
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
 v_group public.business_branch_groups%rowtype; v_bonus integer:=0;
begin
 select * into v_store from public.stores where id=p_primary_store_id;
 if not found then raise exception 'Tienda no encontrada.'; end if;
 if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
 v_plan_id:=coalesce(v_store.membership_plan_id,
  case when v_store.plan='free' then 'initial' when v_store.plan='pro' then 'gold'
   when v_store.plan='business' then 'business' when v_store.plan='enterprise' then 'corporate' else 'initial' end);
 select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
 if not found then raise exception 'No hay precios activos para este plan.'; end if;
 select * into v_group from public.business_branch_groups where primary_store_id=p_primary_store_id;
 if found and v_group.promotional_benefits_expires_at>now() then v_bonus:=coalesce(v_group.promotional_included_branches,0); end if;
 select plans.value into v_plan from public.platform_settings ps
 cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) plans(value)
 where ps.id='plans' and plans.value->>'id'=v_plan_id and coalesce((plans.value->>'enabled')::boolean,false) limit 1;
 if v_plan is null then raise exception 'El plan seleccionado no está disponible.'; end if;
 v_member_annual_percent:=coalesce((v_plan->>'annualDiscountPercent')::numeric,0);
 v_branch_annual_percent:=coalesce(v_rule.annual_discount_percent,0);
 if coalesce(p_branch_count,1)<1 or p_branch_count>v_rule.included_branches+v_bonus then
  return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,
   'max_branches',v_rule.included_branches+v_bonus,'included_branches',1,'branch_count',p_branch_count,
   'additional_branches',greatest(coalesce(p_branch_count,1)-1,0),
   'additional_branch_price_usd',v_rule.additional_branch_price_usd,
   'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),
   'total_usd',0,'can_add_branch',false,'limit_reached',true);
 end if;
 v_additional:=greatest(coalesce(p_branch_count,1)-1-v_bonus,0);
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
   and (not annual_only or p_annual) and p_branch_count+v_bonus>=minimum_branches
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
  'plan_price_usd',(v_plan->>'priceUsd')::numeric,'max_branches',v_rule.included_branches+v_bonus,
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
end; $function$
;