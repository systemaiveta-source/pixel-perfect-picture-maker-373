-- Accumulative commercial goals with immediately claimable NIO bonus awards.
-- Each completed goal cycle is snapshotted once and can be requested for payout at once.

create table if not exists public.sales_agent_goal_bonus_awards (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.sales_agents(id) on delete cascade,
  subscription_plan_id text not null check (subscription_plan_id in ('initial','gold','business','corporate')),
  plan_label text not null,
  cycle_number integer not null check (cycle_number > 0),
  target_stores integer not null check (target_stores > 0),
  bonus_amount_nio numeric(12,2) not null check (bonus_amount_nio >= 0),
  status text not null default 'available' check (status in ('available','requested','paid')),
  awarded_at timestamptz not null default now(),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (agent_id, subscription_plan_id, cycle_number)
);

create index if not exists sales_agent_goal_bonus_awards_agent_status_idx
  on public.sales_agent_goal_bonus_awards(agent_id, status, awarded_at desc);
alter table public.sales_agent_goal_bonus_awards enable row level security;
revoke all on public.sales_agent_goal_bonus_awards from anon, authenticated;

alter table public.sales_agent_withdrawals
  add column if not exists amount_nio numeric(12,2),
  add column if not exists payout_type text not null default 'commission'
    check (payout_type in ('commission','goal_bonus')),
  add column if not exists goal_bonus_award_id uuid
    references public.sales_agent_goal_bonus_awards(id) on delete restrict;

create unique index if not exists sales_agent_withdrawals_goal_bonus_award_uidx
  on public.sales_agent_withdrawals(goal_bonus_award_id)
  where goal_bonus_award_id is not null;

