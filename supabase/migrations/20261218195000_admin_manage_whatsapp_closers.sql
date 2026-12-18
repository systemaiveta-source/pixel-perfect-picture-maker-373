-- Admin-only removal of a WhatsShop Closer Digital assignment.
-- Preserve the auth account, sales-agent role, referrals and commissions.
-- Unassign prospect records before deleting the closer; interaction history
-- follows the existing FK cascade and is removed with the closer assignment.
create or replace function public.admin_delete_whatsapp_closer(p_closer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_unassigned integer;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select display_name into v_name
  from public.whatsapp_closers
  where id = p_closer_id
  for update;

  if not found then
    raise exception 'Closer no encontrado' using errcode = 'P0002';
  end if;

  update public.whatsapp_business_leads
  set assigned_closer_id = null, updated_at = now()
  where assigned_closer_id = p_closer_id;
  get diagnostics v_unassigned = row_count;

  delete from public.whatsapp_closers where id = p_closer_id;

  insert into public.activity_logs(actor_uid, actor_email, action, target_type, target_id, details)
  values (
    auth.uid(),
    coalesce(auth.jwt()->>'email', ''),
    'DELETE_WHATSAPP_CLOSER',
    'whatsapp_closer',
    p_closer_id::text,
    format('Closer %s eliminado del equipo; %s prospectos quedaron sin asignar. Cuenta y rol de promotor conservados.', v_name, v_unassigned)
  );

  return jsonb_build_object('deleted', true, 'unassigned_leads', v_unassigned);
end;
$$;

revoke all on function public.admin_delete_whatsapp_closer(uuid) from public;
grant execute on function public.admin_delete_whatsapp_closer(uuid) to authenticated;
