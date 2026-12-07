-- Enable Closer Digital as an additional capability on an existing active promoter account.
-- The promoter identity, referral code, commission history and dashboard remain unchanged.
create or replace function public.admin_set_whatsapp_closer_for_promoter(
  p_user_id uuid,
  p_enabled boolean,
  p_categories text[] default '{}',
  p_departments text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent public.sales_agents%rowtype;
  v_profile public.profiles%rowtype;
  v_user auth.users%rowtype;
  v_name text;
  v_closer public.whatsapp_closers%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede habilitar o retirar Closer Digital.'
      using errcode = '42501';
  end if;
  if p_user_id is null or p_enabled is null then
    raise exception 'Selecciona un promotor y una acción válida.';
  end if;

  if not p_enabled then
    update public.whatsapp_closers
      set status = 'disabled', updated_at = now()
      where user_id = p_user_id;
    return jsonb_build_object('enabled', false, 'user_id', p_user_id);
  end if;

  select * into v_agent
    from public.sales_agents
    where user_id = p_user_id and status = 'active';
  if not found then
    raise exception 'Solo se puede habilitar Closer Digital a un promotor activo.';
  end if;

  select * into v_user from auth.users where id = p_user_id;
  select * into v_profile from public.profiles where uid = p_user_id;
  v_name := coalesce(
    nullif(left(trim(coalesce(v_agent.name, '')), 100), ''),
    nullif(left(trim(coalesce(v_profile.owner_name, '')), 100), ''),
    nullif(left(split_part(coalesce(v_user.email, ''), '@', 1), 100), ''),
    'Closer'
  );

  insert into public.whatsapp_closers(user_id, display_name, status, categories, departments)
  values (
    p_user_id, v_name, 'active',
    coalesce(p_categories, '{}'), coalesce(p_departments, '{}')
  )
  on conflict (user_id) do update
    set display_name = excluded.display_name,
        status = 'active',
        categories = excluded.categories,
        departments = excluded.departments,
        updated_at = now()
  returning * into v_closer;

  return jsonb_build_object(
    'enabled', true,
    'user_id', p_user_id,
    'closer_id', v_closer.id,
    'display_name', v_closer.display_name,
    'status', v_closer.status
  );
end;
$$;

revoke all on function public.admin_set_whatsapp_closer_for_promoter(uuid, boolean, text[], text[]) from public;
grant execute on function public.admin_set_whatsapp_closer_for_promoter(uuid, boolean, text[], text[]) to authenticated;
