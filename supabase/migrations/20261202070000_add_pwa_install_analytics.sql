create table if not exists public.pwa_install_events (
  id uuid primary key default gen_random_uuid(),
  install_id text not null unique check (char_length(install_id) between 16 and 80),
  app_scope text not null default 'platform' check (char_length(app_scope) between 1 and 80),
  os text not null check (os in ('Android','iOS','Windows','macOS','Linux','ChromeOS','Other')),
  browser text not null check (browser in ('Chrome','Safari','Edge','Firefox','Samsung Internet','Opera','Other')),
  install_source text not null check (install_source in ('appinstalled','standalone_detected')),
  installed_at timestamptz not null default now()
);

create index if not exists pwa_install_events_installed_at_idx
  on public.pwa_install_events (installed_at desc);
create index if not exists pwa_install_events_os_idx
  on public.pwa_install_events (os, installed_at desc);

alter table public.pwa_install_events enable row level security;

drop policy if exists "pwa_install_events_public_insert" on public.pwa_install_events;
create policy "pwa_install_events_public_insert"
  on public.pwa_install_events for insert to anon, authenticated
  with check (
    char_length(install_id) between 16 and 80
    and char_length(app_scope) between 1 and 80
    and os in ('Android','iOS','Windows','macOS','Linux','ChromeOS','Other')
    and browser in ('Chrome','Safari','Edge','Firefox','Samsung Internet','Opera','Other')
    and install_source in ('appinstalled','standalone_detected')
  );

drop policy if exists "pwa_install_events_admin_read" on public.pwa_install_events;
create policy "pwa_install_events_admin_read"
  on public.pwa_install_events for select to authenticated
  using (public.is_platform_admin());

grant insert on public.pwa_install_events to anon, authenticated;
grant select on public.pwa_install_events to authenticated;

do $$
begin
  alter publication supabase_realtime add table public.pwa_install_events;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;