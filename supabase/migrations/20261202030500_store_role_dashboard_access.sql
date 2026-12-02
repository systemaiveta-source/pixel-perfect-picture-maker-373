-- Let assigned team members open their store dashboard using their granted module.
create policy stores_read_delegated_role
on public.stores for select to authenticated
using (
  private.has_store_permission(id, 'accounting', 'view')
  or private.has_store_permission(id, 'sales', 'view')
  or private.has_store_permission(id, 'inventory', 'view')
  or private.has_store_permission(id, 'settings', 'view')
);

-- The dashboard bundle needs the store's display/settings record. Access is granted
-- only when the user has at least one read permission for that store.
drop policy if exists delegated_store_settings_select on public.store_settings;
create policy delegated_store_settings_select
on public.store_settings for select to authenticated
using (
  private.has_store_permission(store_id, 'accounting', 'view')
  or private.has_store_permission(store_id, 'sales', 'view')
  or private.has_store_permission(store_id, 'inventory', 'view')
  or private.has_store_permission(store_id, 'settings', 'view')
);
