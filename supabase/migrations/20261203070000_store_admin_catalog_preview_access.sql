-- Allow delegated store administrators who can edit storefront settings
-- to load the catalog required by the live design preview. Access remains
-- limited to the assigned store through private.has_store_permission().

drop policy if exists stores_read_delegated_role on public.stores;
create policy stores_read_delegated_role
on public.stores
for select
to authenticated
using (
  private.has_store_permission(id, 'accounting', 'view')
  or private.has_store_permission(id, 'sales', 'view')
  or private.has_store_permission(id, 'inventory', 'view')
  or private.has_store_permission(id, 'settings', 'view')
  or private.has_store_permission(id, 'settings', 'edit')
);

drop policy if exists delegated_store_settings_select on public.store_settings;
create policy delegated_store_settings_select
on public.store_settings
for select
to authenticated
using (
  private.has_store_permission(store_id, 'accounting', 'view')
  or private.has_store_permission(store_id, 'sales', 'view')
  or private.has_store_permission(store_id, 'inventory', 'view')
  or private.has_store_permission(store_id, 'settings', 'view')
  or private.has_store_permission(store_id, 'settings', 'edit')
);

drop policy if exists delegated_categories_select on public.categories;
create policy delegated_categories_select
on public.categories
for select
to authenticated
using (
  private.has_store_permission(store_id, 'inventory', 'view')
  or private.has_store_permission(store_id, 'settings', 'view')
  or private.has_store_permission(store_id, 'settings', 'edit')
);

drop policy if exists delegated_products_select on public.products;
create policy delegated_products_select
on public.products
for select
to authenticated
using (
  private.has_store_permission(store_id, 'inventory', 'view')
  or private.has_store_permission(store_id, 'settings', 'view')
  or private.has_store_permission(store_id, 'settings', 'edit')
);
