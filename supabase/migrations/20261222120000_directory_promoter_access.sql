-- Exclusive promoter access to register independent businesses in the National Directory.
-- Promoters can submit records only; administrators retain approval, membership and publication control.

alter table public.sales_agents
  add column if not exists directory_access_enabled boolean not null default false,
  add column if not exists directory_access_granted_at timestamptz,
  add column if not exists directory_access_granted_by uuid references auth.users(id) on delete set null;

create or replace function public.is_directory_promoter()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.sales_agents sa on sa.user_id = ur.user_id
    where ur.user_id = (select auth.uid())
      and ur.role = 'sales_agent'
      and sa.status = 'active'
      and sa.directory_access_enabled = true
  );
$$;

revoke all on function public.is_directory_promoter() from public;
grant execute on function public.is_directory_promoter() to authenticated;

create or replace function public.admin_set_directory_promoter_access(
  p_user_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent public.sales_agents%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede habilitar el registro del Directorio.'
      using errcode = '42501';
  end if;
  if p_user_id is null or p_enabled is null then
    raise exception 'Usuario y acción son obligatorios.';
  end if;

  select * into v_agent
  from public.sales_agents
  where user_id = p_user_id
  for update;

  if not found or v_agent.status <> 'active'
     or not exists (
       select 1 from public.user_roles
       where user_id = p_user_id and role = 'sales_agent'
     ) then
    raise exception 'Solo se puede habilitar a un promotor comercial activo.';
  end if;

  update public.sales_agents
  set directory_access_enabled = p_enabled,
      directory_access_granted_at = case when p_enabled then now() else null end,
      directory_access_granted_by = case when p_enabled then auth.uid() else null end,
      updated_at = now()
  where user_id = p_user_id;

  return jsonb_build_object(
    'enabled', p_enabled,
    'user_id', p_user_id,
    'agent_id', v_agent.id
  );
end;
$$;

revoke all on function public.admin_set_directory_promoter_access(uuid, boolean) from public;
grant execute on function public.admin_set_directory_promoter_access(uuid, boolean) to authenticated;

create or replace function public.reset_directory_access_when_promoter_inactive()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('blocked', 'disabled', 'deleted') then
    new.directory_access_enabled := false;
    new.directory_access_granted_at := null;
    new.directory_access_granted_by := null;
  end if;
  return new;
end;
$$;

drop trigger if exists sales_agents_reset_directory_access on public.sales_agents;
create trigger sales_agents_reset_directory_access
before update of status on public.sales_agents
for each row
when (new.status is distinct from old.status)
execute function public.reset_directory_access_when_promoter_inactive();

drop policy if exists business_directory_promoter_select_own on public.business_directory_entries;
create policy business_directory_promoter_select_own
  on public.business_directory_entries
  for select to authenticated
  using (
    public.is_directory_promoter()
    and created_by = (select auth.uid())
    and store_id is null
  );

drop policy if exists business_directory_promoter_insert_own on public.business_directory_entries;
create policy business_directory_promoter_insert_own
  on public.business_directory_entries
  for insert to authenticated
  with check (
    public.is_directory_promoter()
    and created_by = (select auth.uid())
    and store_id is null
    and membership_status = 'pending'
    and is_published = false
    and membership_started_at is null
    and membership_expires_at is null
    and last_payment_amount_usd is null
  );

drop policy if exists business_directory_promoter_logos_upload on storage.objects;
create policy business_directory_promoter_logos_upload
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'business-directory-logos'
    and public.is_directory_promoter()
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
