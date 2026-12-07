-- Recalculate branch entitlements after a primary membership plan change.
-- A plan limit is a maximum, never a bundle of free branches.
create or replace function public.sync_branch_entitlements_after_primary_plan_change()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_rule public.branch_plan_pricing%rowtype;
begin
 if coalesce(new.is_business_branch,false) or new.business_group_id is null
   or new.membership_plan_id is null or old.membership_plan_id is not distinct from new.membership_plan_id then
  return new;
 end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=new.membership_plan_id and enabled;
 if not found then return new; end if;
 with ranked as (
  select b.id,b.is_primary,b.status,b.monthly_price_usd,
   row_number() over(order by b.is_primary desc,b.created_at asc,b.id) branch_number
  from public.business_branches b
  where b.group_id=new.business_group_id and b.status<>'cancelled'
 )
 update public.business_branches b set
  plan_id=new.membership_plan_id,
  monthly_price_usd=case when r.is_primary then 0 else v_rule.additional_branch_price_usd end,
  status=case
   when r.is_primary then 'active'
   when r.status in ('suspended','cancelled') then r.status
   when r.branch_number>v_rule.included_branches then 'suspended'
   when r.status='active' and r.monthly_price_usd=0 then 'pending_payment'
   else r.status end,
  updated_at=now()
 from ranked r where r.id=b.id;
 update public.stores s set plan=new.plan,membership_plan_id=new.membership_plan_id,
  status=case when b.status='active' then 'active' when b.status='suspended' then 'suspended' else 'pending_approval' end,
  published=b.status='active',
  subscription_expires_at=case when b.status='active' then new.subscription_expires_at else s.subscription_expires_at end,
  updated_at=now()
 from public.business_branches b where b.group_id=new.business_group_id and not b.is_primary and b.branch_store_id=s.id;
 update public.store_settings ss set is_public=b.status='active',updated_at=now()
 from public.business_branches b where b.group_id=new.business_group_id and not b.is_primary and b.branch_store_id=ss.store_id;
 update public.products bp set
  is_public=case when b.status='active' then coalesce((select p.is_public from public.products p where p.store_id=new.id and p.id=bp.primary_product_id),bp.is_public) else false end,
  updated_at=now()
 from public.business_branches b where b.group_id=new.business_group_id and not b.is_primary and b.branch_store_id=bp.store_id;
 update public.categories bc set
  is_public=case when b.status='active' then coalesce((select c.is_public from public.categories c where c.store_id=new.id and c.id=bc.primary_category_id),bc.is_public) else false end,
  updated_at=now()
 from public.business_branches b where b.group_id=new.business_group_id and not b.is_primary and b.branch_store_id=bc.store_id;
 return new;
end;
$$;
