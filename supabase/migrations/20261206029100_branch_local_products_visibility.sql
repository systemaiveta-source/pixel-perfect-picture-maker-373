create or replace function public.admin_set_business_branch_status(p_branch_id uuid,p_status text)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare v_branch public.business_branches%rowtype;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  if p_status not in ('active','suspended','cancelled') then raise exception 'Estado no válido.'; end if;
  select * into v_branch from public.business_branches where id=p_branch_id for update;
  if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada o no modificable.'; end if;
  update public.business_branches set status=p_status,updated_at=now() where id=p_branch_id;
  update public.stores set
    status=case when p_status='active' then 'active' when p_status='suspended' then 'suspended' else 'pending_approval' end,
    published=p_status='active',
    updated_at=now()
  where id=v_branch.branch_store_id;
  update public.store_settings set is_public=p_status='active',updated_at=now() where store_id=v_branch.branch_store_id;
  update public.categories bc set is_public=(p_status='active' and coalesce((select c.is_public from public.categories c where c.id=bc.primary_category_id and c.store_id=v_branch.primary_store_id),bc.is_public)),updated_at=now() where bc.store_id=v_branch.branch_store_id;
  update public.products bp set is_public=(p_status='active' and coalesce((select p.is_public from public.products p where p.id=bp.primary_product_id and p.store_id=v_branch.primary_store_id),bp.is_public)),updated_at=now() where bp.store_id=v_branch.branch_store_id;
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
    update public.categories bc set is_public=coalesce((select c.is_public from public.categories c where c.id=bc.primary_category_id and c.store_id=v_branch.primary_store_id),bc.is_public),updated_at=now() where bc.store_id=v_branch.branch_store_id;
    update public.products bp set is_public=coalesce((select p.is_public from public.products p where p.id=bp.primary_product_id and p.store_id=v_branch.primary_store_id),bp.is_public),updated_at=now() where bp.store_id=v_branch.branch_store_id;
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

