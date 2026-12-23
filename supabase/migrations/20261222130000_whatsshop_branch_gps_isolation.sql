-- Branch creation must not inherit the primary store's pickup coordinates.
-- Keep the existing 8-argument RPC as the single source of branch creation,
-- and expose the 9-argument signature already used by BusinessBranchesManager.
create or replace function public.create_business_branch(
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

  -- The existing function enforces owner/admin authorization, membership,
  -- branch entitlements, billing state, and all current branch provisioning.
  v_result := public.create_business_branch(
    p_primary_store_id,
    p_branch_name,
    p_branch_slug,
    p_whatsapp_number,
    p_store_address,
    p_city,
    p_region,
    p_country_code
  );

  v_branch_store_id := v_result ->> 'store_id';
  if coalesce(v_branch_store_id, '') = '' then
    raise exception 'No se pudo identificar la tienda de la sucursal creada.';
  end if;

  -- A new branch must set its own GPS from its own dashboard before discovery.
  -- This prevents the primary store's coordinates from being shown as the
  -- branch location. The branch-specific logo is also persisted as requested
  -- by the existing frontend call.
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
$function$;

revoke all on function public.create_business_branch(text,text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_business_branch(text,text,text,text,text,text,text,text,text) to authenticated;
