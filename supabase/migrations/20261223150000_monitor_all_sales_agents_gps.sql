-- Extend live GPS monitoring from Directory-only promoters to every active sales agent.
-- Location starts automatically when an agent opens their authenticated dashboard,
-- subject to the browser/device location permission.
drop policy if exists promoter_location_sessions_own_insert on public.promoter_location_sessions;
create policy promoter_location_sessions_own_insert on public.promoter_location_sessions
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.sales_agents sa
      where sa.user_id = (select auth.uid()) and sa.status = 'active'
    )
  );

create or replace function private.end_promoter_location_sessions_on_access_revoked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status <> 'active' then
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
