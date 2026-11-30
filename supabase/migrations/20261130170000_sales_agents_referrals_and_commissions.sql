create table if not exists public.sales_agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete restrict,
  name text not null,
  email text not null unique,
  phone text not null default '',
  referral_code text not null unique,
  status text not null default 'active' check (status in ('active','blocked','disabled','deleted')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales_agent_plan_commissions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete restrict,
  plan text not null,
  commission_percent numeric(5,2) not null check (commission_percent >= 0 and commission_percent <= 100),
  updated_at timestamptz not null default now(),
  unique(agent_id, plan)
);

create table if not exists public.sales_agent_referrals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete restrict,
  store_id text not null unique references public.stores(id) on delete restrict,
  owner_uid uuid not null references auth.users(id) on delete restrict,
  referral_code text not null,
  created_at timestamptz not null default now()
);
create index if not exists sales_agent_referrals_agent_idx on public.sales_agent_referrals(agent_id);
create index if not exists sales_agent_referrals_owner_idx on public.sales_agent_referrals(owner_uid);

create table if not exists public.sales_agent_commissions (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete restrict,
  payment_request_id uuid not null unique references public.payment_requests(id) on delete restrict,
  store_id text not null references public.stores(id) on delete restrict,
  amount_usd numeric(12,2) not null check (amount_usd >= 0),
  commission_percent numeric(5,2) not null check (commission_percent >= 0 and commission_percent <= 100),
  commission_amount_usd numeric(12,2) not null check (commission_amount_usd >= 0),
  status text not null default 'available' check (status in ('available','reserved','paid','reversed')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists sales_agent_commissions_agent_status_idx on public.sales_agent_commissions(agent_id,status);

create table if not exists public.sales_agent_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete restrict,
  bank_name text not null,
  account_holder text not null,
  account_number text not null,
  currency text not null default 'NIO',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales_agent_withdrawals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete restrict,
  bank_account_id uuid not null references public.sales_agent_bank_accounts(id) on delete restrict,
  amount_usd numeric(12,2) not null check (amount_usd > 0),
  bank_name_snapshot text not null,
  account_holder_snapshot text not null,
  account_number_snapshot text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  admin_note text not null default '',
  payment_reference text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists sales_agent_withdrawals_agent_status_idx on public.sales_agent_withdrawals(agent_id,status);

alter table public.sales_agents enable row level security;
alter table public.sales_agent_plan_commissions enable row level security;
alter table public.sales_agent_referrals enable row level security;
alter table public.sales_agent_commissions enable row level security;
alter table public.sales_agent_bank_accounts enable row level security;
alter table public.sales_agent_withdrawals enable row level security;

drop policy if exists sales_agents_admin_all on public.sales_agents;
create policy sales_agents_admin_all on public.sales_agents for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agents_self_read on public.sales_agents;
create policy sales_agents_self_read on public.sales_agents for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists sales_agent_commissions_admin_all on public.sales_agent_commissions;
create policy sales_agent_commissions_admin_all on public.sales_agent_commissions for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agent_commissions_self_read on public.sales_agent_commissions;
create policy sales_agent_commissions_self_read on public.sales_agent_commissions for select to authenticated using (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())));

drop policy if exists sales_agent_referrals_admin_all on public.sales_agent_referrals;
create policy sales_agent_referrals_admin_all on public.sales_agent_referrals for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agent_referrals_self_read on public.sales_agent_referrals;
create policy sales_agent_referrals_self_read on public.sales_agent_referrals for select to authenticated using (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())));

drop policy if exists sales_agent_plan_commissions_admin_all on public.sales_agent_plan_commissions;
create policy sales_agent_plan_commissions_admin_all on public.sales_agent_plan_commissions for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agent_plan_commissions_self_read on public.sales_agent_plan_commissions;
create policy sales_agent_plan_commissions_self_read on public.sales_agent_plan_commissions for select to authenticated using (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())));

drop policy if exists sales_agent_bank_accounts_admin_all on public.sales_agent_bank_accounts;
create policy sales_agent_bank_accounts_admin_all on public.sales_agent_bank_accounts for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agent_bank_accounts_self_all on public.sales_agent_bank_accounts;
create policy sales_agent_bank_accounts_self_all on public.sales_agent_bank_accounts for all to authenticated
using (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())))
with check (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())));

drop policy if exists sales_agent_withdrawals_admin_all on public.sales_agent_withdrawals;
create policy sales_agent_withdrawals_admin_all on public.sales_agent_withdrawals for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists sales_agent_withdrawals_self_read on public.sales_agent_withdrawals;
create policy sales_agent_withdrawals_self_read on public.sales_agent_withdrawals for select to authenticated using (agent_id in (select id from public.sales_agents where user_id = (select auth.uid())));

