-- Full store-scoped authorization for every approved WhatsShop Closer.
-- This applies only to the shared demo store (stores.id = 'whatshop').

create or replace function private.is_whatsapp_demo_closer(p_store_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select p_store_id = 'whatshop' and public.is_whatsapp_closer();
$function$;

create or replace function private.has_store_permission(
  p_store_id text,
  p_module text,
  p_action text
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (
      private.is_whatsapp_demo_closer(p_store_id)
      and p_module = any (array['inventory','sales','settings','accounting','pos']::text[])
      and p_action = any (array['view','create','edit','delete']::text[])
    )
    or exists (
      select 1
      from public.store_user_role_assignments a
      join public.store_access_roles r on r.id = a.role_id
      where a.store_id = p_store_id
        and a.user_id = (select auth.uid())
        and a.is_active = true
        and r.is_active = true
        and coalesce(r.permissions -> p_module, '[]'::jsonb) ? p_action
    );
$function$;

-- The admin editor saves store-level display and pickup fields. Keep this
-- policy restricted to the one demo store and to already-approved active Closers.
drop policy if exists stores_demo_closer_update on public.stores;
create policy stores_demo_closer_update
on public.stores
for update
to authenticated
using (private.is_whatsapp_demo_closer(id))
with check (private.is_whatsapp_demo_closer(id));

-- Add POS to the existing demo role so client-side role readers expose POS too.
update public.store_access_roles
set permissions = coalesce(permissions, '{}'::jsonb) || jsonb_build_object(
  'inventory', jsonb_build_array('view','create','edit','delete'),
  'sales', jsonb_build_array('view','create','edit','delete'),
  'settings', jsonb_build_array('view','create','edit','delete'),
  'accounting', jsonb_build_array('view','create','edit','delete'),
  'pos', jsonb_build_array('view','create','edit','delete')
),
is_active = true,
updated_at = now()
where store_id = 'whatshop' and name = 'Closer · Tienda demo';

-- Keep the explicit assignment row synchronized for UI components that read
-- role permissions directly. A new approval needs no second manual authorization.
create or replace function private.sync_whatsapp_demo_closer_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_user_id uuid;
  demo_owner_uid uuid;
  demo_role_id uuid;
  is_approved boolean;
begin
  if tg_op = 'DELETE' then
    target_user_id := old.user_id;
  else
    target_user_id := new.user_id;
  end if;

  select owner_uid into demo_owner_uid
  from public.stores
  where id = 'whatshop';

  select id into demo_role_id
  from public.store_access_roles
  where store_id = 'whatshop'
    and name = 'Closer · Tienda demo'
    and is_active = true
  limit 1;

  if target_user_id is null or demo_owner_uid is null or demo_role_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select exists (
    select 1
    from public.whatsapp_closers c
    join public.sales_agents a on a.user_id = c.user_id
    join public.user_roles ur on ur.user_id = c.user_id and ur.role = 'sales_agent'
    where c.user_id = target_user_id
      and c.status = 'active'
      and a.status = 'active'
  ) into is_approved;

  if is_approved then
    insert into public.store_user_role_assignments
      (store_id, user_id, role_id, assigned_by, is_active)
    values
      ('whatshop', target_user_id, demo_role_id, demo_owner_uid, true)
    on conflict (store_id, user_id) do update
      set role_id = excluded.role_id,
          assigned_by = excluded.assigned_by,
          is_active = true,
          assigned_at = now();
  else
    update public.store_user_role_assignments
    set is_active = false
    where store_id = 'whatshop' and user_id = target_user_id;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$function$;

drop trigger if exists sync_whatsapp_demo_closer_access_from_closers on public.whatsapp_closers;
create trigger sync_whatsapp_demo_closer_access_from_closers
after insert or update of user_id, status or delete
on public.whatsapp_closers
for each row execute function private.sync_whatsapp_demo_closer_access();

drop trigger if exists sync_whatsapp_demo_closer_access_from_agents on public.sales_agents;
create trigger sync_whatsapp_demo_closer_access_from_agents
after insert or update of user_id, status or delete
on public.sales_agents
for each row execute function private.sync_whatsapp_demo_closer_access();

drop trigger if exists sync_whatsapp_demo_closer_access_from_user_roles on public.user_roles;
create trigger sync_whatsapp_demo_closer_access_from_user_roles
after insert or update of user_id, role or delete
on public.user_roles
for each row execute function private.sync_whatsapp_demo_closer_access();

-- Backfill all currently approved Closers; inactive/revoked accounts stay out.
do $block$
declare
  closer_row record;
  demo_owner_uid uuid;
  demo_role_id uuid;
begin
  select owner_uid into demo_owner_uid from public.stores where id = 'whatshop';
  select id into demo_role_id from public.store_access_roles
    where store_id = 'whatshop' and name = 'Closer · Tienda demo' and is_active = true limit 1;
  if demo_owner_uid is not null and demo_role_id is not null then
    for closer_row in
      select c.user_id
      from public.whatsapp_closers c
      join public.sales_agents a on a.user_id = c.user_id
      join public.user_roles ur on ur.user_id = c.user_id and ur.role = 'sales_agent'
      where c.status = 'active' and a.status = 'active'
    loop
      insert into public.store_user_role_assignments
        (store_id, user_id, role_id, assigned_by, is_active)
      values ('whatshop', closer_row.user_id, demo_role_id, demo_owner_uid, true)
      on conflict (store_id, user_id) do update
        set role_id = excluded.role_id,
            assigned_by = excluded.assigned_by,
            is_active = true,
            assigned_at = now();
    end loop;
  end if;
end;
$block$;
