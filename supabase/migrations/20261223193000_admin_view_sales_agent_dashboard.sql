-- Allow platform administrators to inspect an individual sales agent dashboard without impersonating the agent.
create or replace function public.admin_sales_agent_dashboard(p_agent_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_agent public.sales_agents%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede consultar el panel de un agente.'
      using errcode = '42501';
  end if;
  if p_agent_user_id is null then
    raise exception 'Selecciona un agente comercial.';
  end if;

  select * into v_agent
  from public.sales_agents
  where user_id = p_agent_user_id;

  if not found then
    raise exception 'No se encontró el agente comercial solicitado.';
  end if;

  select jsonb_build_object(
    'agent', jsonb_build_object(
      'id', v_agent.id,
      'name', v_agent.name,
      'email', v_agent.email,
      'phone', v_agent.phone,
      'referral_code', v_agent.referral_code
    ),
    'referrals', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'store_id', r.store_id,
        'store_name', s.store_name,
        'created_at', r.created_at
      ) order by r.created_at desc), '[]'::jsonb)
      from public.sales_agent_referrals r
      join public.stores s on s.id = r.store_id
      where r.agent_id = v_agent.id
    ),
    'commissions', (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc), '[]'::jsonb)
      from public.sales_agent_commissions c
      where c.agent_id = v_agent.id
    ),
    'bank_accounts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', b.id,
        'bank_name', b.bank_name,
        'account_holder', b.account_holder,
        'account_number', b.account_number,
        'currency', b.currency
      ) order by b.created_at desc), '[]'::jsonb)
      from public.sales_agent_bank_accounts b
      where b.agent_id = v_agent.id
    ),
    'withdrawals', (
      select coalesce(jsonb_agg(to_jsonb(w) order by w.created_at desc), '[]'::jsonb)
      from public.sales_agent_withdrawals w
      where w.agent_id = v_agent.id
    )
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.admin_sales_agent_dashboard(uuid) from public;
grant execute on function public.admin_sales_agent_dashboard(uuid) to authenticated;
