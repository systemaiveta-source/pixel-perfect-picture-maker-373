-- Correct the installed POS function's grouped stock validation loop.
do $$
declare
  v_def text;
  v_old text := 'for v_item in select value from jsonb_array_elements(p_items) loop';
  v_new text := 'for v_item in select jsonb_build_object(''product_id'', value->>''product_id'', ''quantity'', sum(greatest(coalesce((value->>''quantity'')::integer,0),0))) from jsonb_array_elements(p_items) group by value->>''product_id'' loop';
begin
  select pg_get_functiondef('public.create_pos_sale(text,jsonb,text,text,text,numeric,text)'::regprocedure) into v_def;
  if position(v_old in v_def) = 0 then
    raise exception 'POS grouped validation correction aborted: expected loop not found.';
  end if;
  v_def := replace(v_def, v_old, v_new);
  execute v_def;
end;
$$;