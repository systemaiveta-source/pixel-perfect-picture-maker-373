-- Make persisted administrative configuration changes available to authorized realtime subscribers.
-- Supabase still applies each subscriber's SELECT grants and RLS policies to Postgres Changes.
do $$
declare
  v_table record;
begin
  for v_table in
    select n.nspname as schema_name, c.relname as table_name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and exists (select 1 from pg_index i where i.indrelid=c.oid and i.indisprimary)
      and not exists (
        select 1
        from pg_publication_tables p
        where p.pubname = 'supabase_realtime'
          and p.schemaname = n.nspname
          and p.tablename = c.relname
      )
    order by c.relname
  loop
    execute format(
      'alter publication supabase_realtime add table %I.%I',
      v_table.schema_name,
      v_table.table_name
    );
  end loop;
end;
$$;

-- Explicitly include the commission configuration and branch pricing data.
-- These are included by the loop above when present; this block documents and
-- validates the core tables that must be realtime-enabled for the pricing UI.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sales_agent_default_commissions') then
    raise exception 'sales_agent_default_commissions is missing from supabase_realtime';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='branch_plan_pricing') then
    raise exception 'branch_plan_pricing is missing from supabase_realtime';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='branch_promotions') then
    raise exception 'branch_promotions is missing from supabase_realtime';
  end if;
end;
$$;
