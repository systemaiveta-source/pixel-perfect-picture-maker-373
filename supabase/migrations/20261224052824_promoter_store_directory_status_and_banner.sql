DO $$
DECLARE
  v_definition text;
  v_old text := $old$  IF btrim(coalesce(v_profile.whatsapp_number, '')) = '' THEN
    RAISE EXCEPTION 'El propietario debe registrar un número de WhatsApp en su cuenta antes de crear la tienda.';
  END IF;$old$;
  v_new text := $new$  IF v_store_whatsapp = '' AND btrim(coalesce(v_profile.whatsapp_number, '')) = '' THEN
    RAISE EXCEPTION 'Agrega el WhatsApp del comercio o solicita al propietario que lo registre en su cuenta.';
  END IF;$new$;
BEGIN
  SELECT pg_get_functiondef('public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text,text)'::regprocedure) INTO v_definition;
  IF position(v_old in v_definition) = 0 THEN RAISE EXCEPTION 'No se encontró la validación de WhatsApp esperada; migración cancelada.'; END IF;
  EXECUTE replace(v_definition, v_old, v_new);
END $$;

DROP FUNCTION public.sales_agent_lookup_directory_business_by_email(text);
CREATE FUNCTION public.sales_agent_lookup_directory_business_by_email(p_owner_email text)
RETURNS TABLE(
  id uuid, store_id text, business_name text, category text, description text,
  logo_url text, phone text, whatsapp_number text, owner_contact_name text,
  address text, city text, region text, country_code text, google_maps_url text,
  latitude double precision, longitude double precision,
  membership_status text, membership_expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_email text := lower(btrim(coalesce(p_owner_email, '')));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_directory_promoter() THEN RAISE EXCEPTION 'No tienes permiso para consultar el Directorio.' USING errcode = '42501'; END IF;
  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN RAISE EXCEPTION 'Escribe un correo válido.'; END IF;
  RETURN QUERY
  SELECT e.id, e.store_id, e.business_name, e.category, e.description, e.logo_url,
    e.phone, e.whatsapp_number, e.owner_contact_name, e.address, e.city, e.region,
    e.country_code, e.google_maps_url, e.latitude, e.longitude, e.membership_status,
    e.membership_expires_at
  FROM public.business_directory_entries e
  WHERE lower(e.owner_email) = v_email AND (e.created_by = auth.uid() OR e.created_by IS NULL)
  ORDER BY e.created_at DESC LIMIT 2;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.sales_agent_lookup_directory_business_by_email(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text, p_store_name text, p_slug text, p_store_category text,
  p_logo_url text, p_store_address text, p_city text, p_region text,
  p_country_code text, p_store_whatsapp text, p_latitude double precision,
  p_longitude double precision, p_subscription_plan_id text,
  p_payment_method_id text, p_receipt_image_path text, p_reference_number text,
  p_banner_url text
)
RETURNS TABLE(store_id text, store_slug text, payment_request_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_created record;
BEGIN
  SELECT * INTO v_created FROM public.sales_agent_create_store_for_owner_from_directory(
    p_owner_email, p_store_name, p_slug, p_store_category, p_logo_url, p_store_address,
    p_city, p_region, p_country_code, p_store_whatsapp, p_latitude, p_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path, p_reference_number
  );
  UPDATE public.store_settings SET hero_image_url = coalesce(nullif(btrim(p_banner_url), ''), hero_image_url),
    updated_at = now() WHERE store_id = v_created.store_id;
  RETURN QUERY SELECT v_created.store_id, v_created.store_slug, v_created.payment_request_id;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.sales_agent_create_store_for_owner_from_directory(text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text,text,text) TO authenticated;
