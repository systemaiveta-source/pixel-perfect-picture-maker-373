-- Enable live admin updates when promoters create or modify Directory records.
-- Stores were already added to supabase_realtime by the platform admin migration.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'business_directory_entries'
  ) then
    alter publication supabase_realtime add table public.business_directory_entries;
  end if;
end;
$$;