create or replace function public.sales_agent_apply_referral(p_store_id text, p_referral_code text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_agent public.sales_agents%rowtype; v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'Autenticación requerida' using errcode='42501'; end if;
  if not exists (select 1 from public.stores where id=p_store_id and owner_uid=v_owner) then
    raise exception 'Tienda no encontrada o no pertenece a la cuenta';
  end if;
  if exists (select 1 from public.sales_agent_referrals where store_id=p_store_id) then return; end if;
  select * into v_agent from public.sales_agents where referral_code=upper(trim(p_referral_code)) and status='active' for share;
  if not found then raise exception 'Enlace de referido inválido o inactivo'; end if;
  insert into public.sales_agent_referrals(agent_id,store_id,owner_uid,referral_code)
  values(v_agent.id,p_store_id,v_owner,v_agent.referral_code)
  on conflict(store_id) do nothing;
end; $$;

create or replace function public.sales_agent_dashboard()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_agent public.sales_agents%rowtype; v_result jsonb;
begin
  select * into v_agent from public.sales_agents where user_id=auth.uid() and status='active';
  if not found then raise exception 'Acceso de agente no autorizado' using errcode='42501'; end if;
  select jsonb_build_object(
    'agent', jsonb_build_object('id',v_agent.id,'name',v_agent.name,'email',v_agent.email,'phone',v_agent.phone,'referral_code',v_agent.referral_code),
    'referrals',(select coalesce(jsonb_agg(jsonb_build_object('store_id',r.store_id,'store_name',s.store_name,'created_at',r.created_at) order by r.created_at desc),'[]'::jsonb) from public.sales_agent_referrals r join public.stores s on s.id=r.store_id where r.agent_id=v_agent.id),
    'commissions',(select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) from public.sales_agent_commissions c where c.agent_id=v_agent.id),
    'bank_accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'bank_name',b.bank_name,'account_holder',b.account_holder,'account_number',b.account_number,'currency',b.currency) order by b.created_at desc),'[]'::jsonb) from public.sales_agent_bank_accounts b where b.agent_id=v_agent.id),
    'withdrawals',(select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at desc),'[]'::jsonb) from public.sales_agent_withdrawals w where w.agent_id=v_agent.id)
  ) into v_result;
  return v_result;
end; $$;

create or replace function public.sales_agent_request_withdrawal(p_bank_account_id uuid, p_amount_usd numeric)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_agent_id uuid; v_account public.sales_agent_bank_accounts%rowtype; v_available numeric; v_id uuid;
begin
  select id into v_agent_id from public.sales_agents where user_id=auth.uid() and status='active' for update;
  if not found then raise exception 'Acceso de agente no autorizado' using errcode='42501'; end if;
  select * into v_account from public.sales_agent_bank_accounts where id=p_bank_account_id and agent_id=v_agent_id;
  if not found then raise exception 'Cuenta bancaria no válida'; end if;
  select coalesce(sum(commission_amount_usd),0) into v_available from public.sales_agent_commissions where agent_id=v_agent_id and status='available';
  v_available := v_available - coalesce((select sum(amount_usd) from public.sales_agent_withdrawals where agent_id=v_agent_id and status in ('pending','approved')),0);
  if p_amount_usd is null or p_amount_usd <= 0 or p_amount_usd > v_available then raise exception 'Saldo disponible insuficiente'; end if;
  insert into public.sales_agent_withdrawals(agent_id,bank_account_id,amount_usd,bank_name_snapshot,account_holder_snapshot,account_number_snapshot)
  values(v_agent_id,v_account.id,p_amount_usd,v_account.bank_name,v_account.account_holder,v_account.account_number)
  returning id into v_id;
  return v_id;
end; $$;

create or replace function public.admin_review_sales_agent_withdrawal(p_withdrawal_id uuid,p_decision text,p_note text default '',p_payment_reference text default '')
returns void language plpgsql security definer set search_path = ''
as $$
declare v_row public.sales_agent_withdrawals%rowtype;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  select * into v_row from public.sales_agent_withdrawals where id=p_withdrawal_id for update;
  if not found then raise exception 'Solicitud de retiro no encontrada'; end if;
  if v_row.status not in ('pending','approved') then raise exception 'La solicitud ya fue procesada'; end if;
  if p_decision not in ('approved','rejected','paid') then raise exception 'Decisión no válida'; end if;
  if p_decision='paid' and v_row.status<>'approved' then raise exception 'Primero debes aprobar el retiro'; end if;
  update public.sales_agent_withdrawals set status=p_decision,admin_note=left(coalesce(p_note,''),1000),
    payment_reference=left(coalesce(p_payment_reference,''),200),
    paid_at=case when p_decision='paid' then now() else paid_at end,updated_at=now() where id=p_withdrawal_id;
  if p_decision='paid' then
    update public.sales_agent_commissions set status='paid',paid_at=now()
    where agent_id=v_row.agent_id and status='available'
      and id in (select id from public.sales_agent_commissions where agent_id=v_row.agent_id and status='available' order by created_at limit 100000);
  end if;
