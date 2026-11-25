-- WhatsShop: almacenamiento persistente y privado para códigos OTP.
-- Los códigos nunca se guardan en claro ni se exponen a clientes.
create table if not exists private.phone_verification_codes (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  purpose text not null check (purpose in ('signup','login','change_phone')),
  code_hash text not null check (char_length(code_hash) = 64),
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  request_ip_hash text,
  created_at timestamptz not null default now()
);
create index if not exists phone_verification_codes_lookup_idx
  on private.phone_verification_codes (phone_e164, purpose, created_at desc);
create index if not exists phone_verification_codes_expiry_idx
  on private.phone_verification_codes (expires_at);
alter table private.phone_verification_codes enable row level security;
revoke all on table private.phone_verification_codes from public, anon, authenticated;
grant usage on schema private to service_role;
grant all on table private.phone_verification_codes to service_role;
