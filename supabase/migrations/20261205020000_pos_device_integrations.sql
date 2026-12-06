create table if not exists public.pos_device_integrations (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  device_type text not null check (device_type in ('payment_terminal','receipt_printer','voucher_system')),
  provider_name text not null,
  device_name text not null,
  connection_type text not null check (connection_type in ('wifi_lan','api','usb','local_agent')),
  host text,
  port integer check (port is null or (port between 1 and 65535)),
  endpoint_url text,
  enabled boolean not null default false,
  integration_status text not null default 'configuration_required' check (integration_status in ('configuration_required','ready','offline','error')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pos_device_integrations_store_idx
  on public.pos_device_integrations(store_id, created_at desc);

alter table public.pos_device_integrations enable row level security;

drop policy if exists "Store owners manage POS device integrations" on public.pos_device_integrations;
create policy "Store owners manage POS device integrations"
on public.pos_device_integrations
for all
to authenticated
using (exists (
  select 1 from public.stores s
  where s.id = pos_device_integrations.store_id
    and s.owner_uid = auth.uid()
))
with check (exists (
  select 1 from public.stores s
  where s.id = pos_device_integrations.store_id
    and s.owner_uid = auth.uid()
));

comment on table public.pos_device_integrations is
'Non-secret configuration registry for store POS payment terminals, receipt printers and voucher systems. Actual protocol adapters require vendor-specific credentials and approval.';
