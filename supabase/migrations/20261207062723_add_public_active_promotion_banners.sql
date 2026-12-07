create or replace function public.get_active_promotion_banners()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'name', p.name,
    'applies_to', p.applies_to,
    'discount_type', p.discount_type,
    'discount_value', p.discount_value,
    'annual_only', p.annual_only,
    'minimum_branches', p.minimum_branches,
    'minimum_memberships', p.minimum_memberships,
    'plan_ids', to_jsonb(p.plan_ids),
    'starts_at', p.starts_at,
    'ends_at', p.ends_at
  ) order by p.created_at desc), '[]'::jsonb)
  from public.branch_promotions p
  where p.active
    and (p.starts_at is null or p.starts_at <= now())
    and (p.ends_at is null or p.ends_at > now());
$$;

revoke all on function public.get_active_promotion_banners() from public;
grant execute on function public.get_active_promotion_banners() to anon, authenticated;
