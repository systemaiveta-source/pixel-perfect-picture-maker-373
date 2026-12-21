-- Purchase and approval for standalone catalog-capacity and tool add-ons.
-- These requests never renew or change the store's subscription.
alter table public.payment_requests drop constraint if exists payment_requests_request_type_check;
alter table public.payment_requests add constraint payment_requests_request_type_check
  check (request_type = any (array['subscription','verification','catalog_addon','tool_addon']::text[]));

alter table public.store_catalog_entitlements
  add column if not exists purchased_product_capacity integer not null default 0,
  add column if not exists tool_addons jsonb not null default '{}'::jsonb;

-- Record the exact deployment instant so stores created before release are
-- grandfathered even if their next payment is approved after this migration.
create table if not exists private.modular_billing_release (
  id boolean primary key default true check (id = true),
  activated_at timestamptz not null default now()
);
insert into private.modular_billing_release(id,activated_at)
values(true,now()) on conflict(id) do nothing;
revoke all on private.modular_billing_release from public,anon,authenticated;

-- Seed the new configurable defaults while preserving existing prices and all
-- unrelated administrator settings. Legacy customers remain grandfathered below.
with merged as (
  select ps.id,
    coalesce((
      select jsonb_agg(
        case p.value->>'id'
          when 'initial' then p.value || jsonb_build_object(
            'label','Tienda','maxCatalogProducts',50,
            'tools',jsonb_build_object('store',true,'pos',false,'accounting',false,'multiStore',false,'advanced',false),
            'features',(coalesce(p.value->'features','[]'::jsonb) - 'POS incluido como beneficio de la membresía; sin suscripción POS separada')
              || jsonb_build_array('Tienda y catálogo público','50 productos publicados incluidos','Carrito y pedidos por WhatsApp'))
          when 'gold' then p.value || jsonb_build_object(
            'label','Tienda + POS','maxCatalogProducts',250,
            'tools',jsonb_build_object('store',true,'pos',true,'accounting',false,'multiStore',false,'advanced',false),
            'features',(coalesce(p.value->'features','[]'::jsonb) - 'POS incluido como beneficio de la membresía; sin suscripción POS separada')
              || jsonb_build_array('Tienda y catálogo público','250 productos publicados incluidos','Sistema POS'))
          when 'business' then p.value || jsonb_build_object(
            'label','Tienda + POS + Contabilidad','maxCatalogProducts',500,
            'tools',jsonb_build_object('store',true,'pos',true,'accounting',true,'multiStore',false,'advanced',false),
            'features',(coalesce(p.value->'features','[]'::jsonb) - 'POS incluido como beneficio de la membresía; sin suscripción POS separada')
              || jsonb_build_array('Tienda y catálogo público','500 productos publicados incluidos','Sistema POS','Sistema contable'))
          when 'corporate' then p.value || jsonb_build_object(
            'label','Empresarial completo','maxCatalogProducts',20000,
            'tools',jsonb_build_object('store',true,'pos',true,'accounting',true,'multiStore',true,'advanced',true),
            'features',(coalesce(p.value->'features','[]'::jsonb) - 'POS incluido como beneficio de la membresía; sin suscripción POS separada')
              || jsonb_build_array('Todas las herramientas','20,000 productos publicados incluidos','Multitiendas, POS y contabilidad avanzada'))
          else p.value
        end order by p.ordinality
      )
      from jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end)
        with ordinality as p(value,ordinality)
    ),'[]'::jsonb) as plans
  from public.platform_settings ps where ps.id='plans'
)
update public.platform_settings ps
set subscription_plans = merged.plans || case
    when exists(select 1 from jsonb_array_elements(merged.plans) item(value) where item.value->>'id'='multistore')
      then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object(
      'id','multistore','label','Multitiendas','durationMonths',1,'priceUsd',0,
      'annualDiscountPercent',20,'description','Varias tiendas con POS y contabilidad.',
      'features',jsonb_build_array('Catálogo de hasta 5,000 productos','Multitiendas','Sistema POS','Sistema contable'),
      'maxCatalogProducts',5000,
      'tools',jsonb_build_object('store',true,'pos',true,'accounting',true,'multiStore',true,'advanced',false),
      'plan','enterprise','enabled',false
    ))
  end,
  product_capacity_addons = case
    when jsonb_typeof(ps.product_capacity_addons)='array' and jsonb_array_length(ps.product_capacity_addons)>0
      then ps.product_capacity_addons
    else '[{"id":"products-50","quantity":50,"priceUsd":0},{"id":"products-100","quantity":100,"priceUsd":0},{"id":"products-150","quantity":150,"priceUsd":0},{"id":"products-250","quantity":250,"priceUsd":0},{"id":"products-400","quantity":400,"priceUsd":0},{"id":"products-500","quantity":500,"priceUsd":0},{"id":"products-1000","quantity":1000,"priceUsd":0},{"id":"products-10000","quantity":10000,"priceUsd":0}]'::jsonb
  end,
  tool_addons = case
    when jsonb_typeof(ps.tool_addons)='array' and jsonb_array_length(ps.tool_addons)>0 then ps.tool_addons
    else '[{"id":"pos","label":"Sistema POS","priceUsd":0},{"id":"accounting","label":"Sistema contable","priceUsd":0},{"id":"multiStore","label":"Multitiendas","priceUsd":0},{"id":"advanced","label":"Herramientas avanzadas","priceUsd":0}]'::jsonb
  end,
  updated_at=now()
