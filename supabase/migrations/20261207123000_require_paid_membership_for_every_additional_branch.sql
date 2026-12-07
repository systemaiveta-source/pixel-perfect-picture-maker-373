-- Every additional branch requires its own approved payment, regardless of the plan maximum.
create or replace function public.consume_paid_branch_addon_before_activation()
returns trigger language plpgsql security definer set search_path=''
as $$
declare
 v_rule public.branch_plan_pricing%rowtype; v_count integer;
 v_req public.business_branch_payment_requests%rowtype; v_expiry timestamptz;
begin
 if new.is_primary then return new; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
 if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
 select count(*) into v_count from public.business_branches
  where primary_store_id=new.primary_store_id and status in ('active','pending_payment','suspended');
 if v_count>v_rule.included_branches then
  raise exception 'Tu plan permite un máximo de % sucursales.',v_rule.included_branches;
 end if;
 select * into v_req from public.business_branch_payment_requests
  where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid
   and branch_id is null and status='approved' and consumed_at is null
  order by created_at asc limit 1 for update;
 if not found then
  raise exception 'Debes comprar y tener verificada la membresía de esta sucursal antes de crearla.';
 end if;
 update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now()
  where id=v_req.id;
 select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry
  from public.stores s where s.id=new.branch_store_id for update;
 update public.business_branches set monthly_price_usd=v_rule.additional_branch_price_usd,
  status='active',updated_at=now() where id=new.id;
 update public.stores set status='active',published=true,
  subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now()
  where id=new.branch_store_id;
 update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 return new;
end;
$$;