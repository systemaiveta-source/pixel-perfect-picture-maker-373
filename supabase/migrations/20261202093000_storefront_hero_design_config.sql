alter table public.store_settings add column if not exists hero_design jsonb not null default '{"height":"large","alignment":"left","image_position":"center","background_color":"#111827","text_color":"#ffffff","radius":"large","overlay":35}'::jsonb;
comment on column public.store_settings.hero_design is 'Per-store visual configuration for the storefront hero/banner.';
