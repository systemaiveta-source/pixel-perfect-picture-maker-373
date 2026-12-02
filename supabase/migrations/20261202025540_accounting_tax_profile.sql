alter table public.accounting_settings
  add column if not exists fiscal_country text,
  add column if not exists legal_name text,
  add column if not exists business_tax_id text,
  add column if not exists business_address text,
  add column if not exists tax_regime text,
  add column if not exists tax_inclusive boolean not null default false;

alter table public.accounting_settings
  add constraint accounting_settings_fiscal_country_iso2
  check (fiscal_country is null or fiscal_country ~ '^[A-Z]{2}$')
  not valid;

alter table public.accounting_settings
  validate constraint accounting_settings_fiscal_country_iso2;

comment on column public.accounting_settings.fiscal_country is 'ISO 3166-1 alpha-2 country code for the store tax profile.';
comment on column public.accounting_settings.tax_inclusive is 'Indicates whether configured product/document prices are intended to include the configured tax rate; not a tax compliance certification.';