end; $$;

revoke all on function public.sales_agent_apply_referral(text,text) from public;
grant execute on function public.sales_agent_apply_referral(text,text) to authenticated;
revoke all on function public.sales_agent_dashboard() from public;
grant execute on function public.sales_agent_dashboard() to authenticated;
revoke all on function public.sales_agent_request_withdrawal(uuid,numeric) from public;
grant execute on function public.sales_agent_request_withdrawal(uuid,numeric) to authenticated;
revoke all on function public.admin_review_sales_agent_withdrawal(uuid,text,text,text) from public;
grant execute on function public.admin_review_sales_agent_withdrawal(uuid,text,text,text) to authenticated;

create or replace function public.admin_approve_payment_request(p_request_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_req public.payment_requests%rowtype;
  v_base_expiry timestamptz;
  v_expires_at timestamptz;
  v_agent_id uuid;
  v_percent numeric(5,2);
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into v_req from public.payment_requests where id = p_request_id for update;
  if not found then raise exception 'Solicitud no encontrada' using errcode = 'P0002'; end if;
  if v_req.status <> 'pending' then raise exception 'La solicitud ya fue procesada' using errcode = 'P0001'; end if;

  if v_req.request_type = 'verification' then
    if not exists (select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='identity' and d.status='approved')
       or not exists (select 1 from public.store_verification_documents d where d.store_id=v_req.store_id and d.document_type='business_registration' and d.status='approved') then
      raise exception 'Primero debes aprobar el documento de identidad y el registro comercial de la tienda.';
    end if;
    select greatest(coalesce(s.verification_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry
      from public.stores s where s.id=v_req.store_id for update;
    if not found then raise exception 'Tienda no encontrada' using errcode='P0002'; end if;
    v_expires_at := v_base_expiry + pg_catalog.make_interval(months=>v_req.duration_months);
    update public.stores set is_verified=true,verification_expires_at=v_expires_at,updated_at=pg_catalog.now() where id=v_req.store_id;
    update public.payment_requests set status='approved',admin_note='Depósito verificado y documentos comerciales aprobados; insignia azul activada',updated_at=pg_catalog.now() where id=p_request_id;
    insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
    values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_VERIFICATION','payment_request',p_request_id::text,
      pg_catalog.format('Verificación aprobada ($%s USD · %s meses) para /tienda/%s hasta %s',v_req.amount_usd,v_req.duration_months,v_req.store_id,v_expires_at));
    return;
  end if;

  select greatest(coalesce(p.subscription_expires_at,pg_catalog.now()),pg_catalog.now()) into v_base_expiry from public.profiles p where p.uid=v_req.uid;
  v_expires_at := coalesce(v_base_expiry,pg_catalog.now()) + pg_catalog.make_interval(months=>v_req.duration_months);
  update public.payment_requests set status='approved',admin_note='Depósito verificado y suscripción activada',updated_at=pg_catalog.now() where id=p_request_id;
  update public.stores set status='active',published=true,plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now() where id=v_req.store_id;
  update public.store_settings set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.profiles set plan=v_req.plan,subscription_expires_at=v_expires_at,updated_at=pg_catalog.now() where uid=v_req.uid;
  update public.categories set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;
  update public.products set is_public=true,updated_at=pg_catalog.now() where store_id=v_req.store_id;

  select r.agent_id into v_agent_id from public.sales_agent_referrals r where r.store_id=v_req.store_id;
  if v_agent_id is not null then
    select c.commission_percent into v_percent from public.sales_agent_plan_commissions c
    where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan);
    if coalesce(v_percent,0)>0 then
      insert into public.sales_agent_commissions(agent_id,payment_request_id,store_id,amount_usd,commission_percent,commission_amount_usd,status)
      values(v_agent_id,p_request_id,v_req.store_id,v_req.amount_usd,v_percent,round(v_req.amount_usd*v_percent/100,2),'available')
      on conflict(payment_request_id) do nothing;
    end if;
  end if;

  insert into public.activity_logs(actor_uid,actor_email,action,target_type,target_id,details)
  values(auth.uid(),coalesce(auth.jwt()->>'email',''),'APPROVE_PAYMENT','payment_request',p_request_id::text,
    pg_catalog.format('Comprobante aprobado ($%s USD · %s meses · %s) y tienda /tienda/%s activada hasta %s',v_req.amount_usd,v_req.duration_months,v_req.plan,v_req.store_id,v_expires_at));
end;
$function$;

revoke all on function public.admin_approve_payment_request(uuid) from public;
grant execute on function public.admin_approve_payment_request(uuid) to authenticated;