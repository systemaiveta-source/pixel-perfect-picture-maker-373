-- Give every active WhatsShop Closer full access to the shared WhatsShop demo store only.
-- This does not grant platform-admin privileges or access to any customer store.
do $$
declare
  demo_store_id text := 'whatshop';
  role_uuid uuid;
  platform_actor uuid;
begin
  select owner_uid into platform_actor from public.stores where id = demo_store_id;
  if platform_actor is null then
    raise exception 'WhatsShop demo store was not found';
  end if;

  select id into role_uuid
  from public.store_access_roles
  where store_id = demo_store_id and name = 'Closer · Tienda demo'
  limit 1;

  if role_uuid is null then
    insert into public.store_access_roles (store_id, name, description, permissions, is_active, created_by)
    values (
      demo_store_id,
      'Closer · Tienda demo',
      'Acceso completo de edición únicamente a la tienda demo WhatsShop para Closers activos.',
      jsonb_build_object(
        'inventory', jsonb_build_array('view','create','edit','delete'),
        'sales', jsonb_build_array('view','create','edit','delete'),
        'settings', jsonb_build_array('view','create','edit','delete'),
        'accounting', jsonb_build_array('view','create','edit','delete')
      ),
      true,
      platform_actor
    )
    returning id into role_uuid;
  else
    update public.store_access_roles
    set description = 'Acceso completo de edición únicamente a la tienda demo WhatsShop para Closers activos.',
        permissions = jsonb_build_object(
          'inventory', jsonb_build_array('view','create','edit','delete'),
          'sales', jsonb_build_array('view','create','edit','delete'),
          'settings', jsonb_build_array('view','create','edit','delete'),
          'accounting', jsonb_build_array('view','create','edit','delete')
        ),
        is_active = true,
        updated_at = now()
    where id = role_uuid;
  end if;

  insert into public.store_user_role_assignments (store_id, user_id, role_id, assigned_by, is_active)
  select demo_store_id, c.user_id, role_uuid, platform_actor, true
  from public.whatsapp_closers c
  join public.sales_agents a on a.user_id = c.user_id
  where c.status = 'active' and a.status = 'active'
  on conflict (store_id, user_id) do update set
    role_id = excluded.role_id,
    assigned_by = excluded.assigned_by,
    is_active = true,
    assigned_at = now();
end $$;

-- Allow assigned Closers to upload, replace and remove demo catalog images in the
-- owner's existing catalog-media folder. This policy is restricted to whatshop.
create policy "closers manage WhatsShop demo catalog media upload"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'catalog-media'
  and (storage.foldername(name))[1] = (
    select s.owner_uid::text from public.stores s
    where s.id = 'whatshop'
      and private.has_store_permission(s.id, 'inventory', 'create')
  )
);

create policy "closers manage WhatsShop demo catalog media update"
on storage.objects for update to authenticated
using (
  bucket_id = 'catalog-media'
  and (storage.foldername(name))[1] = (
    select s.owner_uid::text from public.stores s
    where s.id = 'whatshop'
      and private.has_store_permission(s.id, 'inventory', 'edit')
  )
)
with check (
  bucket_id = 'catalog-media'
  and (storage.foldername(name))[1] = (
    select s.owner_uid::text from public.stores s
    where s.id = 'whatshop'
      and private.has_store_permission(s.id, 'inventory', 'edit')
  )
);

create policy "closers manage WhatsShop demo catalog media delete"
on storage.objects for delete to authenticated
using (
  bucket_id = 'catalog-media'
  and (storage.foldername(name))[1] = (
    select s.owner_uid::text from public.stores s
    where s.id = 'whatshop'
      and private.has_store_permission(s.id, 'inventory', 'delete')
  )
);
