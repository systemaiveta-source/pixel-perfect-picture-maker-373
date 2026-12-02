alter table public.store_access_roles
  add column if not exists store_id text references public.stores(id) on delete cascade;

alter table public.store_user_role_assignments
  add column if not exists user_email text,
  add column if not exists user_display_name text;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.store_access_roles'::regclass
      and contype = 'u'
      and pg_get_constraintdef(oid) = 'UNIQUE (name)'
  loop
    execute format('alter table public.store_access_roles drop constraint %I', c.conname);
  end loop;
end $$;

create unique index if not exists store_access_roles_scope_name_uidx
  on public.store_access_roles (coalesce(store_id, ''), lower(name));

drop policy if exists store_access_roles_owner_manage on public.store_access_roles;
create policy store_access_roles_owner_manage
on public.store_access_roles for all to authenticated
using (
  (select auth.uid()) is not null
  and coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false
  and store_id is not null
  and exists (select 1 from public.stores s where s.id = store_access_roles.store_id and s.owner_uid = (select auth.uid()))
)
with check (
  (select auth.uid()) is not null
  and coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false
  and store_id is not null
  and created_by = (select auth.uid())
  and exists (select 1 from public.stores s where s.id = store_access_roles.store_id and s.owner_uid = (select auth.uid()))
);

drop policy if exists store_access_roles_owner_read on public.store_access_roles;
create policy store_access_roles_owner_read
on public.store_access_roles for select to authenticated
using (
  store_id is not null
  and exists (select 1 from public.stores s where s.id = store_access_roles.store_id and s.owner_uid = (select auth.uid()))
);

drop policy if exists store_user_role_assignments_owner_manage on public.store_user_role_assignments;
create policy store_user_role_assignments_owner_manage
on public.store_user_role_assignments for all to authenticated
using (
  (select auth.uid()) is not null
  and coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false
  and exists (select 1 from public.stores s where s.id = store_user_role_assignments.store_id and s.owner_uid = (select auth.uid()))
)
with check (
  (select auth.uid()) is not null
  and coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) = false
  and assigned_by = (select auth.uid())
  and exists (select 1 from public.stores s where s.id = store_user_role_assignments.store_id and s.owner_uid = (select auth.uid()))
  and exists (select 1 from public.store_access_roles r where r.id = store_user_role_assignments.role_id and r.store_id = store_user_role_assignments.store_id)
);

create or replace function public.lookup_store_team_member(p_store_id text, p_email text)
returns table(user_id uuid, email text, display_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null
     or coalesce((auth.jwt()->>'is_anonymous')::boolean, false)
     or not exists (select 1 from public.stores s where s.id = p_store_id and s.owner_uid = auth.uid()) then
    raise exception 'No tienes permiso para administrar el equipo de esta tienda';
  end if;

  return query
  select p.uid, p.email, p.owner_name
  from public.profiles p
  where lower(p.email) = lower(trim(p_email))
    and p.uid <> auth.uid()
  limit 1;
end;
$$;

revoke all on function public.lookup_store_team_member(text,text) from public, anon;
grant execute on function public.lookup_store_team_member(text,text) to authenticated;

create or replace function private.enforce_store_role_assignment_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare role_store_id text;
begin
  select r.store_id into role_store_id
  from public.store_access_roles r where r.id = new.role_id;

  if not found then
    raise exception 'El rol seleccionado no existe';
  end if;

  if role_store_id is not null and role_store_id <> new.store_id then
    raise exception 'El rol pertenece a otra tienda';
  end if;

  return new;
end;
$$;

revoke all on function private.enforce_store_role_assignment_scope() from public, anon, authenticated;

revoke all on function private.enforce_store_role_assignment_scope() from public, anon, authenticated;

drop trigger if exists enforce_store_role_assignment_scope on public.store_user_role_assignments;
create trigger enforce_store_role_assignment_scope
before insert or update of store_id, role_id on public.store_user_role_assignments
for each row execute function private.enforce_store_role_assignment_scope();
