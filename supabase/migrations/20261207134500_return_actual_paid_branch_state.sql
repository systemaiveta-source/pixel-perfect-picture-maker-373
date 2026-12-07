do $migration$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.create_business_branch(text,text,text,text,text,text,text,text)'::regprocedure)
    into v_definition;

  if position('  return jsonb_build_object(' in v_definition)=0 then
    raise exception 'No se encontró el bloque de respuesta esperado en create_business_branch.';
  end if;

  v_definition := replace(
    v_definition,
    '  return jsonb_build_object(',
    '  select monthly_price_usd,status into v_monthly_price,v_status from public.business_branches where id=v_branch_id;' || chr(10) || chr(10) ||
    '  return jsonb_build_object('
  );

  execute v_definition;
end
$migration$;