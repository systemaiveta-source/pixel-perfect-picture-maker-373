-- Correct legacy promoter commission history to the fixed NIO package amounts.
-- A promoter earns once per store, on the first eligible paid activation only.
-- Monthly renewals must not create additional commissions.

update public.sales_agent_commissions c
set commission_amount_nio = cfg.commission_amount_nio,
    commission_amount_usd = round(cfg.commission_amount_nio / 37.0, 2),
    commission_percent = 0,
    commission_package_id = cfg.subscription_plan_id,
    commission_package_label = cfg.plan_label
from public.payment_requests pr
join public.sales_agent_store_plan_commissions cfg
  on cfg.subscription_plan_id = pr.subscription_plan_id
 and cfg.is_active = true
where c.payment_request_id = pr.id
  and c.commission_package_id is null;

-- Old percentage-based records for plans outside the four fixed-commission
-- packages are not eligible for commission. Reverse those legacy credits.
update public.sales_agent_commissions c
set commission_amount_nio = 0,
    commission_amount_usd = 0,
    commission_percent = 0,
    commission_package_label = 'Plan sin comisión de activación',
    status = 'reversed'
from public.payment_requests pr
where c.payment_request_id = pr.id
  and c.commission_package_id is null
  and c.commission_amount_nio = 0
  and c.status <> 'reversed'
  and not exists (
    select 1
    from public.sales_agent_store_plan_commissions cfg
    where cfg.subscription_plan_id = pr.subscription_plan_id
      and cfg.is_active = true
  );

-- Add a store-level idempotency guard to the existing atomic payment approval
-- function. A snapshot package_id marks the one initial activation commission.
do $patch$
declare
  v_def text;
  v_old text := $old$if found and coalesce(v_commission_nio, 0) > 0 then$old$;
  v_new text := $new$if found
     and coalesce(v_commission_nio, 0) > 0
     and not exists (
       select 1
       from public.sales_agent_commissions existing
       where existing.store_id = v_req.store_id
         and existing.commission_package_id is not null
     ) then$new$;
begin
  v_def := pg_get_functiondef('public.admin_approve_payment_request(uuid)'::regprocedure);
  if position(v_old in v_def) > 0 then
    v_def := replace(v_def, v_old, v_new);
  elsif position(v_new in v_def) = 0 then
    raise exception 'No se encontró el bloque de comisión esperado en admin_approve_payment_request.';
  end if;
  execute v_def;
end;
$patch$;

-- Include the real store name in both dashboard RPC payloads so the history
-- can identify the business without exposing only its internal store slug.
do $patch$
declare
  v_def text;
  v_old text := $old$'commissions',(select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc),'[]'::jsonb) from public.sales_agent_commissions c where c.agent_id=v_agent.id),$old$;
  v_new text := $new$'commissions',(select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('store_name',s.store_name) order by c.created_at desc),'[]'::jsonb) from public.sales_agent_commissions c left join public.stores s on s.id=c.store_id where c.agent_id=v_agent.id),$new$;
  v_admin_old text := $old$
    'commissions', (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at desc), '[]'::jsonb)
      from public.sales_agent_commissions c
      where c.agent_id = v_agent.id
    ),$old$;
  v_admin_new text := $new$
    'commissions', (
      select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('store_name', s.store_name) order by c.created_at desc), '[]'::jsonb)
      from public.sales_agent_commissions c
      left join public.stores s on s.id = c.store_id
      where c.agent_id = v_agent.id
    ),$new$;
begin
  v_def := pg_get_functiondef('public.sales_agent_dashboard()'::regprocedure);
  if position(v_old in v_def) > 0 then
    v_def := replace(v_def, v_old, v_new);
  elsif position(v_new in v_def) = 0 then
    raise exception 'No se encontró el bloque de comisiones en sales_agent_dashboard.';
  end if;
  execute v_def;

  v_def := pg_get_functiondef('public.admin_sales_agent_dashboard(uuid)'::regprocedure);
  if position(v_admin_old in v_def) > 0 then
    v_def := replace(v_def, v_admin_old, v_admin_new);
  elsif position(v_admin_new in v_def) = 0 then
    raise exception 'No se encontró el bloque de comisiones en admin_sales_agent_dashboard.';
  end if;
  execute v_def;
end;
$patch$;
