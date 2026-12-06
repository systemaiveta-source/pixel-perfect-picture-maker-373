create or replace function public.sync_branch_addon_price_from_plan()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
begin
  if new.additional_branch_price_usd is distinct from old.additional_branch_price_usd then
    update public.business_branches
      set monthly_price_usd=new.additional_branch_price_usd,updated_at=now()
    where plan_id=new.plan_id and is_primary=false and monthly_price_usd>0
      and status in ('active','pending_payment');
  end if;
  return new;
end;
$function$;

drop trigger if exists sync_branch_addon_price_from_plan_trigger on public.branch_plan_pricing;
create trigger sync_branch_addon_price_from_plan_trigger
after update of additional_branch_price_usd on public.branch_plan_pricing
for each row execute function public.sync_branch_addon_price_from_plan();

revoke all on function public.sync_branch_addon_price_from_plan() from public,anon,authenticated;
