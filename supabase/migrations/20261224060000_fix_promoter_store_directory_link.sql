CREATE OR REPLACE FUNCTION public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text, p_store_name text, p_slug text, p_store_category text,
  p_logo_url text DEFAULT ''::text, p_store_address text DEFAULT ''::text,
  p_city text DEFAULT ''::text, p_region text DEFAULT ''::text,
  p_country_code text DEFAULT '+505'::text, p_store_whatsapp text DEFAULT ''::text,
  p_latitude double precision DEFAULT NULL::double precision,
  p_longitude double precision DEFAULT NULL::double precision,
  p_subscription_plan_id text DEFAULT ''::text, p_payment_method_id text DEFAULT ''::text,
  p_receipt_image_path text DEFAULT ''::text, p_reference_number text DEFAULT ''::text
)
RETURNS TABLE(store_id text, store_slug text, payment_request_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry public.business_directory_entries%rowtype;
  v_matches integer := 0;
  v_global_matches integer := 0;
  v_global_linked integer := 0;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_logo text := coalesce(p_logo_url, '');
  v_address text := btrim(coalesce(p_store_address, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_country_code text := coalesce(nullif(p_country_code, ''), '+505');
  v_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_latitude double precision := p_latitude;
  v_longitude double precision := p_longitude;
  v_description text := '';
  v_created record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida.' USING errcode = '42501';
  END IF;
  IF v_email = '' OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Escribe el correo de una cuenta propietaria válida.';
  END IF;

  SELECT count(*) INTO v_matches FROM public.business_directory_entries e
  WHERE lower(e.owner_email) = v_email AND (e.created_by = auth.uid() OR e.created_by IS NULL);
  SELECT count(*) INTO v_global_matches FROM public.business_directory_entries e WHERE lower(e.owner_email) = v_email;
  SELECT count(*) INTO v_global_linked FROM public.business_directory_entries e
  WHERE lower(e.owner_email) = v_email AND e.store_id IS NOT NULL;

  IF v_global_linked > 0 THEN
    RAISE EXCEPTION 'Este correo ya tiene una tienda WhatsShop vinculada al Directorio. No se creará una segunda tienda.';
  ELSIF v_matches > 1 THEN
    RAISE EXCEPTION 'Este correo tiene más de un comercio en el Directorio. Debes identificar cuál comercio deseas convertir en tienda.';
  ELSIF v_matches = 0 AND v_global_matches > 0 THEN
    RAISE EXCEPTION 'Este comercio está registrado por otro promotor. Solicita que administración autorice o realice la vinculación para conservar la atribución correcta.';
  ELSIF v_global_matches > v_matches THEN
    RAISE EXCEPTION 'Hay otro registro del Directorio con este correo. Administración debe revisar la duplicidad antes de crear la tienda.';
  ELSIF v_matches = 1 THEN
    SELECT * INTO v_entry FROM public.business_directory_entries e
    WHERE lower(e.owner_email) = v_email AND (e.created_by = auth.uid() OR e.created_by IS NULL) FOR UPDATE;
    IF v_entry.store_id IS NOT NULL THEN
      RAISE EXCEPTION 'Este comercio del Directorio ya tiene una tienda WhatsShop vinculada.';
    END IF;
    v_name := btrim(v_entry.business_name);
    v_category := coalesce(nullif(v_entry.category, ''), 'tienda');
    v_logo := coalesce(v_entry.logo_url, '');
    v_address := btrim(v_entry.address);
    v_city := btrim(v_entry.city);
    v_region := coalesce(v_entry.region, '');
    v_country_code := coalesce(nullif(v_entry.country_code, ''), '+505');
    v_whatsapp := coalesce(nullif(btrim(v_entry.whatsapp_number), ''), v_whatsapp);
    v_latitude := v_entry.latitude;
    v_longitude := v_entry.longitude;
    v_description := coalesce(v_entry.description, '');
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    IF v_slug = '' THEN v_slug := 'comercio'; END IF;
    v_slug := left(v_slug, 48) || '-' || substr(gen_random_uuid()::text, 1, 8);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles p JOIN public.stores s ON s.owner_uid = p.uid
    WHERE lower(p.email) = v_email AND lower(s.store_name) = lower(v_name)
      AND coalesce(s.is_business_branch, false) = false
  ) THEN
    RAISE EXCEPTION 'Ya existe una tienda WhatsShop con ese nombre para este propietario. Solicita que administración la vincule en lugar de crear otra.';
  END IF;

  SELECT * INTO v_created FROM public.sales_agent_create_store_for_owner(
    v_email, v_name, v_slug, v_category, v_logo, v_address, v_city,
    v_region, v_country_code, v_whatsapp, v_latitude, v_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path, p_reference_number
  );

  IF v_matches = 1 THEN
    UPDATE public.stores SET tagline = left(v_description, 240) WHERE id = v_created.store_id;
    UPDATE public.business_directory_entries AS directory_entry
       SET store_id = v_created.store_id
     WHERE directory_entry.id = v_entry.id AND directory_entry.store_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo vincular la tienda al registro del Directorio.'; END IF;
  END IF;

  RETURN QUERY SELECT v_created.store_id, v_created.store_slug, v_created.payment_request_id;
END;
$function$;
