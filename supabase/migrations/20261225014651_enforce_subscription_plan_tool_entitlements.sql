-- Enforce the selected subscription tier across store creation and activation paths.
-- The legacy "free" enum value remains an internal compatibility code for the $5 Inicial tier;
-- it is not exposed as a selectable free plan.

update public.platform_settings ps
set subscription_plans = (
  select coalesce(
    jsonb_agg(
      case
        when item.value->>'id' = 'initial'
          then item.value || jsonb_build_object('label', 'Inicial')
        else item.value
      end
      order by item.ordinality
    ),
    '[]'::jsonb
  )
  from jsonb_array_elements(
    case when jsonb_typeof(ps.subscription_plans) = 'array'
      then ps.subscription_plans else '[]'::jsonb end
  ) with ordinality as item(value, ordinality)
  where item.value->>'id' <> 'trial-month'
)
where ps.id = 'plans';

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
  else
    -- New stores never inherit enterprise tools merely because an entitlement row
    -- has not yet been created. Resolve their actual active plan or grant only
    -- the base storefront capability while no paid plan is active.
    v_tools := coalesce(
      nullif(v_tools, '{}'::jsonb),
      v_plan->'tools',
      '{"pos":false,"accounting":false,"multiStore":false,"advanced":false,"store":true}'::jsonb
    );
    if v_limit is null then
      v_limit := case
        when v_plan is not null
          then greatest(1, coalesce(nullif(v_plan->>'maxCatalogProducts', '')::integer, 2147483647))
        else 0
      end;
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

create or replace function private.sync_store_catalog_entitlement_from_approved_payment()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_plan jsonb;
  v_limit integer;
  v_count integer;
  v_existing_capacity integer := 0;
  v_existing_tool_addons jsonb := '{}'::jsonb;
  v_store public.stores%rowtype;
  v_modular_started_at timestamptz;
  v_plan_code text;
  v_tools jsonb;
begin
  if new.status <> 'approved'
    or new.request_type <> 'subscription'
    or old.status is not distinct from new.status
    or coalesce(new.subscription_plan_id, '') = ''
  then
    return new;
  end if;

  select * into v_store
  from public.stores
  where id = new.store_id
  for update;
  if not found then
    return new;
  end if;

  select activated_at into v_modular_started_at
  from private.modular_billing_release
  where id = true;

  if not exists (
      select 1 from public.store_catalog_entitlements e
      where e.store_id = new.store_id
    )
    and v_store.created_at < coalesce(v_modular_started_at, now())
    and (
      v_store.membership_plan_id is not distinct from new.subscription_plan_id
      or (v_store.membership_plan_id is null and v_store.plan is not distinct from new.plan)
    )
  then
    return new;
  end if;

  select item.value into v_plan
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(ps.subscription_plans) = 'array'
      then ps.subscription_plans else '[]'::jsonb end
  ) item(value)
  where ps.id = 'plans'
    and item.value->>'id' = new.subscription_plan_id
    and coalesce((item.value->>'enabled')::boolean, false)
  limit 1;

  if v_plan is null then
    raise exception 'El plan seleccionado ya no está activo y no puede conceder herramientas.';
  end if;

  v_plan_code := v_plan->>'plan';
  v_limit := greatest(1, coalesce(nullif(v_plan->>'maxCatalogProducts', '')::integer, 2147483647));
  v_tools := coalesce(
    v_plan->'tools',
    jsonb_build_object(
      'store', true,
      'pos', v_plan_code in ('pro', 'business', 'enterprise'),
      'accounting', v_plan_code in ('business', 'enterprise'),
      'multiStore', v_plan_code = 'enterprise',
      'advanced', v_plan_code = 'enterprise'
    )
  );

  select coalesce(e.purchased_product_capacity, 0),
         coalesce(e.tool_addons, '{}'::jsonb)
  into v_existing_capacity, v_existing_tool_addons
  from public.store_catalog_entitlements e
  where e.store_id = new.store_id
  for update;

  v_existing_capacity := coalesce(v_existing_capacity, 0);
  v_existing_tool_addons := coalesce(v_existing_tool_addons, '{}'::jsonb);

  select count(distinct coalesce(p.primary_product_id, p.id))::integer
  into v_count
  from public.products p
  where p.is_public = true
    and p.store_id in (
      select new.store_id
      union
      select b.branch_store_id
      from public.business_branches b
      where b.primary_store_id = new.store_id
        and b.status <> 'cancelled'
    );

  update public.stores
  set membership_plan_id = new.subscription_plan_id,
      updated_at = now()
  where id = new.store_id;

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
    new.store_id,
    new.subscription_plan_id,
    least(2147483647, v_limit + v_existing_capacity),
    v_count,
    v_tools || v_existing_tool_addons,
    v_existing_capacity,
    v_existing_tool_addons,
    now()
  )
  on conflict (store_id) do update
  set subscription_plan_id = excluded.subscription_plan_id,
      max_public_products = least(2147483647, excluded.max_public_products),
      grandfathered_products = greatest(
        public.store_catalog_entitlements.grandfathered_products,
        excluded.grandfathered_products
      ),
      tools = excluded.tools,
      purchased_product_capacity = public.store_catalog_entitlements.purchased_product_capacity,
      tool_addons = public.store_catalog_entitlements.tool_addons,
      updated_at = now();

  return new;
