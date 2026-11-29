alter table public.store_settings
  add column if not exists checkout_payment_enabled boolean not null default false,
  add column if not exists checkout_payment_methods jsonb not null default '[]'::jsonb,
  add column if not exists checkout_shipping_enabled boolean not null default false,
  add column if not exists checkout_shipping_methods jsonb not null default '[]'::jsonb;

alter table public.store_settings
  add constraint store_settings_checkout_payment_methods_array
    check (jsonb_typeof(checkout_payment_methods) = 'array'),
  add constraint store_settings_checkout_shipping_methods_array
    check (jsonb_typeof(checkout_shipping_methods) = 'array');

comment on column public.store_settings.checkout_payment_enabled is 'Owner-controlled optional payment methods for public checkout.';
comment on column public.store_settings.checkout_payment_methods is 'Store-scoped payment methods; never shared between stores.';
comment on column public.store_settings.checkout_shipping_enabled is 'Owner-controlled optional delivery methods for public checkout.';
comment on column public.store_settings.checkout_shipping_methods is 'Store-scoped shipping methods and prices.';