from merged where ps.id=merged.id;

create or replace function public.submit_store_catalog_addon_payment(
  p_store_id text, p_addon_type text, p_addon_id text, p_receipt_image_url text,
  p_reference_number text default '', p_payment_method_id text default ''
)
returns public.payment_requests
language plpgsql security definer set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid(); v_store public.stores%rowtype; v_method jsonb;
  v_addon jsonb; v_request public.payment_requests%rowtype; v_settings public.platform_settings%rowtype;
  v_amount numeric(12,2); v_quantity integer := 0; v_label text; v_request_type text;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if coalesce(p_addon_type,'') not in ('products','tool') then raise exception 'Tipo de complemento no válido.'; end if;
  if coalesce(trim(p_receipt_image_url),'') = '' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_store from public.stores where id=p_store_id and owner_uid=v_uid for update;
  if not found then raise exception 'La tienda no existe o no pertenece a tu cuenta.' using errcode='42501'; end if;
  select * into v_settings from public.platform_settings where id='plans';
  if not found then raise exception 'La configuración de pagos no está disponible.'; end if;
  select item.value into v_method
  from jsonb_array_elements(case when jsonb_typeof(v_settings.payment_methods)='array' then v_settings.payment_methods else '[]'::jsonb end) item(value)
  where item.value->>'id'=p_payment_method_id
    and coalesce((item.value->>'enabled')::boolean,false)
    and coalesce((item.value->>'subscriptions')::boolean,false) limit 1;
  if v_method is null then raise exception 'El método de pago no acepta este complemento.'; end if;
  if p_addon_type='products' then
    select item.value into v_addon from jsonb_array_elements(case when jsonb_typeof(v_settings.product_capacity_addons)='array' then v_settings.product_capacity_addons else '[]'::jsonb end) item(value)
    where item.value->>'id'=p_addon_id limit 1;
    v_quantity := coalesce((v_addon->>'quantity')::integer,0); v_request_type := 'catalog_addon';
  else
    select item.value into v_addon from jsonb_array_elements(case when jsonb_typeof(v_settings.tool_addons)='array' then v_settings.tool_addons else '[]'::jsonb end) item(value)
    where item.value->>'id'=p_addon_id limit 1;
    v_request_type := 'tool_addon';
  end if;
  if v_addon is null then raise exception 'El complemento seleccionado ya no está disponible.'; end if;
  v_amount := coalesce((v_addon->>'priceUsd')::numeric,0);
  v_label := coalesce(nullif(v_addon->>'label',''),p_addon_id);
  if v_amount<=0 then raise exception 'El administrador todavía no ha configurado el precio de este complemento.'; end if;
  if p_addon_type='products' and v_quantity<=0 then raise exception 'La capacidad adicional no es válida.'; end if;
  if exists(select 1 from public.payment_requests where store_id=p_store_id and request_type=v_request_type and subscription_plan_id=p_addon_id and status='pending') then
    raise exception 'Ya existe una solicitud pendiente para este complemento.';
  end if;
  insert into public.payment_requests(
    uid,owner_name,owner_email,whatsapp_number,store_id,store_name,plan,amount_usd,
    bank_name,bank_account,reference_number,receipt_image_url,status,duration_months,
    request_type,payment_method_id,payment_method_name,payment_checkout_url,subscription_plan_id,promotion_snapshot
  ) values (
    v_uid,left(coalesce((select owner_name from public.profiles where uid=v_uid),''),160),
    left(coalesce((select email from public.profiles where uid=v_uid),''),240),left(coalesce(v_store.whatsapp_number,''),80),
    p_store_id,v_store.store_name,v_store.plan,v_amount,left(coalesce(v_method->>'name',''),120),
    left(coalesce(v_method->>'details',''),240),left(coalesce(p_reference_number,''),120),
    left(p_receipt_image_url,1000),'pending',1,v_request_type,p_payment_method_id,
    left(coalesce(v_method->>'name',''),120),left(coalesce(v_method->>'checkoutUrl',''),500),
    p_addon_id,jsonb_build_object('addon_type',p_addon_type,'addon_id',p_addon_id,'quantity',v_quantity,'label',v_label)
  ) returning * into v_request;
  return v_request;
