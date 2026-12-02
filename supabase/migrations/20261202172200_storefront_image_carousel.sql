alter table public.store_settings
  add column if not exists image_carousel jsonb not null default '{"enabled":false,"images":[],"position":"after-hero","ratio":"16:9","backgroundColor":"#f3f4f6","radius":"medium","autoplay":false}'::jsonb;

comment on column public.store_settings.image_carousel is
  'Per-store promotional image carousel configuration; up to four image URLs and storefront placement.';
