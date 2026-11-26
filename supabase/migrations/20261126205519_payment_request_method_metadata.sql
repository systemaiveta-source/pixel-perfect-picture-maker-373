alter table public.payment_requests
  add column if not exists payment_method_id text not null default '',
  add column if not exists payment_method_name text not null default '',
  add column if not exists payment_checkout_url text not null default '';

comment on column public.payment_requests.payment_checkout_url is
  'URL pública de checkout asociada al método usado. Nunca contiene credenciales privadas.';
