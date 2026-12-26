-- Allow a directory promoter to register an existing WhatsShop store in the National Directory
-- using only the owner's account email. Store and Directory memberships remain independent.

create or replace function public.sales_agent_lookup_store_for_directory_by_email(
  p_owner_email text
)
returns table(
  store_id text,
  business_name text,
  category text,
  description text,
  logo_url text,
  phone text,
  whatsapp_number text,
  owner_contact_name text,
  address text,
  city text,
  region text,
  country_code text,
  google_maps_url text,
  latitude double precision,
  longitude double precision,
  membership_status text,
  membership_expires_at timestamptz,
  already_in_directory boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
begin
  if auth.uid() is null or not public.is_directory_promoter() then
    raise exception 'No tienes permiso para consultar tiendas del Directorio.' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe un correo válido.';
  end if;

  return query
  select
    s.id,
    s.store_name,
    coalesce(nullif(s.store_category, ''), 'otros'),
    coalesce(s.tagline, ''),
    coalesce(s.logo_url, ''),
    coalesce(p.whatsapp_number, ''),
    coalesce(s.whatsapp_number, ''),
    coalesce(p.owner_name, ''),
    coalesce(s.store_address, ''),
    coalesce(s.city, ''),
    coalesce(s.region, ''),
    coalesce(nullif(s.store_country_code, ''), nullif(s.country_code, ''), p.country_code, '+505'),
    ''::text,
    s.latitude,
    s.longitude,
    coalesce(s.membership_status, 'pending'),
    s.subscription_expires_at,
    exists (
      select 1
      from public.business_directory_entries e
      where e.store_id = s.id
         or lower(e.owner_email) = v_email
    )
  from public.profiles p
  join public.stores s on s.owner_uid = p.uid
  where lower(p.email) = v_email
    and coalesce(s.is_business_branch, false) = false
  order by s.created_at desc
  limit 2;
end;
$function$;

revoke all on function public.sales_agent_lookup_store_for_directory_by_email(text) from public;
grant execute on function public.sales_agent_lookup_store_for_directory_by_email(text) to authenticated;

-- Register the Directory membership with the existing C$100 payment/approval rules,
-- then link the new Directory row to the existing store in the same transaction.
create or replace function public.sales_agent_register_directory_business_from_store_email(
  p_owner_email text,
  p_payment_method_id text,
  p_receipt_path text default '',
  p_reference_number text default '',
  p_category text default '',
  p_description text default '',
  p_logo_url text default '',
  p_phone text default '',
  p_whatsapp_number text default '',
  p_owner_contact_name text default '',
  p_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '',
  p_google_maps_url text default '',
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_store record;
  v_matches integer := 0;
  v_slug text;
  v_result jsonb;
  v_entry_id uuid;
begin
  if auth.uid() is null or not public.is_directory_promoter() then
    raise exception 'No tienes permiso para registrar comercios en el Directorio.' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe un correo válido.';
  end if;

  select count(*) into v_matches
  from public.profiles p
  join public.stores s on s.owner_uid = p.uid
  where lower(p.email) = v_email
    and coalesce(s.is_business_branch, false) = false;

  if v_matches = 0 then
    raise exception 'No encontramos una tienda WhatsShop para ese correo. Verifica el correo del propietario.';
  elsif v_matches > 1 then
    raise exception 'Este correo tiene varias tiendas WhatsShop. Administración debe identificar cuál corresponde al Directorio.';
  end if;

  select
    s.*,
    p.email as owner_email,
    p.owner_name as owner_contact_name,
    p.whatsapp_number as owner_phone
  into v_store
  from public.profiles p
  join public.stores s on s.owner_uid = p.uid
  where lower(p.email) = v_email
    and coalesce(s.is_business_branch, false) = false
  for update of s;

  if exists (
    select 1
    from public.business_directory_entries e
    where e.store_id = v_store.id
       or lower(e.owner_email) = v_email
  ) then
    raise exception 'Este comercio ya está registrado en el Directorio. No se creará una ficha duplicada.';
  end if;

  v_slug := trim(both '-' from regexp_replace(lower(v_store.store_name), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'comercio'; end if;
  v_slug := left(v_slug, 60) || '-' || substr(md5(v_store.id), 1, 12);

  v_result := public.sales_agent_register_directory_business(
    v_store.store_name,
    v_slug,
    coalesce(nullif(p_category, ''), nullif(v_store.store_category, ''), 'otros'),
    coalesce(nullif(p_description, ''), v_store.tagline, ''),
    coalesce(nullif(p_logo_url, ''), v_store.logo_url, ''),
    coalesce(nullif(p_phone, ''), v_store.owner_phone, ''),
    coalesce(nullif(p_whatsapp_number, ''), v_store.whatsapp_number, ''),
    coalesce(nullif(p_owner_contact_name, ''), v_store.owner_contact_name, ''),
    coalesce(nullif(p_address, ''), v_store.store_address, ''),
    coalesce(nullif(p_city, ''), v_store.city, ''),
    coalesce(nullif(p_region, ''), v_store.region, ''),
    coalesce(nullif(p_country_code, ''), nullif(v_store.store_country_code, ''), nullif(v_store.country_code, ''), '+505'),
    coalesce(p_google_maps_url, ''),
    'manual_address',
    coalesce(p_latitude, v_store.latitude),
    coalesce(p_longitude, v_store.longitude),
    p_payment_method_id,
    coalesce(p_receipt_path, ''),
    coalesce(p_reference_number, '')
  );

  v_entry_id := (v_result->>'entry_id')::uuid;

  update public.business_directory_entries
     set store_id = v_store.id,
         owner_email = v_email,
         updated_at = now()
   where id = v_entry_id
     and created_by = auth.uid()
     and store_id is null;

  if not found then
    raise exception 'No se pudo vincular la ficha del Directorio con la tienda existente.';
  end if;

  return v_result || jsonb_build_object('store_id', v_store.id, 'linked_existing_store', true);
end;
$function$;

revoke all on function public.sales_agent_register_directory_business_from_store_email(
  text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,double precision,double precision
) from public;
grant execute on function public.sales_agent_register_directory_business_from_store_email(
  text,text,text,text,text,text,text,text,text,text,text,text,text,text,text,double precision,double precision
) to authenticated;
