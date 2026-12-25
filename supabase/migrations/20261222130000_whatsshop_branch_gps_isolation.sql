-- Give every branch its own location. Preserve the full production RPC when it
-- already exists; older migration-only environments receive a compatibility
-- overload that delegates to their existing 8-argument branch-creation RPC.
do $migration$
declare
  v_definition text;
  v_marker text := '''is_business_branch'',true,''primary_store_id'',v_main.id,';
  v_replacement text := '''is_business_branch'',true,''primary_store_id'',v_main.id,''latitude'',null,''longitude'',null,';
begin
  if to_regprocedure('public.create_business_branch(text,text,text,text,text,text,text,text,text)') is not null then
    select pg_get_functiondef(
      'public.create_business_branch(text,text,text,text,text,text,text,text,text)'::regprocedure
    ) into v_definition;

    if position(v_marker in v_definition) = 0 then
      raise exception 'No se encontró el bloque esperado de creación de sucursal; se cancela para proteger la función actual.';
    end if;

    if position(v_replacement in v_definition) = 0 then
      v_definition := replace(v_definition, v_marker, v_replacement);
      execute v_definition;
    end if;
  else
    execute $create_function$
      create function public.create_business_branch(
        p_primary_store_id text,
        p_branch_name text,
        p_branch_slug text,
        p_whatsapp_number text,
        p_store_address text,
        p_city text,
        p_region text,
        p_country_code text,
        p_logo_url text
      )
      returns jsonb
      language plpgsql
      security definer
      set search_path = ''
      as $function$
      declare
        v_result jsonb;
        v_branch_store_id text;
      begin
        if auth.uid() is null then
          raise exception 'Debes iniciar sesión.' using errcode = '42501';
        end if;

        v_result := public.create_business_branch(
          p_primary_store_id, p_branch_name, p_branch_slug, p_whatsapp_number,
          p_store_address, p_city, p_region, p_country_code
        );

        v_branch_store_id := v_result ->> 'store_id';
        if coalesce(v_branch_store_id, '') = '' then
          raise exception 'No se pudo identificar la tienda de la sucursal creada.';
        end if;

        update public.stores
           set latitude = null,
               longitude = null,
               logo_url = coalesce(nullif(trim(p_logo_url), ''), logo_url),
               updated_at = now()
         where id = v_branch_store_id;

        if not found then
          raise exception 'No se pudo guardar la configuración inicial de la sucursal.';
        end if;

        return v_result;
      end;
      $function$
    $create_function$;
  end if;
end
$migration$;

revoke all on function public.create_business_branch(text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_business_branch(text,text,text,text,text,text,text,text,text) to authenticated;
