-- Let assigned team members open their store dashboard using their granted module.
create policy stores_read_delegated_role
on public.stores for select to authenticated
using (
  private.has_store_permission(id, 'accounting', 'view')
  or private.has_store_permission(id, 'sales', 'view')
  or private.has_store_permission(id, 'inventory', 'view')
  or private.has_store_permission(id, 'settings', 'view')
);
