-- Allow every current ISO 4217 currency code for each store and its orders.
-- Existing NIO/USD records remain unchanged; no store data is rewritten.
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

-- Preserve currencies with up to four minor-unit decimals (e.g. CLF)
-- and currencies with three decimal places (e.g. BHD, KWD, TND).
alter table public.products
  alter column price type numeric(16,4) using round(price, 4),
  alter column compare_at_price type numeric(16,4) using round(compare_at_price, 4);

alter table public.orders
  alter column total_amount type numeric(16,4) using round(total_amount, 4),
  alter column shipping_fee type numeric(16,4) using round(shipping_fee, 4);

alter table public.order_items
  alter column unit_price type numeric(16,4) using round(unit_price, 4),
  alter column subtotal type numeric(16,4) using round(subtotal, 4);

alter table public.order_tracking
  alter column total_amount type numeric(16,4) using round(total_amount, 4);
