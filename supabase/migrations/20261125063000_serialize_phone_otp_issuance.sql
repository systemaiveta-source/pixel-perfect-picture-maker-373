create or replace function private.issue_phone_verification_code(
  p_phone_e164 text,
  p_purpose text,
  p_code_hash text,
  p_request_ip_hash text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recent_count integer;
  v_last_created timestamptz;
begin
  if p_phone_e164 !~ '^\+[1-9][0-9]{6,14}$'
     or p_purpose not in ('signup','login','change_phone')
     or p_code_hash !~ '^[a-f0-9]{64}$' then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_phone_e164 || ':' || p_purpose, 0)
  );

  select count(*), max(created_at)
    into v_recent_count, v_last_created
  from private.phone_verification_codes
  where phone_e164 = p_phone_e164
    and purpose = p_purpose
    and created_at > pg_catalog.now() - interval '1 hour';

  if v_recent_count >= 5
     or (v_last_created is not null and v_last_created > pg_catalog.now() - interval '60 seconds') then
    return false;
  end if;

  update private.phone_verification_codes
    set consumed_at = pg_catalog.now()
  where phone_e164 = p_phone_e164
    and purpose = p_purpose
    and consumed_at is null;

  insert into private.phone_verification_codes
    (phone_e164, purpose, code_hash, expires_at, request_ip_hash)
  values
    (p_phone_e164, p_purpose, p_code_hash, pg_catalog.now() + interval '5 minutes', p_request_ip_hash);

  return true;
end;
$$;
revoke all on function private.issue_phone_verification_code(text,text,text,text) from public, anon, authenticated;
grant execute on function private.issue_phone_verification_code(text,text,text,text) to service_role;
