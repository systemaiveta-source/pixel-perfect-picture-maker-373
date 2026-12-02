-- Merchant-selectable storefront template, scoped to each store's settings row.
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS storefront_layout text NOT NULL DEFAULT 'auto';

ALTER TABLE public.store_settings
  DROP CONSTRAINT IF EXISTS store_settings_storefront_layout_check;

ALTER TABLE public.store_settings
  ADD CONSTRAINT store_settings_storefront_layout_check
  CHECK (storefront_layout IN (
    'auto',
    'grocery-market',
    'restaurant-menu',
    'property-portal',
    'vehicle-market',
    'travel-booking',
    'hotel-booking',
    'fashion-editorial',
    'service-booking',
    'classic-store'
  ));

COMMENT ON COLUMN public.store_settings.storefront_layout IS
  'Merchant-selected storefront experience; auto derives the layout from stores.store_category.';
