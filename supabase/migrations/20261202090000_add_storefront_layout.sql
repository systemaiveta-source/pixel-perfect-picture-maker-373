ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS storefront_layout text NOT NULL DEFAULT 'auto';
