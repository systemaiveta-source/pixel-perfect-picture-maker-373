-- Keep OBER delivery metadata separate from the store's own shipping fee.
-- Dispatch is intentionally not triggered by this migration: a server-side
-- dispatcher must validate merchant approval AND payment verification first.

alter table public.orders
  add column if not exists delivery_latitude double precision,
  add column if not exists delivery_longitude double precision,
  add column if not exists external_delivery_provider text not null default '',
  add column if not exists external_delivery_id text not null default '',
  add column if not exists external_delivery_status text not null default 'not_requested',
  add column if not exists external_delivery_fee numeric not null default 0,
  add column if not exists external_delivery_currency text not null default '',
  add column if not exists external_delivery_payment_method text not null default '',
  add column if not exists external_delivery_requested_at timestamptz,
  add column if not exists external_delivery_updated_at timestamptz;

alter table public.orders
  drop constraint if exists orders_delivery_coordinates_pair_check,
  add constraint orders_delivery_coordinates_pair_check
    check (
      (delivery_latitude is null and delivery_longitude is null)
      or (
        delivery_latitude between -90 and 90
        and delivery_longitude between -180 and 180
      )
    ),
  drop constraint if exists orders_external_delivery_fee_nonnegative,
  add constraint orders_external_delivery_fee_nonnegative
    check (external_delivery_fee >= 0),
  drop constraint if exists orders_external_delivery_status_check,
  add constraint orders_external_delivery_status_check
    check (external_delivery_status in (
      'not_requested','dispatch_pending','searching','assigned',
      'accepted','at_pickup','picked_up','in_transit','delivered',
      'cancelled','failed','no_driver'
    )),
  drop constraint if exists orders_external_delivery_provider_check,
  add constraint orders_external_delivery_provider_check
    check (external_delivery_provider in ('','ober'));

create unique index if not exists orders_external_delivery_id_unique
  on public.orders (external_delivery_provider, external_delivery_id)
  where external_delivery_id <> '';

create index if not exists orders_external_delivery_pending_idx
  on public.orders (updated_at)
  where external_delivery_provider = 'ober'
    and external_delivery_status in ('dispatch_pending','searching','assigned','accepted','at_pickup','picked_up','in_transit');

comment on column public.orders.shipping_fee is
  'Store-configured shipping amount included in the merchandise order total; never the OBER driver fee.';
comment on column public.orders.external_delivery_fee is
  'Separate OBER driver fee, paid directly by the customer to the assigned driver.';
