-- Publish closer entitlement changes so signed-in promoter dashboards update without re-login.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'whatsapp_closers'
  ) then
    alter publication supabase_realtime add table public.whatsapp_closers;
  end if;
end
$$;
