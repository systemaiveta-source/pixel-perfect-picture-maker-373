-- Closer Digital can only be used by an active commercial promoter explicitly enabled by General Admin.
create or replace function public.is_whatsapp_closer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.whatsapp_closers c
    join public.sales_agents a on a.user_id = c.user_id
    where c.user_id = auth.uid()
      and c.status = 'active'
      and a.status = 'active'
      and exists (
        select 1 from public.user_roles r
        where r.user_id = auth.uid() and r.role = 'sales_agent'
      )
  );
$;

revoke all on function public.is_whatsapp_closer() from public, anon;
grant execute on function public.is_whatsapp_closer() to authenticated;

-- Removing the commercial promoter role also disables their Closer Digital entitlement.
create or replace function public.admin_set_sales_agent_role(p_user_id uuid, p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user auth.users%rowtype;
  v_profile public.profiles%rowtype;
  v_agent public.sales_agents%rowtype;
  v_code text;
  v_name text;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede cambiar el rol de promotor.'
      using errcode = '42501';
  end if;
  if p_user_id is null or p_enabled is null then
    raise exception 'Usuario y acción son obligatorios.';
  end if;
  select * into v_user from auth.users where id = p_user_id;
  if not found then raise exception 'No existe una cuenta registrada con ese identificador.'; end if;

  if not p_enabled then
    update public.sales_agents
      set status = case when status in ('blocked','deleted') then status else 'disabled' end,
          updated_at = now()
      where user_id = p_user_id;
    update public.whatsapp_closers set status = 'disabled', updated_at = now() where user_id = p_user_id;
    delete from public.user_roles where user_id = p_user_id and role = 'sales_agent';
    return jsonb_build_object('enabled', false, 'user_id', p_user_id);
  end if;

  select * into v_profile from public.profiles where uid = p_user_id;
  v_name := coalesce(
    nullif(left(trim(coalesce(v_profile.owner_name, '')), 100), ''),
    nullif(left(trim(coalesce(v_user.raw_user_meta_data ->> 'full_name', '')), 100), ''),
    nullif(left(split_part(coalesce(v_user.email, ''), '@', 1), 100), ''),
    'Promotor'
  );
  if char_length(v_name) < 2 then v_name := 'Promotor'; end if;
  if exists (select 1 from public.sales_agents where user_id = p_user_id and status = 'deleted') then
    raise exception 'Este registro de promotor fue archivado. No se puede reactivar desde el cambio de rol.';
  end if;

  insert into public.user_roles(user_id, role) values (p_user_id, 'sales_agent')
    on conflict (user_id, role) do nothing;
  v_code := 'WS' || upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
  while exists (select 1 from public.sales_agents where referral_code = v_code) loop
    v_code := 'WS' || upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
  end loop;

  insert into public.sales_agents (user_id, name, email, phone, referral_code, status, created_by)
  values (p_user_id, v_name, coalesce(v_user.email, ''), coalesce(v_profile.whatsapp_number, ''), v_code, 'active', auth.uid())
  on conflict (user_id) do update
    set name = excluded.name, email = excluded.email,
        phone = case when excluded.phone <> '' then excluded.phone else public.sales_agents.phone end,
        status = case when public.sales_agents.status = 'blocked' then 'blocked' else 'active' end,
        updated_at = now()
  returning * into v_agent;

  insert into public.sales_agent_plan_commissions(agent_id, plan, commission_percent)
  values (v_agent.id, 'free', 30), (v_agent.id, 'pro', 30),
         (v_agent.id, 'business', 30), (v_agent.id, 'enterprise', 30)
  on conflict (agent_id, plan) do nothing;

  return jsonb_build_object('enabled', true, 'user_id', p_user_id, 'agent_id', v_agent.id,
    'referral_code', v_agent.referral_code, 'status', v_agent.status);
end;
$function$;

revoke all on function public.admin_set_sales_agent_role(uuid, boolean) from public, anon;
grant execute on function public.admin_set_sales_agent_role(uuid, boolean) to authenticated;
revoke all on function public.admin_set_whatsapp_closer_for_promoter(uuid, boolean, text[], text[]) from public, anon;
grant execute on function public.admin_set_whatsapp_closer_for_promoter(uuid, boolean, text[], text[]) to authenticated;
