-- Allow every supported ISO 4217 currency code for each store and its orders.
-- Existing NIO/USD records remain unchanged; this only removes the two-value restriction.
alter table public.store_settings
  drop constraint if exists store_settings_currency_check;

alter table public.orders
  drop constraint if exists orders_currency_check;

alter table public.store_settings
  add constraint store_settings_currency_iso_check
  check (currency ~ '^[A-Z]{3}$');

alter table public.orders
  add constraint orders_currency_iso_check
  check (currency ~ '^[A-Z]{3}$');
