-- Membership upgrades replace the previous term; they never add time to the old expiry.
-- Keep the existing validation, entitlement sync, catalog preservation, and audit logic intact.

do $migration$
declare
  v_definition text;
  v_original text;
begin
  -- Legacy admin grant path.
  select pg_catalog.pg_get_functiondef(
    'public.admin_grant_store_membership(text,text,integer)'::regprocedure
  ) into v_definition;
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    E'v_expires_at := greatest(coalesce(v_store.subscription_expires_at, now()), now())\n    + make_interval(months => p_duration_months);',
    'v_expires_at := now() + make_interval(months => p_duration_months);'
  );
  if v_definition = v_original then
    raise exception 'Could not patch admin_grant_store_membership expiry calculation';
  end if;
  execute v_definition;

  -- Current plan-ID based admin grant path.
  select pg_catalog.pg_get_functiondef(
    'public.admin_grant_store_membership_by_plan(text,text,integer)'::regprocedure
  ) into v_definition;
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    E'v_expires_at := greatest(\n    coalesce(v_store.subscription_expires_at, now()), now()\n  ) + make_interval(months => p_duration_months);',
    'v_expires_at := now() + make_interval(months => p_duration_months);'
  );
  if v_definition = v_original then
    raise exception 'Could not patch admin_grant_store_membership_by_plan expiry calculation';
  end if;
  execute v_definition;

  -- Paid subscription approval path. Keep the verification-badge branch unchanged.
  select pg_catalog.pg_get_functiondef(
    'public.admin_approve_payment_request(uuid)'::regprocedure
  ) into v_definition;
  v_original := v_definition;
  v_definition := replace(
    v_definition,
    'v_expires_at:=coalesce(v_base_expiry,now())+make_interval(months=>v_req.duration_months);',
    'v_expires_at:=now()+make_interval(months=>v_req.duration_months);'
  );
  if v_definition = v_original then
    raise exception 'Could not patch admin_approve_payment_request expiry calculation';
  end if;
  execute v_definition;
end;
$migration$;

-- Repair the two stores whose latest confirmed upgrades were 12 months on
-- 2026-12-21. Base the corrected expiry on the actual latest grant timestamp,
-- not on the inflated previous expiry. No store/catalog/order data is changed.
update public.stores s
set subscription_expires_at = s.membership_assigned_at + interval '12 months',
    updated_at = now()
where s.id in ('los-cubanos', 'la-caribena')
  and s.membership_assigned_at is not null
  and exists (
    select 1
    from public.activity_logs al
    where al.target_type = 'store'
      and al.target_id = s.id
      and al.action = 'ADMIN_GRANT_STORE_MEMBERSHIP'
      and al.created_at = (
        select max(al2.created_at)
        from public.activity_logs al2
        where al2.target_type = 'store'
          and al2.target_id = s.id
          and al2.action = 'ADMIN_GRANT_STORE_MEMBERSHIP'
      )
      and al.details ~ 'duración=12 meses'
  );

update public.profiles p
set subscription_expires_at = s.subscription_expires_at,
    updated_at = now()
from public.stores s
where s.id in ('los-cubanos', 'la-caribena')
  and s.owner_uid = p.uid;
