-- Monthly, administrator-configured sales targets and bonuses for WhatsShop commercial executives.
-- Counts only the first approved subscription activation for each referred store.
-- Directory memberships and subscription renewals are intentionally excluded.

create table if not exists public.sales_agent_monthly_bonus_goals (
  subscription_plan_id text primary key
    check (subscription_plan_id in ('initial', 'gold', 'business', 'corporate')),
  plan_label text not null,
  target_stores integer not null default 0
    check (target_stores >= 0 and target_stores <= 100000),
  bonus_amount_nio numeric(12,2) not null default 0
    check (bonus_amount_nio >= 0 and bonus_amount_nio <= 1000000),
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.sales_agent_monthly_bonus_goals enable row level security;
revoke all on public.sales_agent_monthly_bonus_goals from anon, authenticated;
grant select on public.sales_agent_monthly_bonus_goals to authenticated;

drop policy if exists "Platform admins read monthly sales agent bonus goals" on public.sales_agent_monthly_bonus_goals;
create policy "Platform admins read monthly sales agent bonus goals"
on public.sales_agent_monthly_bonus_goals
for select to authenticated
using (coalesce(private.is_platform_admin(), false));

insert into public.sales_agent_monthly_bonus_goals
  (subscription_plan_id, plan_label, target_stores, bonus_amount_nio, is_active)
values
  ('initial', 'Tienda', 0, 0, true),
  ('gold', 'Tienda + POS', 0, 0, true),
  ('business', 'Tienda + POS + Contabilidad', 0, 0, true),
  ('corporate', 'Empresarial completo', 0, 0, true)
on conflict (subscription_plan_id) do nothing;

do $realtime$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sales_agent_monthly_bonus_goals'
  ) then
    alter publication supabase_realtime add table public.sales_agent_monthly_bonus_goals;
  end if;
end;
$realtime$;

create or replace function public.admin_save_sales_agent_monthly_bonus_goals(p_goals jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item jsonb;
  v_plan_id text;
  v_target integer;
  v_bonus numeric(12,2);
  v_active boolean;
  v_saved integer := 0;
  v_seen text[] := array[]::text[];
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede configurar los bonos mensuales.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(p_goals) is distinct from 'array' then
    raise exception 'Debes enviar la configuración de los cuatro planes.';
  end if;
  if jsonb_array_length(p_goals) <> 4 then
    raise exception 'Debes enviar exactamente cuatro metas, una por cada plan.';
  end if;

  for v_item in select value from jsonb_array_elements(p_goals)
  loop
    v_plan_id := v_item->>'subscription_plan_id';
    if v_plan_id is null or v_plan_id not in ('initial', 'gold', 'business', 'corporate') then
      raise exception 'El plan indicado no es válido.';
    end if;
    if v_plan_id = any(v_seen) then
      raise exception 'No puedes repetir un plan.';
    end if;
    v_seen := array_append(v_seen, v_plan_id);

    begin
      v_target := (v_item->>'target_stores')::integer;
      v_bonus := (v_item->>'bonus_amount_nio')::numeric;
    exception when others then
      raise exception 'La cantidad de comercios o el monto del bono no es válido para el plan %.', v_plan_id;
    end;
    if v_target < 0 or v_target > 100000 or v_bonus < 0 or v_bonus > 1000000 then
      raise exception 'La meta o el bono del plan % está fuera del rango permitido.', v_plan_id;
    end if;
    v_active := coalesce((v_item->>'is_active')::boolean, true);

    update public.sales_agent_monthly_bonus_goals
       set target_stores = v_target,
           bonus_amount_nio = v_bonus,
           is_active = v_active,
           updated_at = now(),
           updated_by = auth.uid()
     where subscription_plan_id = v_plan_id;

    if not found then
      raise exception 'No existe la configuración inicial del plan %.', v_plan_id;
    end if;
    v_saved := v_saved + 1;
  end loop;

  if v_saved <> 4 then raise exception 'No se guardaron las cuatro metas.'; end if;
  return jsonb_build_object('saved', v_saved);
end;
$function$;

revoke all on function public.admin_save_sales_agent_monthly_bonus_goals(jsonb) from public, anon;
grant execute on function public.admin_save_sales_agent_monthly_bonus_goals(jsonb) to authenticated;

create or replace function public.sales_agent_monthly_bonus_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_agent_id uuid;
  v_month_start timestamp without time zone;
  v_month_end timestamp without time zone;
  v_result jsonb;
begin
  select sa.id into v_agent_id
  from public.sales_agents sa
  join public.user_roles ur on ur.user_id = sa.user_id and ur.role = 'sales_agent'
  where sa.user_id = auth.uid()
    and sa.status = 'active';

  if auth.uid() is null or v_agent_id is null then
    raise exception 'Acceso de ejecutivo comercial no autorizado.'
      using errcode = '42501';
  end if;

  v_month_start := date_trunc('month', now() at time zone 'America/Managua');
  v_month_end := v_month_start + interval '1 month';

  with first_approved_activation as (
    select distinct on (pr.store_id)
      pr.store_id,
      pr.subscription_plan_id,
      pr.updated_at at time zone 'America/Managua' as approved_at_local
    from public.payment_requests pr
    where pr.status = 'approved'
      and pr.request_type = 'subscription'
    order by pr.store_id, pr.updated_at asc, pr.created_at asc
  ),
  monthly_counts as (
    select first_activation.subscription_plan_id, count(*)::integer as store_count
    from first_approved_activation first_activation
    join public.sales_agent_referrals referral
      on referral.store_id = first_activation.store_id
     and referral.agent_id = v_agent_id
    where first_activation.subscription_plan_id in ('initial', 'gold', 'business', 'corporate')
      and first_activation.approved_at_local >= v_month_start
      and first_activation.approved_at_local < v_month_end
    group by first_activation.subscription_plan_id
  )
  select jsonb_build_object(
    'month', to_char(v_month_start, 'YYYY-MM'),
    'workdays', 26,
    'daily_target', 20,
    'monthly_reference_target', 520,
    'goals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'subscription_plan_id', goal.subscription_plan_id,
        'plan_label', goal.plan_label,
        'target_stores', goal.target_stores,
        'bonus_amount_nio', goal.bonus_amount_nio,
        'current_stores', coalesce(counts.store_count, 0),
        'remaining_stores', greatest(goal.target_stores - coalesce(counts.store_count, 0), 0),
        'progress_percent', case
          when goal.target_stores > 0 then least(100, round(coalesce(counts.store_count, 0)::numeric * 100 / goal.target_stores, 1))
          else 0
        end,
        'completed', goal.target_stores > 0 and coalesce(counts.store_count, 0) >= goal.target_stores,
        'is_active', goal.is_active
      ) order by case goal.subscription_plan_id
        when 'initial' then 1 when 'gold' then 2 when 'business' then 3 else 4 end), '[]'::jsonb)
      from public.sales_agent_monthly_bonus_goals goal
      left join monthly_counts counts
        on counts.subscription_plan_id = goal.subscription_plan_id
    )
  ) into v_result;

  return v_result;
end;
$function$;

revoke all on function public.sales_agent_monthly_bonus_progress() from public, anon;
grant execute on function public.sales_agent_monthly_bonus_progress() to authenticated;
