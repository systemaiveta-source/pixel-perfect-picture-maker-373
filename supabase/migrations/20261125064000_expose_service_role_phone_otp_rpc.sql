create or replace function public.issue_phone_verification_code(
  p_phone_e164 text, p_purpose text, p_code_hash text, p_request_ip_hash text default null
) returns boolean
language sql security definer set search_path = ''
as $$ select private.issue_phone_verification_code(p_phone_e164, p_purpose, p_code_hash, p_request_ip_hash); $$;

create or replace function public.consume_phone_verification_code(
  p_phone_e164 text, p_purpose text, p_code_hash text
) returns boolean
language sql security definer set search_path = ''
as $$ select private.consume_phone_verification_code(p_phone_e164, p_purpose, p_code_hash); $$;

revoke all on function public.issue_phone_verification_code(text,text,text,text) from public, anon, authenticated;
revoke all on function public.consume_phone_verification_code(text,text,text) from public, anon, authenticated;
grant execute on function public.issue_phone_verification_code(text,text,text,text) to service_role;
grant execute on function public.consume_phone_verification_code(text,text,text) to service_role;
