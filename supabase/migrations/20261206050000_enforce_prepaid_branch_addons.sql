-- Require verified prepaid add-on credit before an additional branch is created.
alter table public.business_branch_payment_requests
  alter column branch_id drop not null,
  add column if not exists primary_store_id text references public.stores(id) on delete cascade,
  add column if not exists consumed_at timestamptz;

update public.business_branch_payment_requests r
set primary_store_id=b.primary_store_id
from public.business_branches b
where r.branch_id=b.id and r.primary_store_id is null;

create index if not exists branch_addon_requests_owner_store_idx
  on public.business_branch_payment_requests(owner_uid,primary_store_id,status,created_at desc);

create or replace function public.get_business_branch_addon_quote(p_primary_store_id text,p_duration_months integer default 1)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_main public.stores%rowtype; v_rule public.branch_plan_pricing%rowtype;
  v_plan_id text; v_count integer; v_monthly numeric(12,2); v_discount numeric(12,2):=0;
  v_total numeric(12,2); v_promo public.branch_promotions%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  select * into v_main from public.stores where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false;
  if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501'; end if;
  v_plan_id:=coalesce(v_main.membership_plan_id,case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold' when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
  if not found then raise exception 'No hay una tarifa activa para este plan.'; end if;
  select count(*) into v_count from public.business_branches where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
  v_count:=greatest(v_count,1);
  if v_count<v_rule.included_branches then
    return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,'included_branches',v_rule.included_branches,'branch_count',v_count,'additional_branch_price_usd',v_rule.additional_branch_price_usd,'total_usd',0,'requires_payment',false);
  end if;
  v_monthly:=v_rule.additional_branch_price_usd;
  for v_promo in select * from public.branch_promotions where active and applies_to in ('branches','both')
    and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
    and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids)) and (not annual_only or p_duration_months=12)
    and v_count+1>=minimum_branches and v_count+1>=minimum_memberships order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
  end loop;
  v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
  v_total:=case when p_duration_months=12 then round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2) else round(v_monthly,2) end;
  return jsonb_build_object('plan_id',v_plan_id,'plan_label',v_rule.plan_label,'included_branches',v_rule.included_branches,
    'branch_count',v_count+1,'monthly_base_usd',v_rule.additional_branch_price_usd,'monthly_promotion_discount_usd',round(v_discount,2),
    'monthly_after_promotion_usd',round(v_monthly,2),'duration_months',p_duration_months,
    'annual_discount_percent',case when p_duration_months=12 then v_rule.annual_discount_percent else 0 end,
    'additional_branch_price_usd',v_rule.additional_branch_price_usd,'total_usd',v_total,'requires_payment',true);
end; $$;

create or replace function public.submit_branch_addon_purchase_request(
  p_primary_store_id text,p_receipt_image_url text,p_reference_number text default '',
  p_payment_method_id text default '',p_duration_months integer default 1
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_main public.stores%rowtype; v_method jsonb; v_quote jsonb; v_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_main from public.stores where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false for update;
  if not found or (v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false)) then raise exception 'Tienda principal no encontrada o sin autorización.' using errcode='42501'; end if;
  v_quote:=public.get_business_branch_addon_quote(p_primary_store_id,p_duration_months);
  if not coalesce((v_quote->>'requires_payment')::boolean,false) or coalesce((v_quote->>'total_usd')::numeric,0)<=0 then raise exception 'Esta sucursal está incluida en tu plan y no requiere compra.'; end if;
  if exists(select 1 from public.business_branch_payment_requests where primary_store_id=p_primary_store_id and owner_uid=v_uid and status='pending' and branch_id is null) then raise exception 'Ya tienes una compra de sucursal adicional en revisión.'; end if;
  if exists(select 1 from public.business_branch_payment_requests where primary_store_id=p_primary_store_id and owner_uid=v_uid and status='approved' and branch_id is null and consumed_at is null) then raise exception 'Ya tienes una sucursal pagada disponible para crear.'; end if;
  select m.value into v_method from public.platform_settings ps cross join lateral jsonb_array_elements(ps.payment_methods) m(value)
  where ps.id='plans' and m.value->>'id'=p_payment_method_id and coalesce((m.value->>'enabled')::boolean,false) and coalesce((m.value->>'subscriptions')::boolean,false) limit 1;
  if v_method is null then raise exception 'El método de pago no está disponible para membresías.'; end if;
  insert into public.business_branch_payment_requests(branch_id,primary_store_id,owner_uid,amount_usd,duration_months,payment_method_id,payment_method_name,receipt_image_url,reference_number)
  values(null,p_primary_store_id,v_uid,(v_quote->>'total_usd')::numeric,p_duration_months,p_payment_method_id,coalesce(v_method->>'name','Método de pago'),left(trim(p_receipt_image_url),1000),left(coalesce(trim(p_reference_number),''),120))
  returning id into v_id;
  return v_id;
