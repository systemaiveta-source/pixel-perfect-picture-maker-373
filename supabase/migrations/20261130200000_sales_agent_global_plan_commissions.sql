-- Global promoter commission defaults by membership plan.
create table if not exists public.sales_agent_default_commissions (
  plan text primary key check (plan in ('free','pro','business','enterprise')),
  commission_percent numeric(5,2) not null check (commission_percent >= 0 and commission_percent <= 100),
  updated_at timestamptz not null default now(),
  updated_by uuid null references auth.users(id) on delete set null
);

alter table public.sales_agent_default_commissions enable row level security;
revoke all on public.sales_agent_default_commissions from anon, authenticated;
grant select on public.sales_agent_default_commissions to authenticated;

drop policy if exists "Platform admins read default sales commissions" on public.sales_agent_default_commissions;
create policy "Platform admins read default sales commissions"
on public.sales_agent_default_commissions for select to authenticated
using (coalesce(private.is_platform_admin(), false));

insert into public.sales_agent_default_commissions(plan, commission_percent)
values ('free',30),('pro',30),('business',30),('enterprise',30)
on conflict (plan) do nothing;

create or replace function public.admin_save_sales_agent_default_commissions(p_rates jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_plan text;
  v_percent numeric;
  v_saved integer := 0;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede modificar las comisiones.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(p_rates) <> 'object' then
    raise exception 'Debes enviar los porcentajes por plan.';
  end if;
  foreach v_plan in array array['free','pro','business','enterprise'] loop
    if not (p_rates ? v_plan) then
      raise exception 'Falta el porcentaje del plan %.', v_plan;
    end if;
    begin
      v_percent := (p_rates ->> v_plan)::numeric;
    exception when others then
      raise exception 'El porcentaje del plan % no es válido.', v_plan;
    end;
    if v_percent < 0 or v_percent > 100 then
      raise exception 'El porcentaje del plan % debe estar entre 0 y 100.', v_plan;
    end if;
    insert into public.sales_agent_default_commissions(plan,commission_percent,updated_at,updated_by)
    values(v_plan,v_percent,now(),auth.uid())
    on conflict(plan) do update
      set commission_percent=excluded.commission_percent,
          updated_at=excluded.updated_at,
          updated_by=excluded.updated_by;
    v_saved := v_saved + 1;
  end loop;
  return jsonb_build_object('saved',v_saved,'rates',p_rates);
end;
$function$;

revoke all on function public.admin_save_sales_agent_default_commissions(jsonb) from public, anon;
grant execute on function public.admin_save_sales_agent_default_commissions(jsonb) to authenticated;

-- Use the system-wide plan rate for future membership approvals. Existing
-- commission rows are immutable snapshots and are intentionally untouched.
do $patch$
declare
  v_def text;
  v_old text := $old$
    select c.commission_percent into v_percent from public.sales_agent_plan_commissions c
    where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan);
$old$;
  v_new text := $new$
    select c.commission_percent into v_percent from public.sales_agent_default_commissions c
    where lower(c.plan)=lower(v_req.plan);
    if not found then
      select c.commission_percent into v_percent from public.sales_agent_plan_commissions c
      where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan);
    end if;
$new$;
begin
  v_def := pg_get_functiondef('public.admin_approve_payment_request(uuid)'::regprocedure);
  if position(v_old in v_def)>0 then
    execute replace(v_def,v_old,v_new);
  elsif position('sales_agent_default_commissions' in v_def)=0 then
    raise exception 'No se encontró el bloque esperado de cálculo de comisión.';
  end if;
end;
$patch$;