end;
$function$;

revoke all on function public.submit_store_catalog_addon_payment(text,text,text,text,text,text) from public,anon;
grant execute on function public.submit_store_catalog_addon_payment(text,text,text,text,text,text) to authenticated;

create or replace function public.admin_approve_catalog_addon_payment(p_request_id uuid)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_req public.payment_requests%rowtype; v_store public.stores%rowtype;
  v_qty integer; v_addon_id text; v_addon_type text; v_plan jsonb; v_tools jsonb; v_count integer; v_plan_limit integer;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  select * into v_req from public.payment_requests where id=p_request_id for update;
  if not found then raise exception 'Solicitud no encontrada.' using errcode='P0002'; end if;
  if v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada.'; end if;
  if v_req.request_type not in ('catalog_addon','tool_addon') then raise exception 'Esta solicitud no corresponde a un complemento.'; end if;
  select * into v_store from public.stores where id=v_req.store_id for update;
  if not found then raise exception 'Tienda no encontrada.'; end if;
  if not exists(select 1 from public.store_catalog_entitlements e where e.store_id=v_req.store_id) then
    raise exception 'Primero debes contratar o cambiar a un plan modular para comprar complementos.';
  end if;
  v_addon_type := v_req.promotion_snapshot->>'addon_type';
  v_addon_id := coalesce(v_req.promotion_snapshot->>'addon_id',v_req.subscription_plan_id);
  v_qty := greatest(coalesce((v_req.promotion_snapshot->>'quantity')::integer,0),0);
  select item.value into v_plan from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) item(value)
  where ps.id='plans' and item.value->>'id'=v_store.membership_plan_id limit 1;
  v_tools := coalesce(v_plan->'tools','{}'::jsonb);
  v_plan_limit := greatest(1,coalesce(nullif(v_plan->>'maxCatalogProducts','')::integer,2147483647));
  if v_addon_type='products' and (v_req.request_type<>'catalog_addon' or v_qty<=0) then raise exception 'La capacidad del complemento no es válida.';
  elsif v_addon_type='tool' and v_req.request_type<>'tool_addon' then raise exception 'El tipo de herramienta no es válido.';
  elsif coalesce(v_addon_type,'') not in ('products','tool') then raise exception 'El tipo de complemento no es válido.'; end if;

  if v_addon_type='products' then
    select count(distinct coalesce(p.primary_product_id,p.id))::integer into v_count
    from public.products p
    where p.is_public=true and p.store_id in (
      select v_req.store_id
      union select b.branch_store_id from public.business_branches b
        where b.primary_store_id=v_req.store_id and b.status<>'cancelled'
    );
    insert into public.store_catalog_entitlements(store_id,subscription_plan_id,max_public_products,grandfathered_products,tools,purchased_product_capacity,updated_at)
    values(v_req.store_id,coalesce(v_store.membership_plan_id,'legacy'),v_count+v_qty,v_count,v_tools,v_qty,now())
    on conflict(store_id) do update set
      max_public_products=least(2147483647::bigint,greatest(public.store_catalog_entitlements.max_public_products::bigint,public.store_catalog_entitlements.grandfathered_products::bigint)+v_qty::bigint)::integer,
      purchased_product_capacity=public.store_catalog_entitlements.purchased_product_capacity+v_qty,updated_at=now();
  else
    select count(*)::integer into v_count from public.products where store_id=v_req.store_id and is_public=true;
    insert into public.store_catalog_entitlements(store_id,subscription_plan_id,max_public_products,grandfathered_products,tools,tool_addons,updated_at)
    values(v_req.store_id,coalesce(v_store.membership_plan_id,'legacy'),greatest(v_count,v_plan_limit),v_count,
      jsonb_set(v_tools,array[v_addon_id],'true'::jsonb,true),jsonb_build_object(v_addon_id,true),now())
    on conflict(store_id) do update set
      tools=jsonb_set(public.store_catalog_entitlements.tools,array[v_addon_id],'true'::jsonb,true),
      tool_addons=jsonb_set(public.store_catalog_entitlements.tool_addons,array[v_addon_id],'true'::jsonb,true),updated_at=now();
  end if;
  update public.payment_requests set status='approved',
    admin_note='Pago verificado; complemento activado sin modificar la membresía.',updated_at=now()
  where id=p_request_id;
  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_CATALOG_ADDON_PAYMENT','payment_request',p_request_id::text,
    format('Complemento %s aprobado para /tienda/%s; membresía y vencimiento sin cambios.',v_addon_id,v_req.store_id));
