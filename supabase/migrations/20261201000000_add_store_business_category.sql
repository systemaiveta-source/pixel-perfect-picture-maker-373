ALTER TABLE public.stores
  ADD COLUMN IF NOT EXISTS store_category text NOT NULL DEFAULT 'tienda';

UPDATE public.stores
SET store_category = 'tienda'
WHERE store_category IS NULL OR btrim(store_category) = '';

ALTER TABLE public.stores
  DROP CONSTRAINT IF EXISTS stores_store_category_check;

ALTER TABLE public.stores
  ADD CONSTRAINT stores_store_category_check
  CHECK (store_category = ANY (ARRAY[
    'tienda', 'restaurante', 'farmacia', 'supermercado', 'libreria',
    'ropa', 'tecnologia', 'belleza', 'hogar', 'otros'
  ]));
