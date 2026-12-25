create or replace function public.get_store_module_entitlements(p_store_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_store public.stores%rowtype;
  v_access_store public.stores%rowtype;
  v_entitlement_store_id text;
  v_plan jsonb;
  v_tools jsonb;
  v_limit integer;
  v_grandfathered integer := 0;
  v_tool_addons jsonb := '{}'::jsonb;
  v_modular_started_at timestamptz;
  v_has_entitlement boolean := false;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found then
    raise exception 'Tienda no encontrada.' using errcode = 'P0002';
  end if;

  if auth.uid() is null
    or (v_store.owner_uid <> auth.uid()
      and not coalesce(private.is_platform_admin(), false)
      and not exists (
        select 1 from public.store_user_role_assignments a
        where a.store_id = p_store_id
          and a.user_id = auth.uid()
          and a.is_active
      ))
  then
    raise exception 'No tienes permiso para consultar estas herramientas.' using errcode = '42501';
  end if;

  v_entitlement_store_id := coalesce(v_store.primary_store_id, v_store.id);
  select * into v_access_store from public.stores where id = v_entitlement_store_id;
  if not found then
    v_access_store := v_store;
    v_entitlement_store_id := v_store.id;
  end if;

  select activated_at into v_modular_started_at
  from private.modular_billing_release
  where id = true;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(ps.subscription_plans) = 'array'
      then ps.subscription_plans else '[]'::jsonb end
  ) item(value)
  where ps.id = 'plans'
    and item.value->>'id' = v_access_store.membership_plan_id
    and coalesce((item.value->>'enabled')::boolean, false)
  limit 1;

  select e.tools,
         greatest(e.max_public_products, e.grandfathered_products),
         e.grandfathered_products,
         coalesce(e.tool_addons, '{}'::jsonb)
  into v_tools, v_limit, v_grandfathered, v_tool_addons
  from public.store_catalog_entitlements e
  where e.store_id = v_entitlement_store_id;
  v_has_entitlement := found;

  if not v_has_entitlement
    and v_access_store.created_at < coalesce(v_modular_started_at, now())
  then
    -- Preserve capabilities for stores that genuinely predate modular billing.
    v_tools := '{"pos":true,"accounting":true,"multiStore":true,"advanced":true,"store":true}'::jsonb;
    v_limit := 2147483647;
    v_grandfathered := 0;
  elsif v_plan is null
    or v_access_store.membership_status <> 'active'
    or v_access_store.subscription_expires_at is null
    or v_access_store.subscription_expires_at <= now()
  then
    -- No active paid tier: do not expose modules or catalog quota from a stale
    -- disabled/removed plan, or from a promoter-created store awaiting approval.
    v_tools := '{"pos":false,"accounting":false,"multiStore":false,"advanced":false,"store":false}'::jsonb;
    v_limit := 0;
    v_grandfathered := 0;
    v_tool_addons := '{}'::jsonb;
  else
    -- Resolve only the actual active plan; missing entitlement rows never imply
    -- enterprise access. Add-ons remain additive only during a valid membership.
    v_tools := coalesce(
      nullif(v_tools, '{}'::jsonb),
      v_plan->'tools',
      '{"pos":false,"accounting":false,"multiStore":false,"advanced":false,"store":true}'::jsonb
    );
    if v_limit is null then
      v_limit := greatest(1, coalesce(nullif(v_plan->>'maxCatalogProducts', '')::integer, 2147483647));
    end if;
    v_grandfathered := coalesce(v_grandfathered, 0);
  end if;

  v_tools := coalesce(v_tools, '{}'::jsonb) || coalesce(v_tool_addons, '{}'::jsonb);

  return jsonb_build_object(
    'tools', v_tools,
    'max_public_products', coalesce(v_limit, 0),
    'grandfathered_products', coalesce(v_grandfathered, 0),
    'is_modular', v_has_entitlement or v_access_store.created_at >= coalesce(v_modular_started_at, now())
  );
end;
$function$;