end;
$function$;

revoke all on function public.admin_approve_catalog_addon_payment(uuid) from public,anon;
grant execute on function public.admin_approve_catalog_addon_payment(uuid) to authenticated;

-- Preserve independently purchased capacity and tools when the customer later renews
-- or changes subscription plans.
create or replace function private.sync_store_catalog_entitlement_from_approved_payment()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_plan jsonb; v_limit integer; v_count integer;
  v_existing_capacity integer := 0; v_existing_tools jsonb := '{}'::jsonb;
  v_existing_tool_addons jsonb := '{}'::jsonb;
  v_store public.stores%rowtype;
  v_modular_started_at timestamptz;
begin
  if new.status <> 'approved' or new.request_type <> 'subscription'
     or old.status is not distinct from new.status
     or coalesce(new.subscription_plan_id,'')='' then return new; end if;

  select * into v_store from public.stores where id=new.store_id for update;
  if not found then return new; end if;
  select activated_at into v_modular_started_at from private.modular_billing_release where id=true;
  -- Existing customers renewing the same legacy plan retain all prior tools and
  -- unlimited catalog access. A plan change or a store created after this release
  -- explicitly opts into the modular entitlements.
  if not exists(select 1 from public.store_catalog_entitlements e where e.store_id=new.store_id)
     and v_store.created_at < coalesce(v_modular_started_at,now())
     and (v_store.membership_plan_id is not distinct from new.subscription_plan_id
       or (v_store.membership_plan_id is null and v_store.plan is not distinct from new.plan)) then
    return new;
  end if;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) item(value)
  where ps.id='plans' and item.value->>'id'=new.subscription_plan_id limit 1;
  v_limit := greatest(1,coalesce(nullif(v_plan->>'maxCatalogProducts','')::integer,2147483647));

  select count(distinct coalesce(p.primary_product_id,p.id))::integer into v_count
  from public.products p
  where p.is_public=true and p.store_id in (
    select new.store_id
    union select b.branch_store_id from public.business_branches b
      where b.primary_store_id=new.store_id and b.status<>'cancelled'
  );
  select coalesce(e.purchased_product_capacity,0),coalesce(e.tool_addons,'{}'::jsonb)
    into v_existing_capacity,v_existing_tool_addons
  from public.store_catalog_entitlements e where e.store_id=new.store_id;
  v_existing_capacity := coalesce(v_existing_capacity,0);
  v_existing_tool_addons := coalesce(v_existing_tool_addons,'{}'::jsonb);

  update public.stores set membership_plan_id=new.subscription_plan_id,updated_at=now() where id=new.store_id;

  insert into public.store_catalog_entitlements(
    store_id,subscription_plan_id,max_public_products,grandfathered_products,tools,
    purchased_product_capacity,tool_addons,updated_at
  ) values (
    new.store_id,new.subscription_plan_id,
    least(2147483647,v_limit+v_existing_capacity),v_count,
    coalesce(v_plan->'tools','{}'::jsonb) || v_existing_tool_addons,
    v_existing_capacity,v_existing_tool_addons,now()
  )
  on conflict(store_id) do update set
    subscription_plan_id=excluded.subscription_plan_id,
    max_public_products=least(2147483647,excluded.max_public_products),
    grandfathered_products=greatest(public.store_catalog_entitlements.grandfathered_products,excluded.grandfathered_products),
    tools=coalesce(v_plan->'tools','{}'::jsonb) || public.store_catalog_entitlements.tool_addons,
    purchased_product_capacity=public.store_catalog_entitlements.purchased_product_capacity,
    tool_addons=public.store_catalog_entitlements.tool_addons,
    updated_at=now();
  return new;
