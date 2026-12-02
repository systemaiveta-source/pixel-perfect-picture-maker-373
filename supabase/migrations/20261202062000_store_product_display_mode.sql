-- Persist the owner's preferred product presentation independently per store.
alter table public.store_settings
  add column if not exists product_display_mode text not null default 'grid';

alter table public.store_settings
  drop constraint if exists store_settings_product_display_mode_check;

alter table public.store_settings
  add constraint store_settings_product_display_mode_check
  check (product_display_mode in ('mosaic', 'grid', 'list', 'compact'));