create or replace function private.sync_sales_agent_goal_bonus_awards(p_agent_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $function$
declare v_inserted integer := 0;
begin
  if p_agent_id is null then return 0; end if;
  with first_approved_activation as (
    select distinct on (pr.store_id) pr.store_id, pr.subscription_plan_id
    from public.payment_requests pr
    where pr.status = 'approved' and pr.request_type = 'subscription'
    order by pr.store_id, pr.updated_at asc, pr.created_at asc
  ), plan_counts as (
    select activation.subscription_plan_id, count(*)::integer as store_count
    from first_approved_activation activation
    join public.sales_agent_referrals referral
      on referral.store_id = activation.store_id and referral.agent_id = p_agent_id
    where activation.subscription_plan_id in ('initial','gold','business','corporate')
    group by activation.subscription_plan_id
  ), completed_cycles as (
    select goal.subscription_plan_id, goal.plan_label, goal.target_stores, goal.bonus_amount_nio,
      floor(coalesce(counts.store_count,0)::numeric / goal.target_stores)::integer as cycles
    from public.sales_agent_monthly_bonus_goals goal
    left join plan_counts counts on counts.subscription_plan_id = goal.subscription_plan_id
    where goal.is_active = true and goal.target_stores > 0
  )
  insert into public.sales_agent_goal_bonus_awards
    (agent_id, subscription_plan_id, plan_label, cycle_number, target_stores, bonus_amount_nio)
  select p_agent_id, cycles.subscription_plan_id, cycles.plan_label, cycle_number,
    cycles.target_stores, cycles.bonus_amount_nio
  from completed_cycles cycles
  cross join lateral generate_series(1, cycles.cycles) as cycle_number
  on conflict (agent_id, subscription_plan_id, cycle_number) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$function$;
revoke all on function private.sync_sales_agent_goal_bonus_awards(uuid) from public, anon, authenticated;

create or replace function public.sales_agent_sync_goal_bonus_on_payment()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_agent_id uuid;
begin
  if new.status = 'approved' and new.request_type = 'subscription' and new.store_id is not null then
    select referral.agent_id into v_agent_id
    from public.sales_agent_referrals referral where referral.store_id = new.store_id limit 1;
    if v_agent_id is not null then
      perform private.sync_sales_agent_goal_bonus_awards(v_agent_id);
    end if;
  end if;
  return new;
end;
$function$;
revoke all on function public.sales_agent_sync_goal_bonus_on_payment() from public, anon, authenticated;
drop trigger if exists sales_agent_goal_bonus_payment_approved on public.payment_requests;
create trigger sales_agent_goal_bonus_payment_approved
after insert or update of status, request_type, store_id, subscription_plan_id
on public.payment_requests for each row
execute function public.sales_agent_sync_goal_bonus_on_payment();

create or replace function public.sales_agent_monthly_bonus_progress()
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare v_agent_id uuid; v_result jsonb;
begin
  select sa.id into v_agent_id
  from public.sales_agents sa
  join public.user_roles ur on ur.user_id = sa.user_id and ur.role = 'sales_agent'
  where sa.user_id = auth.uid() and sa.status = 'active';
  if auth.uid() is null or v_agent_id is null then
    raise exception 'Acceso de ejecutivo comercial no autorizado.' using errcode = '42501';
  end if;
  perform private.sync_sales_agent_goal_bonus_awards(v_agent_id);

  with first_approved_activation as (
    select distinct on (pr.store_id) pr.store_id, pr.subscription_plan_id
    from public.payment_requests pr
    where pr.status = 'approved' and pr.request_type = 'subscription'
    order by pr.store_id, pr.updated_at asc, pr.created_at asc
  ), all_time_counts as (
    select activation.subscription_plan_id, count(*)::integer as store_count
    from first_approved_activation activation
    join public.sales_agent_referrals referral
      on referral.store_id = activation.store_id and referral.agent_id = v_agent_id
    where activation.subscription_plan_id in ('initial','gold','business','corporate')
    group by activation.subscription_plan_id
  )
  select jsonb_build_object(
    'workdays', 26, 'daily_target', 20, 'monthly_reference_target', 520,
    'tracking_mode', 'accumulative',
    'goals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'subscription_plan_id', goal.subscription_plan_id,
        'plan_label', goal.plan_label,
        'target_stores', goal.target_stores,
        'bonus_amount_nio', goal.bonus_amount_nio,
        'current_stores', coalesce(counts.store_count,0),
        'cycle_stores', case when goal.target_stores > 0 then mod(coalesce(counts.store_count,0),goal.target_stores) else 0 end,
        'remaining_stores', case
          when goal.target_stores > 0 and coalesce(counts.store_count,0) > 0
            then goal.target_stores - mod(coalesce(counts.store_count,0),goal.target_stores)
          when goal.target_stores > 0 then goal.target_stores else 0 end,
        'progress_percent', case when goal.target_stores > 0
          then round(mod(coalesce(counts.store_count,0),goal.target_stores)::numeric*100/goal.target_stores,1) else 0 end,
        'completed_cycles', case when goal.target_stores > 0
          then floor(coalesce(counts.store_count,0)::numeric/goal.target_stores)::integer else 0 end,
        'completed', goal.target_stores > 0 and coalesce(counts.store_count,0) > 0
          and mod(coalesce(counts.store_count,0),goal.target_stores) = 0,
        'is_active', goal.is_active
      ) order by case goal.subscription_plan_id when 'initial' then 1 when 'gold' then 2 when 'business' then 3 else 4 end),'[]'::jsonb)
      from public.sales_agent_monthly_bonus_goals goal
      left join all_time_counts counts on counts.subscription_plan_id = goal.subscription_plan_id
    ),
    'available_bonus_nio', coalesce((
      select sum(award.bonus_amount_nio) from public.sales_agent_goal_bonus_awards award
      where award.agent_id = v_agent_id and award.status = 'available'
    ),0),
    'awards', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', award.id, 'subscription_plan_id', award.subscription_plan_id,
        'plan_label', award.plan_label, 'cycle_number', award.cycle_number,
        'target_stores', award.target_stores, 'bonus_amount_nio', award.bonus_amount_nio,
        'status', award.status, 'awarded_at', award.awarded_at, 'paid_at', award.paid_at
      ) order by award.awarded_at desc),'[]'::jsonb)
      from public.sales_agent_goal_bonus_awards award where award.agent_id = v_agent_id
    )
  ) into v_result;
  return v_result;
end;
$function$;
revoke all on function public.sales_agent_monthly_bonus_progress() from public, anon;
grant execute on function public.sales_agent_monthly_bonus_progress() to authenticated;