end;
$function$;

drop trigger if exists sync_store_catalog_entitlement_after_payment on public.payment_requests;
create trigger sync_store_catalog_entitlement_after_payment
after update of status on public.payment_requests
for each row execute function private.sync_store_catalog_entitlement_from_approved_payment();

-- Read-only entitlement accessor for the owning merchant and platform administrators.
create or replace function public.get_store_module_entitlements(p_store_id text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_store public.stores%rowtype; v_access_store public.stores%rowtype;
  v_entitlement_store_id text; v_plan jsonb; v_tools jsonb;
  v_limit integer; v_grandfathered integer;
begin
  select * into v_store from public.stores where id=p_store_id;
  if not found then raise exception 'Tienda no encontrada.' using errcode='P0002'; end if;
  if auth.uid() is null or (v_store.owner_uid<>auth.uid()
    and not coalesce(private.is_platform_admin(),false)
    and not exists(select 1 from public.store_user_role_assignments a where a.store_id=p_store_id and a.user_id=auth.uid() and a.is_active)) then
    raise exception 'No tienes permiso para consultar estas herramientas.' using errcode='42501';
  end if;

  v_entitlement_store_id := coalesce(v_store.primary_store_id,v_store.id);
  select * into v_access_store from public.stores where id=v_entitlement_store_id;
  if not found then v_access_store := v_store; v_entitlement_store_id := v_store.id; end if;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) item(value)
  where ps.id='plans' and item.value->>'id'=v_access_store.membership_plan_id limit 1;

  select e.tools,greatest(e.max_public_products,e.grandfathered_products),e.grandfathered_products
    into v_tools,v_limit,v_grandfathered
  from public.store_catalog_entitlements e where e.store_id=v_entitlement_store_id;

  -- No entitlement row means the store predates modular billing. Preserve all
  -- existing capabilities and its unlimited catalog until the owner opts in.
  if not found then
    v_tools := '{"pos":true,"accounting":true,"multiStore":true,"advanced":true,"store":true}'::jsonb;
    v_limit := 2147483647; v_grandfathered := 0;
    return jsonb_build_object('tools',v_tools,'max_public_products',v_limit,
      'grandfathered_products',v_grandfathered,'is_modular',false);
  end if;

  v_tools := coalesce(v_tools,v_plan->'tools','{}'::jsonb)
    || coalesce((select e.tool_addons from public.store_catalog_entitlements e where e.store_id=v_entitlement_store_id),'{}'::jsonb);
  v_limit := coalesce(v_limit,greatest(1,coalesce(nullif(v_plan->>'maxCatalogProducts','')::integer,2147483647)));
  v_grandfathered := coalesce(v_grandfathered,0);

  return jsonb_build_object('tools',coalesce(v_tools,'{}'::jsonb),
    'max_public_products',coalesce(v_limit,2147483647),
    'grandfathered_products',coalesce(v_grandfathered,0),'is_modular',true);
