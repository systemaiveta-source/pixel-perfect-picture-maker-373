create or replace function public.admin_grant_store_membership(
  p_store_id text,
  p_plan text,
  p_duration_months integer
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store public.stores%rowtype;
  v_expires_at timestamptz;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  if p_plan not in ('free','pro','business','enterprise') then
    raise exception 'Plan de membresía no válido' using errcode = '22023';
  end if;
  if p_duration_months not in (1,3,6,12) then
    raise exception 'La duración debe ser 1, 3, 6 o 12 meses' using errcode = '22023';
  end if;

  select * into v_store
  from public.stores
  where id = p_store_id
  for update;

  if not found then
    raise exception 'Tienda no encontrada' using errcode = 'P0002';
  end if;

  v_expires_at := greatest(coalesce(v_store.subscription_expires_at, now()), now())
    + make_interval(months => p_duration_months);

  update public.stores
  set plan = p_plan,
      subscription_expires_at = v_expires_at,
      is_trial = false,
      status = 'active',
      published = true,
      suspension_message = '',
      updated_at = now()
  where id = p_store_id;

  update public.profiles
  set plan = p_plan,
      subscription_expires_at = v_expires_at,
      updated_at = now()
  where uid = v_store.owner_uid;

  update public.store_settings
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  update public.categories
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  update public.products
  set is_public = true, updated_at = now()
  where store_id = p_store_id;

  insert into public.activity_logs (actor_uid, actor_email, action, target_type, target_id, details)
  values (
    auth.uid(),
    coalesce(auth.jwt() ->> 'email', ''),
    'ADMIN_GRANT_STORE_MEMBERSHIP',
    'store',
    p_store_id,
    format('Membresía manual asignada: plan=%s, duración=%s meses, vence=%s', p_plan, p_duration_months, v_expires_at)
  );

  return v_expires_at;
end;
$$;

revoke all on function public.admin_grant_store_membership(text,text,integer) from public;
revoke all on function public.admin_grant_store_membership(text,text,integer) from anon;
grant execute on function public.admin_grant_store_membership(text,text,integer) to authenticated;