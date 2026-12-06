-- Remove the stale duplicate expired state from the subscription expiry function.
do $$
declare
 v_def text;
 v_bad text := 'set status = ''suspended'', membership_status = ''suspended'', membership_reason = ''subscription_expired'', membership_status = ''expired'', membership_reason = ''subscription_expired'',';
 v_good text := 'set status = ''suspended'', membership_status = ''suspended'', membership_reason = ''subscription_expired'',';
begin
 select pg_get_functiondef('public.expire_catalog_subscriptions()'::regprocedure) into v_def;
 if position(v_bad in v_def)=0 then
   raise exception 'Expected duplicate membership expiry clause was not found.';
 end if;
 v_def:=replace(v_def,v_bad,v_good);
 execute v_def;
end;
$$;