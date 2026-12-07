-- Allow one reviewed payment to purchase multiple additional branch slots.
alter table public.business_branch_payment_requests
  add column if not exists quantity integer not null default 1
  check (quantity between 1 and 100);

create or replace function public.get_business_branch_addon_quantity_quote(
  p_primary_store_id text,
  p_duration_months integer,
  p_quantity integer default 1
) returns jsonb
language plpgsql stable security definer set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_main public.stores%rowtype;
  v_rule public.branch_plan_pricing%rowtype;
  v_group public.business_branch_groups%rowtype;
  v_plan_id text;
  v_count integer;
  v_memberships integer;
  v_bonus integer:=0;
  v_reserved integer:=0;
  v_base_unit numeric(12,2);
  v_base numeric(12,2);
  v_discount numeric(12,2):=0;
  v_total numeric(12,2);
  v_promo public.branch_promotions%rowtype;
  v_discount_type text;
  v_discount_value numeric(12,2);
  v_annual_only boolean:=false;
  v_promo_name text;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'La duración debe ser mensual o anual.'; end if;
  if p_quantity is null or p_quantity<1 or p_quantity>100 then raise exception 'La cantidad de sucursales no es válida.'; end if;

  select * into v_main from public.stores
   where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false;
  if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
    raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501';
  end if;
  if v_main.subscription_expires_at is not null and v_main.subscription_expires_at<=now() then
    raise exception 'La membresía de la tienda principal está vencida.'; end if;

  v_plan_id:=coalesce(v_main.membership_plan_id,
    case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold'
         when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
  if not found then raise exception 'No hay una tarifa activa para este plan.'; end if;

  select * into v_group from public.business_branch_groups where primary_store_id=p_primary_store_id;
  if found then
    if v_group.purchased_branch_slots_expires_at>now() then v_reserved:=v_reserved+coalesce(v_group.purchased_branch_slots_remaining,0); end if;
    if v_group.promotional_benefits_expires_at>now() then
      v_reserved:=v_reserved+coalesce(v_group.promotional_branch_slots_remaining,0);
      v_bonus:=coalesce(v_group.promotional_included_branches,0);
    if v_group.promotional_branch_discount_type is not null then
      v_discount_type:=v_group.promotional_branch_discount_type;
      v_discount_value:=v_group.promotional_branch_discount_value;
      v_annual_only:=coalesce(v_group.promotional_branch_annual_only,false);
      v_promo_name:='Promoción de membresía';
    end if;
    end if;
  end if;

  select count(*) into v_count from public.business_branches
   where primary_store_id=p_primary_store_id and status in ('active','pending_payment','suspended');
  v_count:=greatest(v_count,1);
  if v_count+v_reserved+p_quantity>v_rule.included_branches+v_bonus then
    raise exception 'Tu plan permite un máximo de % sucursales en total; ya tienes % y tienes % cupos reservados antes de agregar % más.',
      v_rule.included_branches+v_bonus,v_count,v_reserved,p_quantity;
  end if;

  select count(*) into v_memberships from public.stores
   where owner_uid=v_main.owner_uid and membership_status='active'
    and (business_group_id=v_main.business_group_id or id=p_primary_store_id);
  v_memberships:=greatest(v_memberships,1);

  v_base_unit:=case when p_duration_months=12
    then round(v_rule.additional_branch_price_usd*12*(1-coalesce(v_rule.annual_discount_percent,0)/100),2)
    else round(v_rule.additional_branch_price_usd,2) end;
  v_base:=round(v_base_unit*p_quantity,2);

  if v_discount_type is not null and (not v_annual_only or p_duration_months=12) then
    if v_discount_type='percent' then v_discount:=v_base*v_discount_value/100;
    else v_discount:=least(v_base,v_discount_value*p_quantity); end if;
  else
    select * into v_promo from public.branch_promotions
     where active and applies_to in ('branches','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_count+p_quantity+v_bonus>=minimum_branches
      and v_memberships>=minimum_memberships
     order by minimum_branches desc,minimum_memberships desc,created_at desc limit 1;
    if found then
      v_promo_name:=v_promo.name;
      if v_promo.discount_type='percent' then v_discount:=v_base*v_promo.discount_value/100;
      else v_discount:=least(v_base,v_promo.discount_value*p_quantity); end if;
    end if;
  end if;
  v_discount:=least(v_discount,v_base);
  v_total:=greatest(v_base-v_discount,0);
  return jsonb_build_object(
    'plan_id',v_plan_id,'plan_label',v_rule.plan_label,
    'quantity',p_quantity,'branch_count',v_count+v_reserved+p_quantity,
    'max_branches',v_rule.included_branches+v_bonus,
    'duration_months',p_duration_months,
    'additional_branch_price_usd',v_rule.additional_branch_price_usd,
    'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
    'unit_base_usd',round(v_base_unit,2),'base_amount_usd',round(v_base,2),
    'promotion_name',v_promo_name,'promotion_discount_usd',round(v_discount,2),
    'total_usd',round(v_total,2),'requires_payment',true
  );
end;
$function$;

create or replace function public.submit_branch_addon_quantity_purchase_request(
  p_primary_store_id text,
  p_receipt_image_url text,
  p_reference_number text default '',
  p_payment_method_id text default '',
  p_duration_months integer default 1,
  p_quantity integer default 1
) returns uuid
language plpgsql security definer set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_main public.stores%rowtype;
  v_method jsonb;
  v_quote jsonb;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_main from public.stores
   where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false
   for update;
  if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then
    raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_primary_store_id));
  v_quote:=public.get_business_branch_addon_quantity_quote(p_primary_store_id,p_duration_months,p_quantity);
  if not coalesce((v_quote->>'requires_payment')::boolean,false) or coalesce((v_quote->>'total_usd')::numeric,0)<=0 then
    raise exception 'Esta compra no requiere pago.'; end if;
  if exists(select 1 from public.business_branch_payment_requests
    where primary_store_id=p_primary_store_id and owner_uid=v_uid and status='pending' and branch_id is null) then
    raise exception 'Ya tienes una compra de sucursales adicionales en revisión.'; end if;
  if exists(select 1 from public.business_branch_payment_requests
    where primary_store_id=p_primary_store_id and owner_uid=v_uid and status='approved'
      and branch_id is null and consumed_at is null) then
    raise exception 'Ya tienes cupos de sucursal pagados disponibles para crear.'; end if;

  select m.value into v_method from public.platform_settings ps
   cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) m(value)
   where ps.id='plans' and m.value->>'id'=p_payment_method_id
    and coalesce((m.value->>'enabled')::boolean,false)
    and coalesce((m.value->>'subscriptions')::boolean,false) limit 1;
  if v_method is null then raise exception 'El método de pago no está disponible para membresías.'; end if;

  insert into public.business_branch_payment_requests(
    branch_id,primary_store_id,owner_uid,amount_usd,duration_months,quantity,
    payment_method_id,payment_method_name,receipt_image_url,reference_number
  ) values (
    null,p_primary_store_id,v_uid,(v_quote->>'total_usd')::numeric,p_duration_months,p_quantity,
    p_payment_method_id,coalesce(v_method->>'name','Método de pago'),
    left(trim(p_receipt_image_url),1000),left(coalesce(trim(p_reference_number),''),120)
  ) returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.admin_review_business_branch_payment(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default ''
) returns void
language plpgsql security definer set search_path=''
as $function$
declare
  v_req public.business_branch_payment_requests%rowtype;
  v_branch public.business_branches%rowtype;
  v_main public.stores%rowtype;
  v_group public.business_branch_groups%rowtype;
  v_expiry timestamptz;
  v_plan_id text;
  v_rule public.branch_plan_pricing%rowtype;
  v_count integer:=0;
  v_reserved integer:=0;
  v_bonus integer:=0;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decisión no válida.'; end if;
  select * into v_req from public.business_branch_payment_requests where id=p_request_id for update;
  if not found or v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada o no existe.'; end if;

  if v_req.branch_id is null then
    update public.business_branch_payment_requests
      set status=p_decision,admin_note=left(coalesce(trim(p_admin_note),''),500),updated_at=now()
      where id=p_request_id;
    if p_decision='approved' then
      select * into v_main from public.stores where id=v_req.primary_store_id for update;
      if not found or v_main.owner_uid<>v_req.owner_uid then raise exception 'La tienda principal ya no pertenece a este usuario.'; end if;
      insert into public.business_branch_groups(owner_uid,primary_store_id)
      values(v_req.owner_uid,v_req.primary_store_id)
      on conflict(primary_store_id) do nothing;
      select * into v_group from public.business_branch_groups where primary_store_id=v_req.primary_store_id for update;
      v_plan_id:=coalesce(v_main.membership_plan_id,case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold' when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
      insert into public.business_branches(group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary)
      values(v_group.id,v_main.owner_uid,v_main.id,v_main.id,v_main.store_name,v_main.whatsapp_number,coalesce(v_main.store_address,''),coalesce(v_main.city,''),coalesce(v_main.region,''),coalesce(v_main.store_country_code,v_main.country_code,'+505'),v_plan_id,0,'active',true)
      on conflict do nothing;
      select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled for update;
      if not found then raise exception 'No hay una tarifa activa para el plan de esta tienda.'; end if;
      select count(*) into v_count from public.business_branches where primary_store_id=v_req.primary_store_id and status in ('active','pending_payment','suspended');
      v_count:=greatest(v_count,1);
      v_reserved:=case when v_group.purchased_branch_slots_expires_at>now() then coalesce(v_group.purchased_branch_slots_remaining,0) else 0 end;
      v_bonus:=case when v_group.promotional_benefits_expires_at>now() then coalesce(v_group.promotional_included_branches,0) else 0 end;
      if v_count+v_reserved+coalesce(v_group.promotional_branch_slots_remaining,0)+v_req.quantity>v_rule.included_branches+v_bonus then
        raise exception 'La cantidad solicitada supera los cupos disponibles del plan. Actualiza la compra antes de aprobarla.';
      end if;
      v_expiry:=coalesce(v_main.subscription_expires_at,now()+make_interval(months=>v_req.duration_months));
      if v_expiry<=now() then raise exception 'La membresía principal está vencida.'; end if;
      update public.business_branch_groups set
        purchased_branch_slots_total=purchased_branch_slots_total+v_req.quantity,
        purchased_branch_slots_remaining=purchased_branch_slots_remaining+v_req.quantity,
        purchased_branch_slots_expires_at=v_expiry,
        purchased_branch_monthly_price_usd=round(v_req.amount_usd/(greatest(v_req.duration_months,1)*greatest(v_req.quantity,1)),2),
        branch_slot_entitlements_managed=true,updated_at=now()
      where id=v_group.id;
    end if;
    insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
    values(auth.uid(),coalesce(auth.jwt()->>'email',''),
      case when p_decision='approved' then 'APPROVE_BRANCH_ADDON_PURCHASE' else 'REJECT_BRANCH_ADDON_PURCHASE' end,
      'business_branch_payment',p_request_id::text,
      pg_catalog.format('Compra de %s sucursal(es) adicional(es) %s: USD %s · %s meses',
        v_req.quantity,p_decision,v_req.amount_usd,v_req.duration_months));
    return;
  end if;

  select * into v_branch from public.business_branches where id=v_req.branch_id for update;
  if not found then raise exception 'Sucursal no encontrada.'; end if;
  update public.business_branch_payment_requests
    set status=p_decision,admin_note=left(coalesce(trim(p_admin_note),''),500),updated_at=now()
    where id=p_request_id;
  if p_decision='approved' then
    select greatest(coalesce(s.subscription_expires_at,now()),now())
      into v_expiry from public.stores s where s.id=v_branch.branch_store_id for update;
    update public.business_branches set status='active',updated_at=now() where id=v_branch.id;
    update public.stores set status='active',published=true,
      subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now()
      where id=v_branch.branch_store_id;
    update public.store_settings set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
    update public.categories set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
    update public.products set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
  else
    update public.business_branches set status='pending_payment',updated_at=now() where id=v_branch.id;
  end if;
  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),
    case when p_decision='approved' then 'APPROVE_BRANCH_PAYMENT' else 'REJECT_BRANCH_PAYMENT' end,
    'business_branch_payment',p_request_id::text,
    pg_catalog.format('Solicitud de sucursal %s: USD %s · %s meses',p_decision,v_req.amount_usd,v_req.duration_months));
end;
$function$;

revoke all on function public.get_business_branch_addon_quantity_quote(text,integer,integer) from public,anon;
grant execute on function public.get_business_branch_addon_quantity_quote(text,integer,integer) to authenticated;
revoke all on function public.submit_branch_addon_quantity_purchase_request(text,text,text,text,integer,integer) from public,anon;
grant execute on function public.submit_branch_addon_quantity_purchase_request(text,text,text,text,integer,integer) to authenticated;
revoke all on function public.admin_review_business_branch_payment(uuid,text,text) from public,anon,authenticated;
grant execute on function public.admin_review_business_branch_payment(uuid,text,text) to authenticated;
