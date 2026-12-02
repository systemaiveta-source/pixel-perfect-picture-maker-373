-- Global activity stream and live visitor presence for WhatsShop.
create table if not exists public.platform_activity (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (char_length(event_type) between 1 and 48),
  route text,
  visitor_id text,
  actor_uid uuid,
  created_at timestamptz not null default now()
);

create index if not exists platform_activity_created_at_idx
  on public.platform_activity (created_at desc);
create index if not exists platform_activity_event_type_idx
  on public.platform_activity (event_type, created_at desc);

alter table public.platform_activity enable row level security;

drop policy if exists "platform_activity_insert_visitor" on public.platform_activity;
create policy "platform_activity_insert_visitor"
  on public.platform_activity for insert to anon, authenticated
  with check (
    event_type = 'route_view'
    and char_length(coalesce(route, '')) <= 240
    and char_length(coalesce(visitor_id, '')) <= 80
    and ((auth.uid() is null and actor_uid is null) or actor_uid = auth.uid())
  );

drop policy if exists "platform_activity_admin_read" on public.platform_activity;
create policy "platform_activity_admin_read"
  on public.platform_activity for select to authenticated
  using (public.is_platform_admin());

grant insert on public.platform_activity to anon, authenticated;
grant select on public.platform_activity to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.platform_activity;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
