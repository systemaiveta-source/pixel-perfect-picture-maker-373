-- Keep the explicit membership status in sync with the supported expiry state.
do $$
declare
  v_def text;
  v_old text := 'set status = ''suspended'',';
  v_new text := 'set status = ''suspended'', membership_status = ''suspended'', membership_reason = ''subscription_expired'',';
begin
  select pg_get_functiondef('public.expire_catalog_subscriptions()'::regprocedure) into v_def;
  if position(v_old in v_def) = 0 then
    raise exception 'Membership expiry correction aborted: expected expiry clause not found.';
  end if;
  v_def := replace(v_def, v_old, v_new);
  execute v_def;
end;
$$;