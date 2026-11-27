-- Ensure the platform super administrator is recognized by all store RLS policies.
-- The public helper already recognizes both roles; the private helper used by
-- store UPDATE/DELETE policies previously recognized only role='admin'.
create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.user_roles
    where user_id = auth.uid()
      and role in ('admin', 'super_admin')
  );
$function$;