create or replace function public.sales_agent_request_goal_bonus_payout(p_award_id uuid, p_bank_account_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_agent_id uuid;
  v_award public.sales_agent_goal_bonus_awards%rowtype;
  v_account public.sales_agent_bank_accounts%rowtype;
  v_withdrawal_id uuid;
begin
  select id into v_agent_id from public.sales_agents
  where user_id = auth.uid() and status = 'active' for update;
  if auth.uid() is null or v_agent_id is null then
    raise exception 'Acceso de ejecutivo comercial no autorizado.' using errcode = '42501';
  end if;
  select * into v_award from public.sales_agent_goal_bonus_awards
  where id = p_award_id and agent_id = v_agent_id for update;
  if not found or v_award.status <> 'available' then
    raise exception 'Este bono no está disponible para cobro o ya tiene una solicitud.';
  end if;
  select * into v_account from public.sales_agent_bank_accounts
  where id = p_bank_account_id and agent_id = v_agent_id;
  if not found then raise exception 'Selecciona una cuenta bancaria válida.'; end if;
  insert into public.sales_agent_withdrawals (
    agent_id, bank_account_id, amount_usd, amount_nio, payout_type, goal_bonus_award_id,
    bank_name_snapshot, account_holder_snapshot, account_number_snapshot
  ) values (
    v_agent_id, v_account.id, round(v_award.bonus_amount_nio/37.0,2), v_award.bonus_amount_nio,
    'goal_bonus', v_award.id, v_account.bank_name, v_account.account_holder, v_account.account_number
  ) returning id into v_withdrawal_id;
  update public.sales_agent_goal_bonus_awards set status = 'requested' where id = v_award.id;
  return v_withdrawal_id;
end;
$function$;
revoke all on function public.sales_agent_request_goal_bonus_payout(uuid,uuid) from public, anon;
grant execute on function public.sales_agent_request_goal_bonus_payout(uuid,uuid) to authenticated;

create or replace function public.sales_agent_request_withdrawal(p_bank_account_id uuid, p_amount_usd numeric)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_agent_id uuid; v_account public.sales_agent_bank_accounts%rowtype; v_available numeric; v_id uuid;
begin
  select id into v_agent_id from public.sales_agents
  where user_id = auth.uid() and status = 'active' for update;
  if not found then raise exception 'Acceso de agente no autorizado' using errcode='42501'; end if;
  select * into v_account from public.sales_agent_bank_accounts
  where id = p_bank_account_id and agent_id = v_agent_id;
  if not found then raise exception 'Cuenta bancaria no válida'; end if;
  select coalesce(sum(commission_amount_usd),0) into v_available
  from public.sales_agent_commissions where agent_id = v_agent_id and status = 'available';
  v_available := v_available - coalesce((
    select sum(amount_usd) from public.sales_agent_withdrawals
    where agent_id = v_agent_id and status in ('pending','approved','paid')
      and coalesce(payout_type,'commission') = 'commission'
  ),0);
  if p_amount_usd is null or p_amount_usd <= 0 or p_amount_usd > v_available then
    raise exception 'Saldo disponible insuficiente';
  end if;
  insert into public.sales_agent_withdrawals (
    agent_id, bank_account_id, amount_usd, amount_nio, payout_type,
    bank_name_snapshot, account_holder_snapshot, account_number_snapshot
  ) values (
    v_agent_id, v_account.id, p_amount_usd, round(p_amount_usd*37,2), 'commission',
    v_account.bank_name, v_account.account_holder, v_account.account_number
  ) returning id into v_id;
  return v_id;
end;
$function$;
revoke all on function public.sales_agent_request_withdrawal(uuid,numeric) from public, anon;
grant execute on function public.sales_agent_request_withdrawal(uuid,numeric) to authenticated;

create or replace function public.admin_review_sales_agent_withdrawal(
  p_withdrawal_id uuid, p_decision text, p_note text default '', p_payment_reference text default ''
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_row public.sales_agent_withdrawals%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(),false) then
    raise exception 'No autorizado' using errcode='42501';
  end if;
  select * into v_row from public.sales_agent_withdrawals where id = p_withdrawal_id for update;
  if not found then raise exception 'Solicitud de retiro no encontrada'; end if;
  if v_row.status not in ('pending','approved') then raise exception 'La solicitud ya fue procesada'; end if;
  if p_decision not in ('approved','rejected','paid') then raise exception 'Decisión no válida'; end if;
  if p_decision = 'paid' and v_row.status <> 'approved' then
    raise exception 'Primero debes aprobar el retiro';
  end if;
  update public.sales_agent_withdrawals set status = p_decision,
    admin_note = left(coalesce(p_note,''),1000),
    payment_reference = left(coalesce(p_payment_reference,''),200),
    paid_at = case when p_decision = 'paid' then now() else paid_at end,
    updated_at = now()
  where id = p_withdrawal_id;
  if v_row.payout_type = 'goal_bonus' and v_row.goal_bonus_award_id is not null then
    update public.sales_agent_goal_bonus_awards
    set status = case when p_decision = 'paid' then 'paid' when p_decision = 'rejected' then 'available' else 'requested' end,
        paid_at = case when p_decision = 'paid' then now() else null end
    where id = v_row.goal_bonus_award_id;
  end if;
end;
$function$;
revoke all on function public.admin_review_sales_agent_withdrawal(uuid,text,text,text) from public, anon;
grant execute on function public.admin_review_sales_agent_withdrawal(uuid,text,text,text) to authenticated;

-- NIO-only account validation and retry-safe release of rejected bonus requests.
create or replace function public.sales_agent_request_goal_bonus_payout(p_award_id uuid, p_bank_account_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare v_agent_id uuid; v_award public.sales_agent_goal_bonus_awards%rowtype; v_account public.sales_agent_bank_accounts%rowtype; v_withdrawal_id uuid;
begin
  select id into v_agent_id from public.sales_agents where user_id=auth.uid() and status='active' for update;
  if auth.uid() is null or v_agent_id is null then raise exception 'Acceso de ejecutivo comercial no autorizado.' using errcode='42501'; end if;
  select * into v_award from public.sales_agent_goal_bonus_awards where id=p_award_id and agent_id=v_agent_id for update;
  if not found or v_award.status<>'available' then raise exception 'Este bono no está disponible para cobro o ya tiene una solicitud.'; end if;
  select * into v_account from public.sales_agent_bank_accounts where id=p_bank_account_id and agent_id=v_agent_id;
  if not found then raise exception 'Selecciona una cuenta bancaria válida.'; end if;
  if upper(coalesce(v_account.currency,''))<>'NIO' then raise exception 'Para cobrar bonos en córdobas, registra y selecciona una cuenta bancaria en NIO.'; end if;
  insert into public.sales_agent_withdrawals(agent_id,bank_account_id,amount_usd,amount_nio,payout_type,goal_bonus_award_id,bank_name_snapshot,account_holder_snapshot,account_number_snapshot)
  values(v_agent_id,v_account.id,round(v_award.bonus_amount_nio/37.0,2),v_award.bonus_amount_nio,'goal_bonus',v_award.id,v_account.bank_name,v_account.account_holder,v_account.account_number)
  returning id into v_withdrawal_id;
  update public.sales_agent_goal_bonus_awards set status='requested' where id=v_award.id;
  return v_withdrawal_id;
end;
$function$;

create or replace function public.admin_review_sales_agent_withdrawal(p_withdrawal_id uuid,p_decision text,p_note text default '',p_payment_reference text default '')
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_row public.sales_agent_withdrawals%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  select * into v_row from public.sales_agent_withdrawals where id=p_withdrawal_id for update;
  if not found then raise exception 'Solicitud de retiro no encontrada'; end if;
  if v_row.status not in ('pending','approved') then raise exception 'La solicitud ya fue procesada'; end if;
  if p_decision not in ('approved','rejected','paid') then raise exception 'Decisión no válida'; end if;
  if p_decision='paid' and v_row.status<>'approved' then raise exception 'Primero debes aprobar el retiro'; end if;
  update public.sales_agent_withdrawals set status=p_decision,admin_note=left(coalesce(p_note,''),1000),payment_reference=left(coalesce(p_payment_reference,''),200),paid_at=case when p_decision='paid' then now() else paid_at end,updated_at=now() where id=p_withdrawal_id;
  if v_row.payout_type='goal_bonus' and v_row.goal_bonus_award_id is not null then
    update public.sales_agent_goal_bonus_awards set status=case when p_decision='paid' then 'paid' when p_decision='rejected' then 'available' else 'requested' end,paid_at=case when p_decision='paid' then now() else null end where id=v_row.goal_bonus_award_id;
    if p_decision='rejected' then update public.sales_agent_withdrawals set goal_bonus_award_id=null where id=p_withdrawal_id; end if;
  end if;
end;
$function$;
