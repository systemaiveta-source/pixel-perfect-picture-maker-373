-- Consume a phone OTP atomically: one-time use, expiry and attempt cap.
create or replace function private.consume_phone_verification_code(
  p_phone_e164 text,
  p_purpose text,
  p_code_hash text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_hash text;
  v_attempts smallint;
  v_expires timestamptz;
  v_consumed timestamptz;
begin
  select id, code_hash, attempts, expires_at, consumed_at
    into v_id, v_hash, v_attempts, v_expires, v_consumed
  from private.phone_verification_codes
  where phone_e164 = p_phone_e164
    and purpose = p_purpose
  order by created_at desc
  limit 1
  for update;

  if v_id is null or v_consumed is not null or v_expires <= pg_catalog.now() or v_attempts >= 5 then
    return false;
  end if;

  if v_hash = p_code_hash then
    update private.phone_verification_codes
      set consumed_at = pg_catalog.now()
      where id = v_id and consumed_at is null;
    return found;
  end if;

  update private.phone_verification_codes
    set attempts = attempts + 1
    where id = v_id and consumed_at is null and attempts < 5;
  return false;
end;
$$;

revoke all on function private.consume_phone_verification_code(text,text,text) from public, anon, authenticated;
grant execute on function private.consume_phone_verification_code(text,text,text) to service_role;
