create or replace function public.admin_grant_store_membership_by_plan(
  p_store_id text,
  p_subscription_plan_id text,
  p_duration_months integer
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_store public.stores%rowtype;
  v_plan jsonb;
  v_plan_code text;
  v_expires_at timestamptz;
  v_max_public_products integer;
  v_existing_products integer;
  v_existing_grandfathered integer := 0;
  v_purchased_capacity integer := 0;
  v_tool_addons jsonb := '{}'::jsonb;
  v_tools jsonb;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if p_duration_months not in (1, 3, 6, 12) then
    raise exception 'La duración debe ser 1, 3, 6 o 12 meses' using errcode = '22023';
  end if;

  select *
    into v_store
  from public.stores
  where id = p_store_id
  for update;

  if not found then
    raise exception 'Tienda no encontrada' using errcode = 'P0002';
  end if;

  select item.value
    into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(ps.subscription_plans) = 'array' then ps.subscription_plans
      else '[]'::jsonb
    end
  ) item(value)
  where ps.id = 'plans'
    and item.value ->> 'id' = p_subscription_plan_id
    and coalesce((item.value ->> 'enabled')::boolean, false)
  limit 1;

  if v_plan is null then
    raise exception 'El plan seleccionado no existe o está desactivado.' using errcode = '22023';
  end if;

  v_plan_code := v_plan ->> 'plan';
  if v_plan_code not in ('free', 'pro', 'business', 'enterprise') then
    raise exception 'La configuración del plan no es válida.' using errcode = '22023';
  end if;

  v_max_public_products := greatest(
    1,
    coalesce(nullif(v_plan ->> 'maxCatalogProducts', '')::integer, 2147483647)
  );
  v_tools := coalesce(
    v_plan -> 'tools',
    jsonb_build_object(
      'store', true,
      'pos', v_plan_code in ('pro', 'business', 'enterprise'),
      'accounting', v_plan_code in ('business', 'enterprise'),
      'multiStore', v_plan_code = 'enterprise',
      'advanced', v_plan_code = 'enterprise'
    )
  );

  select
    coalesce(e.grandfathered_products, 0),
    coalesce(e.purchased_product_capacity, 0),
    coalesce(e.tool_addons, '{}'::jsonb)
  into
    v_existing_grandfathered,
    v_purchased_capacity,
    v_tool_addons
  from public.store_catalog_entitlements e
  where e.store_id = p_store_id
  for update;

  select count(*)::integer
    into v_existing_products
  from public.products
  where store_id = p_store_id;

  -- Existing catalog products are grandfathered into the new plan. Nothing
  -- is deleted, copied, hidden, or rewritten in products/inventory during an upgrade.
  v_existing_grandfathered := greatest(
    coalesce(v_existing_grandfathered, 0),
    coalesce(v_existing_products, 0)
  );

  v_expires_at := greatest(
    coalesce(v_store.subscription_expires_at, now()),
    now()
  ) + make_interval(months => p_duration_months);

  update public.stores
  set plan = v_plan_code,
      membership_plan_id = p_subscription_plan_id,
      subscription_expires_at = v_expires_at,
      is_trial = false,
      membership_status = 'active',
      membership_reason = null,
      membership_assigned_at = now(),
      membership_source = 'admin',
      updated_at = now()
  where id = p_store_id;

  update public.profiles
  set plan = v_plan_code,
      subscription_expires_at = v_expires_at,
      updated_at = now()
  where uid = v_store.owner_uid;

  insert into public.store_catalog_entitlements (
    store_id,
    subscription_plan_id,
    max_public_products,
    grandfathered_products,
    tools,
    purchased_product_capacity,
    tool_addons,
    updated_at
  )
  values (
    p_store_id,
    p_subscription_plan_id,
    v_max_public_products,
    v_existing_grandfathered,
    v_tools,
    coalesce(v_purchased_capacity, 0),
    coalesce(v_tool_addons, '{}'::jsonb),
    now()
  )
  on conflict (store_id) do update
  set subscription_plan_id = excluded.subscription_plan_id,
      max_public_products = excluded.max_public_products,
      grandfathered_products = greatest(
        coalesce(public.store_catalog_entitlements.grandfathered_products, 0),
        excluded.grandfathered_products
      ),
      tools = excluded.tools,
      -- Keep separately purchased capacity and tool add-ons across upgrades.
      purchased_product_capacity = public.store_catalog_entitlements.purchased_product_capacity,
      tool_addons = public.store_catalog_entitlements.tool_addons,
      updated_at = now();

  insert into public.activity_logs (
    actor_uid, actor_email, action, target_type, target_id, details
  )
  values (
    auth.uid(),
    coalesce(auth.jwt() ->> 'email', ''),
    'ADMIN_GRANT_STORE_MEMBERSHIP',
    'store',
    p_store_id,
    format(
      'Membresía asignada por administrador: plan_id=%s, nivel=%s, duración=%s meses, productos conservados=%s, vence=%s',
      p_subscription_plan_id,
      v_plan_code,
      p_duration_months,
      v_existing_grandfathered,
      v_expires_at
    )
  );

  return v_expires_at;
end;
$function$;

revoke all on function public.admin_grant_store_membership_by_plan(text, text, integer) from public;
revoke all on function public.admin_grant_store_membership_by_plan(text, text, integer) from anon;
grant execute on function public.admin_grant_store_membership_by_plan(text, text, integer) to authenticated;
