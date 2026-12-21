-- Modular WhatsShop catalog quotas for newly approved subscriptions.
alter table public.platform_settings
  add column if not exists product_capacity_addons jsonb not null default '[]'::jsonb,
  add column if not exists tool_addons jsonb not null default '[]'::jsonb;

-- Existing stores are deliberately not backfilled: customers already active keep their current access.
create table if not exists public.store_catalog_entitlements (
  store_id text primary key references public.stores(id) on delete cascade,
  subscription_plan_id text not null,
  max_public_products integer not null default 2147483647 check (max_public_products > 0),
  grandfathered_products integer not null default 0 check (grandfathered_products >= 0),
  tools jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.store_catalog_entitlements enable row level security;
revoke all on public.store_catalog_entitlements from anon, authenticated;

create or replace function private.sync_store_catalog_entitlement_from_approved_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan jsonb;
  v_limit integer;
  v_count integer;
begin
  if new.status <> 'approved'
     or new.request_type <> 'subscription'
     or old.status is not distinct from new.status
     or coalesce(new.subscription_plan_id, '') = '' then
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
  limit 1;

  -- Older plan records without a configured catalog quota remain unlimited.
  v_limit := greatest(1, coalesce(nullif(v_plan->>'maxCatalogProducts', '')::integer, 2147483647));

  -- Approval publishes the store's existing catalog in one operation. Grandfather
  -- every product already in that store so activation never fails or hides data.
  select count(*)::integer into v_count
  from public.products p
  where p.store_id = new.store_id;

  update public.stores
  set membership_plan_id = new.subscription_plan_id, updated_at = now()
  where id = new.store_id;

  insert into public.store_catalog_entitlements (
    store_id, subscription_plan_id, max_public_products,
    grandfathered_products, tools, updated_at
  ) values (
    new.store_id, new.subscription_plan_id, v_limit, v_count,
    coalesce(v_plan->'tools', '{}'::jsonb), now()
  )
  on conflict (store_id) do update set
    subscription_plan_id = excluded.subscription_plan_id,
    max_public_products = excluded.max_public_products,
    grandfathered_products = greatest(
      public.store_catalog_entitlements.grandfathered_products,
      excluded.grandfathered_products
    ),
    tools = excluded.tools,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists sync_store_catalog_entitlement_after_payment on public.payment_requests;
create trigger sync_store_catalog_entitlement_after_payment
after update of status on public.payment_requests
for each row
execute function private.sync_store_catalog_entitlement_from_approved_payment();

create or replace function private.enforce_store_catalog_product_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_existing integer;
  v_store_id text;
  v_exclude_id text;
begin
  if not coalesce(new.is_public, false) then
    return new;
  end if;

  v_store_id := new.store_id;

  if tg_op = 'UPDATE' then
    if old.is_public and old.store_id = new.store_id then
      return new;
    end if;
    v_exclude_id := old.id;
  end if;

  select greatest(e.max_public_products, e.grandfathered_products)
    into v_limit
  from public.store_catalog_entitlements e
  where e.store_id = v_store_id;

  -- No entitlement row means this is a pre-existing customer/store.
  -- Preserve legacy access rather than applying a new plan retroactively.
  if v_limit is null then
    return new;
  end if;

  select count(*)::integer into v_existing
  from public.products p
  where p.store_id = v_store_id
    and p.is_public = true
    and p.id is distinct from v_exclude_id;

  if v_existing >= v_limit then
    raise exception 'Tu plan permite publicar hasta % productos en el catálogo. Amplía tu capacidad desde WhatsShop para agregar más.', v_limit
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_store_catalog_product_quota on public.products;
create trigger enforce_store_catalog_product_quota
before insert or update of is_public, store_id on public.products
for each row
execute function private.enforce_store_catalog_product_quota();