end;
$function$;

revoke all on function public.get_store_module_entitlements(text) from public,anon;
grant execute on function public.get_store_module_entitlements(text) to authenticated;


-- Keep internal inventory separate when activating catalog subscriptions.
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
 -- Preserve the pre-existing public catalog, then publish private inventory only
 -- while the newly purchased plan's public-product quota has room.
 if exists(select 1 from public.store_catalog_entitlements e where e.store_id=v_req.store_id) then
   update public.products p
   set is_public=true,updated_at=now()
   where p.store_id=v_req.store_id and p.is_public=false
     and p.id in (
       select candidate.id from public.products candidate
       where candidate.store_id=v_req.store_id and candidate.is_public=false
       order by candidate.created_at,candidate.id
       limit greatest(0,(
         select greatest(e.max_public_products,e.grandfathered_products)
           - (select count(distinct coalesce(already_public.primary_product_id,already_public.id))::integer
            from public.products already_public
            where already_public.is_public=true and already_public.store_id in (
              select v_req.store_id
              union select b.branch_store_id from public.business_branches b
                where b.primary_store_id=v_req.store_id and b.status<>'cancelled'
            ))
         from public.store_catalog_entitlements e where e.store_id=v_req.store_id
       ))
     );
 else
   -- Legacy stores without a new entitlement retain their previous activation behavior.
   update public.products set is_public=true,updated_at=now() where store_id=v_req.store_id;
 end if;
 if (v_req.promotion_applied and v_req.promotion_snapshot<>'{}'::jsonb) or coalesce(v_req.purchased_branch_slots,0)>0 then
  select * into v_store from public.stores where id=v_req.store_id for update;
  v_plan_id:=coalesce(v_store.membership_plan_id,v_req.subscription_plan_id);
  select id into v_group_id from public.business_branch_groups where primary_store_id=v_req.store_id for update;
  if v_group_id is null then
   insert into public.business_branch_groups(owner_uid,primary_store_id,promotional_included_branches,promotional_branch_discount_type,promotional_branch_discount_value,promotional_branch_annual_only,promotional_benefits_expires_at,purchased_branch_slots_total,purchased_branch_slots_remaining,purchased_branch_slots_expires_at,purchased_branch_monthly_price_usd,promotional_branch_slots_remaining,branch_slot_entitlements_managed)
   values(v_req.uid,v_req.store_id,v_req.bonus_branches,nullif(v_req.promotion_snapshot->>'branch_discount_type',''),nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,false),v_expires_at,coalesce(v_req.purchased_branch_slots,0),coalesce(v_req.purchased_branch_slots,0),v_expires_at,coalesce(nullif(v_req.promotion_snapshot->>'branch_unit_monthly_price_usd','')::numeric,0),v_req.bonus_branches,true) returning id into v_group_id;
   update public.stores set business_group_id=v_group_id,membership_plan_id=v_plan_id where id=v_req.store_id;
  else
   update public.business_branch_groups set promotional_included_branches=promotional_included_branches+v_req.bonus_branches,
    promotional_branch_slots_remaining=promotional_branch_slots_remaining+v_req.bonus_branches,
    promotional_branch_discount_type=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_type',''),promotional_branch_discount_type),
    promotional_branch_discount_value=coalesce(nullif(v_req.promotion_snapshot->>'branch_discount_value','')::numeric,promotional_branch_discount_value),
    promotional_branch_annual_only=coalesce((v_req.promotion_snapshot->>'branch_annual_only')::boolean,promotional_branch_annual_only),
    promotional_benefits_expires_at=v_expires_at,purchased_branch_slots_total=purchased_branch_slots_total+coalesce(v_req.purchased_branch_slots,0),
    purchased_branch_slots_remaining=purchased_branch_slots_remaining+coalesce(v_req.purchased_branch_slots,0),purchased_branch_slots_expires_at=v_expires_at,
    purchased_branch_monthly_price_usd=case when v_req.purchased_branch_slots>0 then coalesce(nullif(v_req.promotion_snapshot->>'branch_unit_monthly_price_usd','')::numeric,purchased_branch_monthly_price_usd) else purchased_branch_monthly_price_usd end,
    branch_slot_entitlements_managed=true,updated_at=now() where id=v_group_id;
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


