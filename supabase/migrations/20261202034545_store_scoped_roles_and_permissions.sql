-- Roles de acceso por tienda. Los roles nunca son roles de plataforma.
create table if not exists public.store_access_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 60),
  description text not null default '' check (char_length(description) <= 240),
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name)
);

create table if not exists public.store_user_role_assignments (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role_id uuid not null references public.store_access_roles(id) on delete restrict,
  assigned_by uuid not null references auth.users(id),
  assigned_at timestamptz not null default now(),
  is_active boolean not null default true,
  unique (store_id, user_id)
);
create index if not exists store_user_role_assignments_user_idx on public.store_user_role_assignments(user_id, is_active);
create index if not exists store_user_role_assignments_store_idx on public.store_user_role_assignments(store_id, is_active);

alter table public.store_access_roles enable row level security;
alter table public.store_user_role_assignments enable row level security;
create policy store_access_roles_admin_manage on public.store_access_roles for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy store_access_roles_authenticated_read on public.store_access_roles for select to authenticated using (
  private.is_platform_admin() or exists (select 1 from public.store_user_role_assignments a where a.role_id = store_access_roles.id and a.user_id = (select auth.uid()) and a.is_active)
);
create policy store_user_role_assignments_admin_manage on public.store_user_role_assignments for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
create policy store_user_role_assignments_self_read on public.store_user_role_assignments for select to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.store_access_roles, public.store_user_role_assignments to authenticated;

create or replace function private.has_store_permission(p_store_id text, p_module text, p_action text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.store_user_role_assignments a
    join public.store_access_roles r on r.id = a.role_id
    where a.store_id = p_store_id and a.user_id = (select auth.uid())
      and a.is_active and r.is_active
      and coalesce(r.permissions -> p_module, '[]'::jsonb) ? p_action
  );
$$;
revoke all on function private.has_store_permission(text, text, text) from public;
grant execute on function private.has_store_permission(text, text, text) to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'accounting_accounts','accounting_bank_reconciliations','accounting_bank_statement_lines',
    'accounting_contacts','accounting_document_lines','accounting_documents','accounting_expenses',
    'accounting_inventory_movements','accounting_journal_lines','accounting_journals',
    'accounting_payments','accounting_period_closures','accounting_settings'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using (private.has_store_permission(store_id, %L, %L))','delegated_'||t||'_select',t,'accounting','view');
    execute format('create policy %I on public.%I for insert to authenticated with check (private.has_store_permission(store_id, %L, %L) and owner_uid = (select s.owner_uid from public.stores s where s.id = store_id))','delegated_'||t||'_insert',t,'accounting','create');
    execute format('create policy %I on public.%I for update to authenticated using (private.has_store_permission(store_id, %L, %L)) with check (private.has_store_permission(store_id, %L, %L) and owner_uid = (select s.owner_uid from public.stores s where s.id = store_id))','delegated_'||t||'_update',t,'accounting','edit','accounting','edit');
    execute format('create policy %I on public.%I for delete to authenticated using (private.has_store_permission(store_id, %L, %L))','delegated_'||t||'_delete',t,'accounting','delete');
  end loop;
end $$;

do $$
declare item record;
begin
  for item in select * from (values
    ('products','inventory'),('categories','inventory'),('orders','sales'),
    ('order_items','sales'),('consultations','sales'),('store_settings','settings')
  ) as v(table_name,module_name) loop
    execute format('create policy %I on public.%I for select to authenticated using (private.has_store_permission(store_id, %L, %L))','delegated_'||item.table_name||'_select',item.table_name,item.module_name,'view');
    execute format('create policy %I on public.%I for insert to authenticated with check (private.has_store_permission(store_id, %L, %L))','delegated_'||item.table_name||'_insert',item.table_name,item.module_name,'create');
    execute format('create policy %I on public.%I for update to authenticated using (private.has_store_permission(store_id, %L, %L)) with check (private.has_store_permission(store_id, %L, %L))','delegated_'||item.table_name||'_update',item.table_name,item.module_name,'edit',item.module_name,'edit');
    execute format('create policy %I on public.%I for delete to authenticated using (private.has_store_permission(store_id, %L, %L))','delegated_'||item.table_name||'_delete',item.table_name,item.module_name,'delete');
  end loop;
end $$;
