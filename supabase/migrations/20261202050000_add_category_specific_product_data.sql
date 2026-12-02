alter table public.products add column if not exists category_data jsonb not null default '{}'::jsonb;
comment on column public.products.category_data is 'Category-specific product or service attributes for WhatsShop storefront templates';
