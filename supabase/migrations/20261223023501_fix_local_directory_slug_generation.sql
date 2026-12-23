-- Keep directory registration independent from optional unaccent extensions.
create or replace function public.register_local_business_directory_listing(
  p_business_name text, p_category text, p_description text, p_logo_url text,
  p_phone text, p_whatsapp_number text, p_address text, p_city text, p_region text,
  p_latitude double precision, p_longitude double precision, p_google_maps_url text,
  p_amount_nio numeric default 100
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid(); v_agent_id uuid; v_listing_id uuid; v_slug text; v_base text;
  v_start timestamptz := now(); v_expiry timestamptz := now() + interval '1 year';
begin
  if v_uid is null or not coalesce(public.is_sales_agent(), false) then
    raise exception 'Solo los ejecutivos activos pueden registrar comercios.' using errcode = '42501';
  end if;
  if p_amount_nio is distinct from 100 then raise exception 'El pago de afiliación debe ser exactamente C$100 en efectivo.'; end if;
  if char_length(trim(coalesce(p_business_name,''))) not between 2 and 120 or char_length(trim(coalesce(p_address,''))) < 3 or char_length(trim(coalesce(p_city,''))) < 2 then
    raise exception 'Nombre, dirección exacta y ciudad son obligatorios.';
  end if;
  if (p_latitude is null) <> (p_longitude is null) or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90)) or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'Las coordenadas GPS no son válidas.';
  end if;
  select id into v_agent_id from public.sales_agents where user_id = v_uid and status = 'active' limit 1;
  if v_agent_id is null then raise exception 'No se encontró un perfil de ejecutivo activo.' using errcode = '42501'; end if;
  v_base := trim(both '-' from regexp_replace(lower(trim(p_business_name)), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'comercio'; end if;
  v_slug := left(v_base, 70) || '-' || substr(gen_random_uuid()::text, 1, 8);
  insert into public.local_business_listings (business_name,slug,category,description,logo_url,phone,whatsapp_number,address,city,region,latitude,longitude,google_maps_url,membership_status,membership_started_at,membership_expires_at,created_by)
  values (trim(p_business_name),v_slug,coalesce(nullif(trim(p_category),''),'otros'),coalesce(p_description,''),coalesce(p_logo_url,''),coalesce(p_phone,''),coalesce(p_whatsapp_number,''),trim(p_address),trim(p_city),coalesce(p_region,''),p_latitude,p_longitude,coalesce(p_google_maps_url,''),'active',v_start,v_expiry,v_uid)
  returning id into v_listing_id;
  insert into public.local_business_directory_payments (listing_id,sales_agent_id,amount_nio,payment_method,received_at,membership_starts_at,membership_expires_at,recorded_by)
  values (v_listing_id,v_agent_id,100,'cash',v_start,v_start,v_expiry,v_uid);
  return jsonb_build_object('listing_id',v_listing_id,'slug',v_slug,'membership_started_at',v_start,'membership_expires_at',v_expiry,'amount_nio',100,'payment_method','cash');
end;
$$;
revoke all on function public.register_local_business_directory_listing(text,text,text,text,text,text,text,text,text,double precision,double precision,text,numeric) from public, anon;
grant execute on function public.register_local_business_directory_listing(text,text,text,text,text,text,text,text,text,double precision,double precision,text,numeric) to authenticated;