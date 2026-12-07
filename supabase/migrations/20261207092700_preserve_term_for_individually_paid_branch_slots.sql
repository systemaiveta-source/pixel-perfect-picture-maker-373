CREATE OR REPLACE FUNCTION public.consume_paid_branch_addon_before_activation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_rule public.branch_plan_pricing%rowtype; v_count integer; v_req public.business_branch_payment_requests%rowtype; v_group public.business_branch_groups%rowtype; v_expiry timestamptz; v_price numeric(10,2); v_bonus integer:=0;
begin
 if new.is_primary then return new; end if;
 select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
 if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
 select * into v_group from public.business_branch_groups where id=new.group_id for update;
 v_bonus:=case when v_group.promotional_benefits_expires_at>now() then coalesce(v_group.promotional_included_branches,0) else 0 end;
 select count(*) into v_count from public.business_branches where primary_store_id=new.primary_store_id and status in ('active','pending_payment','suspended');
 if v_group.branch_slot_entitlements_managed then
  if v_count>v_rule.included_branches+v_bonus then raise exception 'Tu plan permite un máximo de % sucursales en total.',v_rule.included_branches+v_bonus; end if;
  select subscription_expires_at into v_expiry from public.stores where id=new.primary_store_id for update;
  if v_group.promotional_benefits_expires_at>now() and coalesce(v_group.promotional_branch_slots_remaining,0)>0 then
   update public.business_branch_groups set promotional_branch_slots_remaining=promotional_branch_slots_remaining-1,updated_at=now() where id=new.group_id; v_price:=0;
  elsif v_group.purchased_branch_slots_expires_at>now() and coalesce(v_group.purchased_branch_slots_remaining,0)>0 then
   update public.business_branch_groups set purchased_branch_slots_remaining=purchased_branch_slots_remaining-1,updated_at=now() where id=new.group_id; v_price:=coalesce(v_group.purchased_branch_monthly_price_usd,0);
  else
   select * into v_req from public.business_branch_payment_requests where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid and branch_id is null and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
   if not found then raise exception 'No tienes sucursales adquiridas disponibles. Compra una sucursal adicional para continuar.'; end if;
   update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id; v_price:=round(v_req.amount_usd/greatest(v_req.duration_months,1),2);
   select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=new.branch_store_id for update;
   v_expiry:=v_expiry+make_interval(months=>v_req.duration_months);
  end if;
  update public.business_branches set monthly_price_usd=v_price,status='active',updated_at=now() where id=new.id;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now() where id=new.branch_store_id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
 end if;
 if v_count<=v_rule.included_branches+coalesce(v_bonus,0) then
  select subscription_expires_at into v_expiry from public.stores where id=new.primary_store_id for update;
  update public.business_branches set monthly_price_usd=0,status='active',updated_at=now() where id=new.id;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now() where id=new.branch_store_id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
 end if;
 select * into v_req from public.business_branch_payment_requests where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid and branch_id is null and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
 if not found then raise exception 'Debes comprar y tener verificada la membresía de esta sucursal antes de crearla.'; end if;
 update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id;
 select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=new.branch_store_id for update;
 update public.business_branches set monthly_price_usd=round(v_req.amount_usd/greatest(v_req.duration_months,1),2),status='active',updated_at=now() where id=new.id;
 update public.stores set status='active',published=true,subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now() where id=new.branch_store_id;
 update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
 return new;
end; $function$
;