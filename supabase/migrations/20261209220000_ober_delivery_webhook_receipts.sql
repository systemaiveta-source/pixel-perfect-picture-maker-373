create table if not exists public.ober_delivery_webhook_events (
  event_id text primary key,
  order_id text not null,
  event_type text not null,
  received_at timestamptz not null default now()
);
alter table public.ober_delivery_webhook_events enable row level security;
revoke all on public.ober_delivery_webhook_events from anon, authenticated;
grant all on public.ober_delivery_webhook_events to service_role;
