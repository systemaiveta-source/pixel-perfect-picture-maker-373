-- Purchase and approval for standalone catalog-capacity and tool add-ons.
-- These requests never renew or change the store's subscription.
alter table public.payment_requests drop constraint if exists payment_requests_request_type_check;
alter table public.payment_requests add constraint payment_requests_request_type_check
  check (request_type = any (array['subscription','verification','catalog_addon','tool_addon']::text[]));

alter table public.store_catalog_entitlements
  add column if not exists purchased_product_capacity integer not null default 0,
  add column if not exists tool_addons jsonb not null default '{}'::jsonb;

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
    select count(*)::integer into v_count from public.products where store_id=v_req.store_id;
    insert into public.store_catalog_entitlements(store_id,subscription_plan_id,max_public_products,grandfathered_products,tools,purchased_product_capacity,updated_at)
    values(v_req.store_id,coalesce(v_store.membership_plan_id,'legacy'),v_count+v_qty,v_count,v_tools,v_qty,now())
    on conflict(store_id) do update set
      max_public_products=least(2147483647::bigint,greatest(public.store_catalog_entitlements.max_public_products::bigint,public.store_catalog_entitlements.grandfathered_products::bigint)+v_qty::bigint)::integer,
      purchased_product_capacity=public.store_catalog_entitlements.purchased_product_capacity+v_qty,updated_at=now();
  else
    insert into public.store_catalog_entitlements(store_id,subscription_plan_id,max_public_products,grandfathered_products,tools,tool_addons,updated_at)
    values(v_req.store_id,coalesce(v_store.membership_plan_id,'legacy'),2147483647,0,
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
begin
  if new.status <> 'approved' or new.request_type <> 'subscription'
     or old.status is not distinct from new.status
     or coalesce(new.subscription_plan_id,'')='' then return new; end if;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) item(value)
  where ps.id='plans' and item.value->>'id'=new.subscription_plan_id limit 1;
  v_limit := greatest(1,coalesce(nullif(v_plan->>'maxCatalogProducts','')::integer,2147483647));

  select count(*)::integer into v_count from public.products p where p.store_id=new.store_id;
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
  v_store public.stores%rowtype; v_plan jsonb; v_tools jsonb;
  v_limit integer; v_grandfathered integer;
begin
  select * into v_store from public.stores where id=p_store_id;
  if not found then raise exception 'Tienda no encontrada.' using errcode='P0002'; end if;
  if auth.uid() is null or (v_store.owner_uid<>auth.uid()
    and not coalesce(private.is_platform_admin(),false)
    and not exists(select 1 from public.store_user_role_assignments a where a.store_id=p_store_id and a.user_id=auth.uid() and a.is_active)) then
    raise exception 'No tienes permiso para consultar estas herramientas.' using errcode='42501';
  end if;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.subscription_plans)='array' then ps.subscription_plans else '[]'::jsonb end) item(value)
  where ps.id='plans' and item.value->>'id'=v_store.membership_plan_id limit 1;

  select e.tools,greatest(e.max_public_products,e.grandfathered_products),e.grandfathered_products
    into v_tools,v_limit,v_grandfathered
  from public.store_catalog_entitlements e where e.store_id=p_store_id;

  -- Stores without a new plan ID are existing customers; preserve all prior modules.
  if v_store.membership_plan_id is null then
    v_tools := '{"pos":true,"accounting":true,"multiStore":true,"advanced":true,"store":true}'::jsonb;
    v_limit := 2147483647; v_grandfathered := 0;
  else
    v_tools := coalesce(v_tools,v_plan->'tools','{}'::jsonb) || coalesce((select e.tool_addons from public.store_catalog_entitlements e where e.store_id=p_store_id),'{}'::jsonb);
    v_limit := coalesce(v_limit,greatest(1,coalesce(nullif(v_plan->>'maxCatalogProducts','')::integer,2147483647)));
    v_grandfathered := coalesce(v_grandfathered,0);
  end if;

  return jsonb_build_object('tools',coalesce(v_tools,'{}'::jsonb),
    'max_public_products',coalesce(v_limit,2147483647),
    'grandfathered_products',coalesce(v_grandfathered,0));
end;
$function$;

revoke all on function public.get_store_module_entitlements(text) from public,anon;
grant execute on function public.get_store_module_entitlements(text) to authenticated;