end; $$;

create or replace function public.consume_paid_branch_addon_before_activation()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_rule public.branch_plan_pricing%rowtype; v_count integer; v_req public.business_branch_payment_requests%rowtype; v_expiry timestamptz;
begin
  if new.is_primary then return new; end if;
  select * into v_rule from public.branch_plan_pricing where plan_id=new.plan_id and enabled;
  if not found then raise exception 'No existe una tarifa activa para esta sucursal.'; end if;
  select count(*) into v_count from public.business_branches where primary_store_id=new.primary_store_id and status in ('active','pending_payment');
  if v_count<=v_rule.included_branches then return new; end if;
  select * into v_req from public.business_branch_payment_requests where primary_store_id=new.primary_store_id and owner_uid=new.owner_uid
    and branch_id is null and status='approved' and consumed_at is null order by created_at asc limit 1 for update;
  if not found then raise exception 'Debes comprar y tener verificada la suscripción de esta sucursal antes de crearla.'; end if;
  update public.business_branch_payment_requests set branch_id=new.id,consumed_at=now(),updated_at=now() where id=v_req.id;
  select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=new.branch_store_id for update;
  update public.stores set status='active',published=true,subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now() where id=new.branch_store_id;
  update public.business_branches set status='active',updated_at=now() where id=new.id;
  update public.store_settings set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.categories set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  update public.products set is_public=true,updated_at=now() where store_id=new.branch_store_id;
  return new;
end; $$;

drop trigger if exists require_paid_branch_addon_before_activation on public.business_branches;
create trigger require_paid_branch_addon_before_activation after insert on public.business_branches
for each row execute function public.consume_paid_branch_addon_before_activation();

create or replace function public.admin_review_business_branch_payment(p_request_id uuid,p_decision text,p_admin_note text default '')
returns void language plpgsql security definer set search_path=''
as $$
declare v_req public.business_branch_payment_requests%rowtype; v_branch public.business_branches%rowtype; v_expiry timestamptz;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decisión no válida.'; end if;
  select * into v_req from public.business_branch_payment_requests where id=p_request_id for update;
  if not found or v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada o no existe.'; end if;
  if v_req.branch_id is null then
    update public.business_branch_payment_requests set status=p_decision,admin_note=left(coalesce(trim(p_admin_note),''),500),updated_at=now() where id=p_request_id;
    insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
    values(auth.uid(),coalesce(auth.jwt()->>'email',''),case when p_decision='approved' then 'APPROVE_BRANCH_ADDON_PURCHASE' else 'REJECT_BRANCH_ADDON_PURCHASE' end,
      'business_branch_payment',p_request_id::text,pg_catalog.format('Compra de sucursal adicional %s: USD %s · %s meses',p_decision,v_req.amount_usd,v_req.duration_months));
    return;
  end if;
  select * into v_branch from public.business_branches where id=v_req.branch_id for update;
  if not found then raise exception 'Sucursal no encontrada.'; end if;
  update public.business_branch_payment_requests set status=p_decision,admin_note=left(coalesce(trim(p_admin_note),''),500),updated_at=now() where id=p_request_id;
  if p_decision='approved' then
    select greatest(coalesce(s.subscription_expires_at,now()),now()) into v_expiry from public.stores s where s.id=v_branch.branch_store_id for update;
    update public.business_branches set status='active',updated_at=now() where id=v_branch.id;
    update public.stores set status='active',published=true,subscription_expires_at=v_expiry+make_interval(months=>v_req.duration_months),updated_at=now() where id=v_branch.branch_store_id;
    update public.store_settings set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
    update public.categories set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
    update public.products set is_public=true,updated_at=now() where store_id=v_branch.branch_store_id;
  else update public.business_branches set status='pending_payment',updated_at=now() where id=v_branch.id; end if;
  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),case when p_decision='approved' then 'APPROVE_BRANCH_PAYMENT' else 'REJECT_BRANCH_PAYMENT' end,
    'business_branch_payment',p_request_id::text,pg_catalog.format('Solicitud de sucursal %s: USD %s · %s meses',p_decision,v_req.amount_usd,v_req.duration_months));
end; $$;

revoke all on function public.get_business_branch_addon_quote(text,integer) from public,anon;
grant execute on function public.get_business_branch_addon_quote(text,integer) to authenticated;
revoke all on function public.submit_branch_addon_purchase_request(text,text,text,text,integer) from public,anon;
grant execute on function public.submit_branch_addon_purchase_request(text,text,text,text,integer) to authenticated;
revoke all on function public.consume_paid_branch_addon_before_activation() from public,anon,authenticated;
revoke all on function public.admin_review_business_branch_payment(uuid,text,text) from public,anon;
grant execute on function public.admin_review_business_branch_payment(uuid,text,text) to authenticated;
