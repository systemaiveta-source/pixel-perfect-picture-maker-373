-- Live location monitoring for WhatsShop sales promoters.
-- Location is shared only during an explicitly started work session.
create table if not exists public.promoter_location_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.sales_agents(id) on delete cascade,
  status text not null default 'active' check (status in ('active','completed')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint promoter_location_session_end_check check (
    (status = 'active' and ended_at is null) or (status = 'completed' and ended_at is not null)
  )
);
create unique index if not exists promoter_location_one_active_session_per_user
  on public.promoter_location_sessions(user_id) where status = 'active';
create index if not exists promoter_location_sessions_latest_idx
  on public.promoter_location_sessions(user_id, started_at desc);

create table if not exists public.promoter_location_points (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.promoter_location_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_meters double precision check (accuracy_meters is null or accuracy_meters >= 0),
  speed_mps double precision check (speed_mps is null or speed_mps >= 0),
  heading_degrees double precision check (heading_degrees is null or (heading_degrees >= 0 and heading_degrees < 360)),
  recorded_at timestamptz not null default now()
);
create index if not exists promoter_location_points_user_latest_idx
  on public.promoter_location_points(user_id, recorded_at desc);
create index if not exists promoter_location_points_session_idx
  on public.promoter_location_points(session_id, recorded_at);

alter table public.promoter_location_sessions enable row level security;
alter table public.promoter_location_points enable row level security;

grant select, insert, update on public.promoter_location_sessions to authenticated;
grant select, insert on public.promoter_location_points to authenticated;

drop policy if exists promoter_location_sessions_own_select on public.promoter_location_sessions;
create policy promoter_location_sessions_own_select on public.promoter_location_sessions
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists promoter_location_sessions_own_insert on public.promoter_location_sessions;
create policy promoter_location_sessions_own_insert on public.promoter_location_sessions
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.sales_agents sa where sa.user_id = (select auth.uid()) and sa.status = 'active' and sa.directory_access_enabled = true)
  );
drop policy if exists promoter_location_sessions_own_update on public.promoter_location_sessions;
create policy promoter_location_sessions_own_update on public.promoter_location_sessions
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists promoter_location_sessions_admin_select on public.promoter_location_sessions;
create policy promoter_location_sessions_admin_select on public.promoter_location_sessions
  for select to authenticated using (coalesce(private.is_platform_admin(), false));

drop policy if exists promoter_location_points_own_select on public.promoter_location_points;
create policy promoter_location_points_own_select on public.promoter_location_points
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists promoter_location_points_own_insert on public.promoter_location_points;
create policy promoter_location_points_own_insert on public.promoter_location_points
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.promoter_location_sessions s
      where s.id = session_id and s.user_id = (select auth.uid()) and s.status = 'active'
    )
  );
drop policy if exists promoter_location_points_admin_select on public.promoter_location_points;
create policy promoter_location_points_admin_select on public.promoter_location_points
  for select to authenticated using (coalesce(private.is_platform_admin(), false));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promoter_location_sessions') then
    alter publication supabase_realtime add table public.promoter_location_sessions;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'promoter_location_points') then
    alter publication supabase_realtime add table public.promoter_location_points;
  end if;
end $$;

-- End an active GPS session immediately when directory promoter access is revoked or the agent is deactivated.
create or replace function private.end_promoter_location_sessions_on_access_revoked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'active' or coalesce(new.directory_access_enabled, false) = false then
    update public.promoter_location_sessions
      set status = 'completed',
          ended_at = coalesce(ended_at, now()),
          last_seen_at = now()
    where user_id = new.user_id and status = 'active';
  end if;
  return new;
end;
$$;
revoke all on function private.end_promoter_location_sessions_on_access_revoked() from public;
drop trigger if exists sales_agents_end_location_session_on_access_revoked on public.sales_agents;
create trigger sales_agents_end_location_session_on_access_revoked
after update of status, directory_access_enabled on public.sales_agents
for each row
when (new.status is distinct from old.status or new.directory_access_enabled is distinct from old.directory_access_enabled)
execute function private.end_promoter_location_sessions_on_access_revoked();
