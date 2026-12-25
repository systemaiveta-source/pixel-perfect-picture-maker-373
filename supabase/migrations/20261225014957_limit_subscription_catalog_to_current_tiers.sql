-- Keep only the four current commercial tiers in the selectable plan catalog.
update public.platform_settings ps
set subscription_plans = (
  select coalesce(
    jsonb_agg(item.value order by item.ordinality),
    '[]'::jsonb
  )
  from jsonb_array_elements(
    case when jsonb_typeof(ps.subscription_plans) = 'array'
      then ps.subscription_plans else '[]'::jsonb end
  ) with ordinality as item(value, ordinality)
  where item.value->>'id' in ('initial', 'gold', 'business', 'corporate')
)
where ps.id = 'plans';

-- Retire stale $1 trial entitlements as well as the plan catalog entry.
-- Keep the stored quota at its schema minimum; the entitlement RPC returns zero.
-- Historical payment requests remain intact for audit.
update public.store_catalog_entitlements
set tools = '{"store":false,"pos":false,"accounting":false,"multiStore":false,"advanced":false}'::jsonb,
    max_public_products = 1,
    grandfathered_products = 0,
    updated_at = now()
where subscription_plan_id = 'trial-month';