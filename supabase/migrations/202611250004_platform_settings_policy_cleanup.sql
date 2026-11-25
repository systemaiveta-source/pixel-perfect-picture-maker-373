-- Preserve public read access while avoiding an overlapping admin SELECT policy.
-- The previous ALL policy also covered SELECT, which is already granted by
-- platform_settings_read_all. Keep admin authorization for writes only.
drop policy if exists platform_settings_write_admin on public.platform_settings;

create policy platform_settings_insert_admin
  on public.platform_settings
  for insert
  to authenticated
  with check (private.is_platform_admin());

create policy platform_settings_update_admin
  on public.platform_settings
  for update
  to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin());

create policy platform_settings_delete_admin
  on public.platform_settings
  for delete
  to authenticated
  using (private.is_platform_admin());