-- Enforce the primary store's published-product quota across its branch group.
-- Branch copies linked by primary_product_id count as one catalog item.
create or replace function private.enforce_store_catalog_product_quota()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_limit integer; v_existing integer; v_store_id text; v_exclude_id text;
  v_product_identity text;
begin
  if not coalesce(new.is_public,false) then return new; end if;

  select b.primary_store_id into v_store_id
  from public.business_branches b
  where b.branch_store_id=new.store_id and b.status<>'cancelled'
  order by b.is_primary desc limit 1;
  if v_store_id is null then
    select coalesce(s.primary_store_id,s.id) into v_store_id from public.stores s where s.id=new.store_id;
  end if;
  v_store_id := coalesce(v_store_id,new.store_id);

  if tg_op='UPDATE' then
    if old.is_public and old.store_id=new.store_id
       and old.primary_product_id is not distinct from new.primary_product_id then return new; end if;
    v_exclude_id := old.id;
  end if;

  select greatest(e.max_public_products,e.grandfathered_products) into v_limit
  from public.store_catalog_entitlements e where e.store_id=v_store_id;
  if v_limit is null then return new; end if;

  v_product_identity := coalesce(new.primary_product_id,new.id);
  -- Publishing another branch copy of an already-published product does not
  -- consume a second slot in the shared multistore catalog.
  if exists(
    select 1 from public.products p
    where p.is_public=true and p.id is distinct from v_exclude_id
      and coalesce(p.primary_product_id,p.id)=v_product_identity
      and p.store_id in (
        select v_store_id
        union select b.branch_store_id from public.business_branches b
          where b.primary_store_id=v_store_id and b.status<>'cancelled'
      )
  ) then return new; end if;

  select count(distinct coalesce(p.primary_product_id,p.id))::integer into v_existing
  from public.products p
  where p.is_public=true and p.id is distinct from v_exclude_id
    and p.store_id in (
      select v_store_id
      union select b.branch_store_id from public.business_branches b
        where b.primary_store_id=v_store_id and b.status<>'cancelled'
    );

  if v_existing>=v_limit then
    raise exception 'Tu plan permite publicar hasta % productos únicos en el catálogo de esta empresa. Amplía tu capacidad desde WhatsShop para agregar más.',v_limit
      using errcode='check_violation';
  end if;
  return new;
end;
$function$;

drop trigger if exists enforce_store_catalog_product_quota on public.products;
create trigger enforce_store_catalog_product_quota
before insert or update of is_public,store_id,primary_product_id on public.products
for each row execute function private.enforce_store_catalog_product_quota();