end;
$function$;

create or replace function public.admin_grant_store_membership(
  p_store_id text,
  p_plan text,
  p_duration_months integer
)
returns timestamptz
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_plan_id text;
  v_expires_at timestamptz;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if p_duration_months not in (1, 3, 6, 12) then
    raise exception 'La duración debe ser 1, 3, 6 o 12 meses' using errcode = '22023';
  end if;

  v_plan_id := case p_plan
    when 'free' then 'initial'
    when 'pro' then 'gold'
    when 'business' then 'business'
    when 'enterprise' then 'corporate'
    else null
  end;

  if v_plan_id is null then
    raise exception 'Plan de membresía no válido' using errcode = '22023';
  end if;

  v_expires_at := public.admin_grant_store_membership_by_plan(
    p_store_id, v_plan_id, p_duration_months
  );

  update public.stores
  set status = 'active',
      published = true,
      suspension_message = '',
      updated_at = now()
  where id = p_store_id;

  update public.store_settings
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  update public.categories
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  update public.products
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  return v_expires_at;
end;
$function$;

create or replace function public.admin_create_store_with_membership(
  p_owner_uid uuid,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_plan text,
  p_duration_months integer
)
returns table(store_id text, store_slug text, expires_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_created record;
  v_plan_id text;
  v_expires_at timestamptz;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'No tienes permisos para crear tiendas y asignar membresías.'
      using errcode = '42501';
  end if;

  if p_duration_months not in (1, 3, 6, 12) then
    raise exception 'La duración debe ser de 1, 3, 6 o 12 meses.'
      using errcode = '22023';
  end if;

  v_plan_id := case p_plan
    when 'free' then 'initial'
    when 'pro' then 'gold'
    when 'business' then 'business'
    when 'enterprise' then 'corporate'
    else null
  end;

  if v_plan_id is null or not exists (
    select 1
    from public.platform_settings ps
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(ps.subscription_plans) = 'array'
        then ps.subscription_plans else '[]'::jsonb end
    ) item(value)
    where ps.id = 'plans'
      and item.value->>'id' = v_plan_id
      and coalesce((item.value->>'enabled')::boolean, false)
  ) then
    raise exception 'El plan de membresía seleccionado no está disponible.'
      using errcode = '22023';
  end if;

  select * into v_created
  from public.admin_create_store_for_user(
    p_owner_uid, p_store_name, p_slug, p_store_category
  );

  v_expires_at := public.admin_grant_store_membership_by_plan(
    v_created.store_id, v_plan_id, p_duration_months
  );

  update public.stores
  set published = false,
      status = 'active',
      membership_status = 'active',
      membership_source = 'admin',
      updated_at = now()
  where id = v_created.store_id;

  update public.store_settings
  set is_public = false, updated_at = now()
  where store_id = v_created.store_id;

  return query
  select v_created.store_id, v_created.store_slug, v_expires_at;
end;
$function$;

-- Backfill modular entitlements for any post-release store that already has
-- a valid active subscription plan but missed its entitlement row.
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
select
  s.id,
  p.value->>'id',
  greatest(1, coalesce(nullif(p.value->>'maxCatalogProducts', '')::integer, 2147483647)),
  (select count(*)::integer from public.products pr where pr.store_id = s.id),
  coalesce(
    p.value->'tools',
    jsonb_build_object(
      'store', true,
      'pos', p.value->>'plan' in ('pro', 'business', 'enterprise'),
      'accounting', p.value->>'plan' in ('business', 'enterprise'),
      'multiStore', p.value->>'plan' = 'enterprise',
      'advanced', p.value->>'plan' = 'enterprise'
    )
  ),
  0,
  '{}'::jsonb,
  now()
from public.stores s
cross join lateral jsonb_array_elements(
  (select ps.subscription_plans from public.platform_settings ps where ps.id = 'plans')
) p(value)
where s.membership_plan_id = p.value->>'id'
  and coalesce((p.value->>'enabled')::boolean, false)
  and s.created_at >= (
    select activated_at from private.modular_billing_release where id = true
  )
  and not exists (
    select 1 from public.store_catalog_entitlements e where e.store_id = s.id
  )
on conflict (store_id) do nothing;
