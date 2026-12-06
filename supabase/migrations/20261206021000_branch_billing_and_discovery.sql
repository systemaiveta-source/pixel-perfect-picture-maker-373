create table if not exists public.business_branch_payment_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.business_branches(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  amount_usd numeric(12,2) not null check (amount_usd > 0),
  duration_months integer not null check (duration_months in (1,12)),
  payment_method_id text not null,
  payment_method_name text not null,
  receipt_image_url text not null,
  reference_number text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists business_branch_payment_requests_status_idx on public.business_branch_payment_requests(status,created_at desc);
create index if not exists business_branch_payment_requests_owner_idx on public.business_branch_payment_requests(owner_uid,created_at desc);
alter table public.business_branch_payment_requests enable row level security;

drop policy if exists "branch_payment_owner_or_admin_read" on public.business_branch_payment_requests;
create policy "branch_payment_owner_or_admin_read" on public.business_branch_payment_requests
for select to authenticated using (owner_uid=(select auth.uid()) or (select private.is_platform_admin()));

drop policy if exists "branch_payment_admin_update" on public.business_branch_payment_requests;
create policy "branch_payment_admin_update" on public.business_branch_payment_requests
for update to authenticated using ((select private.is_platform_admin())) with check ((select private.is_platform_admin()));

grant select on public.business_branch_payment_requests to authenticated;

create or replace function public.submit_business_branch_payment_request(
  p_branch_id uuid,
  p_receipt_image_url text,
  p_reference_number text default '',
  p_payment_method_id text default '',
  p_duration_months integer default 1
)
returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_branch public.business_branches%rowtype;
  v_rule public.branch_plan_pricing%rowtype;
  v_method jsonb;
  v_monthly numeric(12,2);
  v_discount numeric(12,2):=0;
  v_amount numeric(12,2);
  v_count integer;
  v_promo public.branch_promotions%rowtype;
  v_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_duration_months not in (1,12) then raise exception 'Duración no válida.'; end if;
  if coalesce(trim(p_receipt_image_url),'')='' then raise exception 'Adjunta el comprobante de pago.'; end if;
  select * into v_branch from public.business_branches where id=p_branch_id and owner_uid=v_uid for update;
  if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada.'; end if;
  if v_branch.status not in ('pending_payment','active') then raise exception 'La sucursal no está disponible para pago.'; end if;
  if exists(select 1 from public.business_branch_payment_requests where branch_id=p_branch_id and status='pending') then
    raise exception 'Ya existe una solicitud de pago pendiente para esta sucursal.';
  end if;
  select * into v_rule from public.branch_plan_pricing where plan_id=v_branch.plan_id and enabled;
  if not found then raise exception 'No existe una tarifa activa para este plan.'; end if;
  select methods.value into v_method
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(ps.payment_methods) as methods(value)
  where ps.id='plans' and methods.value->>'id'=p_payment_method_id
    and coalesce((methods.value->>'enabled')::boolean,false)=true
    and coalesce((methods.value->>'subscriptions')::boolean,false)=true
  limit 1;
  if v_method is null then raise exception 'El método de pago no está disponible para membresías.'; end if;

  v_monthly:=v_branch.monthly_price_usd;
  select count(*) into v_count from public.business_branches
    where primary_store_id=v_branch.primary_store_id and status in ('active','pending_payment');
  for v_promo in
    select * from public.branch_promotions
    where active and applies_to in ('branches','both')
      and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_branch.plan_id=any(plan_ids))
      and (not annual_only or p_duration_months=12)
      and v_count>=minimum_branches
    order by created_at desc
  loop
    if v_promo.discount_type='percent' then v_discount:=v_discount+v_monthly*v_promo.discount_value/100;
    else v_discount:=v_discount+least(v_monthly,v_promo.discount_value); end if;
  end loop;
  v_monthly:=greatest(v_monthly-least(v_discount,v_monthly),0);
  if p_duration_months=12 then
    v_amount:=round(v_monthly*12*(1-v_rule.annual_discount_percent/100),2);
  else
    v_amount:=round(v_monthly,2);
  end if;
  if v_amount<=0 then raise exception 'La promoción cubre el total; solicita activación al administrador.'; end if;

  insert into public.business_branch_payment_requests(
    branch_id,owner_uid,amount_usd,duration_months,payment_method_id,payment_method_name,
    receipt_image_url,reference_number
  ) values (
    p_branch_id,v_uid,v_amount,p_duration_months,p_payment_method_id,
    coalesce(v_method->>'name','Método de pago'),left(trim(p_receipt_image_url),1000),
    left(coalesce(trim(p_reference_number),''),120)
  ) returning id into v_id;
  return v_id;
end;
$function$;

create or replace function public.admin_review_business_branch_payment(
  p_request_id uuid,
  p_decision text,
  p_admin_note text default ''
)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_req public.business_branch_payment_requests%rowtype;
  v_branch public.business_branches%rowtype;
  v_expiry timestamptz;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decisión no válida.'; end if;
  select * into v_req from public.business_branch_payment_requests where id=p_request_id for update;
  if not found or v_req.status<>'pending' then raise exception 'La solicitud ya fue procesada o no existe.'; end if;
  select * into v_branch from public.business_branches where id=v_req.branch_id for update;
  if not found then raise exception 'Sucursal no encontrada.'; end if;
  update public.business_branch_payment_requests
    set status=p_decision,admin_note=left(coalesce(trim(p_admin_note),''),500),updated_at=now()
    where id=p_request_id;
  if p_decision='approved' then
    select greatest(coalesce(s.subscription_expires_at,now()),now())
      into v_expiry from public.stores s where s.id=v_branch.branch_store_id for update;
    v_expiry:=v_expiry+make_interval(months=>v_req.duration_months);
    update public.business_branches set status='active',updated_at=now() where id=v_branch.id;
    update public.stores set status='active',published=true,subscription_expires_at=v_expiry,updated_at=now()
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
    pg_catalog.format('Solicitud de sucursal %s: %s · USD %s · %s meses',p_decision,v_branch.branch_name,v_req.amount_usd,v_req.duration_months));
end;
$function$;

create or replace function public.get_public_business_branches(p_store_slug text)
returns jsonb
language sql
stable
security definer
set search_path=''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'branch_id',b.id,'store_id',s.id,'slug',s.slug,'name',b.branch_name,
    'whatsapp_number',b.whatsapp_number,'store_address',b.store_address,'city',b.city,
    'region',b.region,'is_primary',b.is_primary
  ) order by b.is_primary desc,b.branch_name), '[]'::jsonb)
  from public.stores base
  join public.business_branches b on b.primary_store_id=coalesce(base.primary_store_id,base.id) and b.status='active'
  join public.stores s on s.id=b.branch_store_id and s.published=true and s.status='active'
  where base.slug=p_store_slug and base.published=true and base.status='active';
$function$;

revoke all on function public.submit_business_branch_payment_request(uuid,text,text,text,integer) from public,anon;
grant execute on function public.submit_business_branch_payment_request(uuid,text,text,text,integer) to authenticated;
revoke all on function public.admin_review_business_branch_payment(uuid,text,text) from public,anon;
grant execute on function public.admin_review_business_branch_payment(uuid,text,text) to authenticated;
revoke all on function public.get_public_business_branches(text) from public;
grant execute on function public.get_public_business_branches(text) to anon,authenticated;
