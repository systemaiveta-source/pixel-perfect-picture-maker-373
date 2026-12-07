do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_business_branch(text,text,text,text,text,text,text,text)'::regprocedure)
    into v_definition;

  if position('v_monthly_price := case when v_count < v_rule.included_branches then 0 else v_rule.additional_branch_price_usd end;' in v_definition)=0 then
    raise exception 'No se encontró la lógica antigua de sucursales gratuitas; se cancela la migración para evitar modificar una función inesperada.';
  end if;

  v_definition := replace(
    v_definition,
    'v_monthly_price := case when v_count < v_rule.included_branches then 0 else v_rule.additional_branch_price_usd end;',
    'v_monthly_price := v_rule.additional_branch_price_usd;'
  );
  v_definition := replace(
    v_definition,
    'v_status := case when v_monthly_price=0 then ''active'' else ''pending_payment'' end;',
    'v_status := ''pending_payment'';'
  );
  v_definition := replace(
    v_definition,
    '''included_branches'',v_rule.included_branches',
    '''max_branches'',v_rule.included_branches'
  );
  v_definition := replace(
    v_definition,
    '''plan_id'',v_plan_id',
    '''plan_id'',v_plan_id'
  );

  execute v_definition;
end
$migration$;