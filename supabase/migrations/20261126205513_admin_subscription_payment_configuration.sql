alter table public.platform_settings
  add column if not exists subscription_plans jsonb not null default '[
    {"id":"monthly","label":"Mensual","duration_months":1,"price_usd":1,"plan":"free","enabled":true},
    {"id":"quarterly","label":"Trimestral","duration_months":3,"price_usd":5,"plan":"pro","enabled":true},
    {"id":"semiannual","label":"Semestral","duration_months":6,"price_usd":10,"plan":"business","enabled":true},
    {"id":"annual","label":"Anual","duration_months":12,"price_usd":20,"plan":"enterprise","enabled":true}
  ]'::jsonb,
  add column if not exists payment_methods jsonb not null default '[
    {"id":"lafise-transfer","name":"Transferencia LAFISE","type":"bank_transfer","details":"Cuenta 133223229","instructions":"Realiza la transferencia y adjunta el comprobante.","checkout_url":"","enabled":true,"subscriptions":true,"verification":true}
  ]'::jsonb;

insert into public.platform_settings (id)
values ('plans')
on conflict (id) do nothing;

comment on column public.platform_settings.subscription_plans is
  'Configuración pública de planes y precios de suscripción, editable por Super Admin.';
comment on column public.platform_settings.payment_methods is
  'Métodos públicos de pago configurables por Super Admin. No almacenar secretos ni API keys aquí.';
