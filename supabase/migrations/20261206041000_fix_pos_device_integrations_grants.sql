-- Grant authenticated access to the POS device registry while keeping row access scoped by RLS.
grant select, insert, update, delete on table public.pos_device_integrations to authenticated;

drop policy if exists "Store owners manage POS device integrations" on public.pos_device_integrations;
create policy "Store owners and platform admins manage POS device integrations"
on public.pos_device_integrations
for all
to authenticated
using (
  exists (
    select 1 from public.stores s
    where s.id = pos_device_integrations.store_id
      and s.owner_uid = (select auth.uid())
  )
  or (select private.is_platform_admin())
)
with check (
  exists (
    select 1 from public.stores s
    where s.id = pos_device_integrations.store_id
      and s.owner_uid = (select auth.uid())
  )
  or (select private.is_platform_admin())
);
