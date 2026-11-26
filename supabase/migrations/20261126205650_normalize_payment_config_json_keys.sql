-- Keep JSONB object keys in the same camelCase shape consumed by the React app.
alter table public.platform_settings
  alter column subscription_plans set default '[
    {"id":"monthly","label":"Mensual","durationMonths":1,"priceUsd":1,"plan":"free","enabled":true},
    {"id":"quarterly","label":"Trimestral","durationMonths":3,"priceUsd":5,"plan":"pro","enabled":true},
    {"id":"semiannual","label":"Semestral","durationMonths":6,"priceUsd":10,"plan":"business","enabled":true},
    {"id":"annual","label":"Anual","durationMonths":12,"priceUsd":20,"plan":"enterprise","enabled":true}
  ]'::jsonb,
  alter column payment_methods set default '[
    {"id":"lafise-transfer","name":"Transferencia LAFISE","type":"bank_transfer","details":"Cuenta 133223229","instructions":"Realiza la transferencia y adjunta el comprobante.","checkoutUrl":"","enabled":true,"subscriptions":true,"verification":true}
  ]'::jsonb;

update public.platform_settings
set subscription_plans = '[
  {"id":"monthly","label":"Mensual","durationMonths":1,"priceUsd":1,"plan":"free","enabled":true},
  {"id":"quarterly","label":"Trimestral","durationMonths":3,"priceUsd":5,"plan":"pro","enabled":true},
  {"id":"semiannual","label":"Semestral","durationMonths":6,"priceUsd":10,"plan":"business","enabled":true},
  {"id":"annual","label":"Anual","durationMonths":12,"priceUsd":20,"plan":"enterprise","enabled":true}
]'::jsonb,
payment_methods = '[
  {"id":"lafise-transfer","name":"Transferencia LAFISE","type":"bank_transfer","details":"Cuenta 133223229","instructions":"Realiza la transferencia y adjunta el comprobante.","checkoutUrl":"","enabled":true,"subscriptions":true,"verification":true}
]'::jsonb
where id='plans';
