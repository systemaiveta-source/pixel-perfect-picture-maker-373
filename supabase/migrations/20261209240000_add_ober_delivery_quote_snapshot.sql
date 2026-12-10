-- Store the exact OBER quote breakdown alongside the WhatsShop order.
-- This snapshot is written once when OBER accepts the delivery request.
alter table public.orders
  add column if not exists external_delivery_pricing_rule_id uuid,
  add column if not exists external_delivery_fee_minor bigint check (external_delivery_fee_minor is null or external_delivery_fee_minor >= 0),
  add column if not exists external_delivery_driver_payout_minor bigint check (external_delivery_driver_payout_minor is null or external_delivery_driver_payout_minor >= 0),
  add column if not exists external_delivery_platform_fee_minor bigint check (external_delivery_platform_fee_minor is null or external_delivery_platform_fee_minor >= 0),
  add column if not exists external_delivery_distance_meters integer check (external_delivery_distance_meters is null or external_delivery_distance_meters >= 0),
  add column if not exists external_delivery_pricing_snapshot jsonb;

comment on column public.orders.external_delivery_pricing_snapshot is
  'Immutable OBER pricing quote snapshot returned at delivery creation; later tariff changes do not alter accepted orders.';
