alter table public.stores
  add column if not exists store_country_code text;

update public.stores
set store_country_code = country_code
where store_country_code is null or btrim(store_country_code) = '';

alter table public.stores
  alter column store_country_code set default '+505',
  alter column store_country_code set not null;

create index if not exists stores_public_country_idx
  on public.stores (store_country_code, store_category)
  where published = true and status = 'active';
