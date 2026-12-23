-- Directory membership is a separate monthly affiliation from WhatsShop store plans.
-- Agreed conversion for this fee: USD 1 = NIO 37; NIO 100 rounds to USD 2.70.

CREATE OR REPLACE FUNCTION public.admin_record_business_directory_payment(p_entry_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_entry public.business_directory_entries%rowtype;
  v_started_at timestamptz;
  v_expires_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(), false) THEN
    RAISE EXCEPTION 'Solo el administrador puede registrar pagos del Directorio.'
      USING errcode = '42501';
  END IF;

  IF p_entry_id IS NULL THEN
    RAISE EXCEPTION 'El comercio es obligatorio.';
  END IF;

  SELECT * INTO v_entry
  FROM public.business_directory_entries
  WHERE id = p_entry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el comercio del Directorio.';
  END IF;

  v_started_at := coalesce(v_entry.membership_started_at, now());
  v_expires_at := greatest(coalesce(v_entry.membership_expires_at, now()), now()) + interval '1 month';

  UPDATE public.business_directory_entries
  SET membership_plan = 'monthly',
      membership_status = 'active',
      membership_started_at = v_started_at,
      membership_expires_at = v_expires_at,
      last_payment_amount_usd = 2.70,
      last_payment_amount_nio = 100,
      is_published = true,
      updated_at = now()
  WHERE id = p_entry_id;

  RETURN jsonb_build_object(
    'entry_id', p_entry_id,
    'amount_usd', 2.70,
    'amount_nio', 100,
    'exchange_rate_nio_per_usd', 37,
    'membership_started_at', v_started_at,
    'membership_expires_at', v_expires_at,
    'membership_status', 'active'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.register_local_business_directory_listing(
  p_business_name text,
  p_category text,
  p_description text,
  p_logo_url text,
  p_phone text,
  p_whatsapp_number text,
  p_address text,
  p_city text,
  p_region text,
  p_latitude double precision,
  p_longitude double precision,
  p_google_maps_url text,
  p_amount_nio numeric DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_agent_id uuid;
  v_listing_id uuid;
  v_slug text;
  v_base text;
  v_start timestamptz := now();
  v_expiry timestamptz := now() + interval '1 month';
BEGIN
  IF v_uid IS NULL OR NOT coalesce(public.is_sales_agent(), false) THEN
    RAISE EXCEPTION 'Solo los ejecutivos activos pueden registrar comercios.' USING errcode = '42501';
  END IF;
  IF p_amount_nio IS DISTINCT FROM 100 THEN
    RAISE EXCEPTION 'El pago de afiliación debe ser exactamente C$100 en efectivo.';
  END IF;
  IF char_length(trim(coalesce(p_business_name,''))) NOT BETWEEN 2 AND 120
     OR char_length(trim(coalesce(p_address,''))) < 3
     OR char_length(trim(coalesce(p_city,''))) < 2 THEN
    RAISE EXCEPTION 'Nombre, dirección exacta y ciudad son obligatorios.';
  END IF;
  IF (p_latitude IS NULL) <> (p_longitude IS NULL)
     OR (p_latitude IS NOT NULL AND (p_latitude < -90 OR p_latitude > 90))
     OR (p_longitude IS NOT NULL AND (p_longitude < -180 OR p_longitude > 180)) THEN
    RAISE EXCEPTION 'Las coordenadas GPS no son válidas.';
  END IF;
  SELECT id INTO v_agent_id
  FROM public.sales_agents
  WHERE user_id = v_uid AND status = 'active'
  LIMIT 1;
  IF v_agent_id IS NULL THEN
    RAISE EXCEPTION 'No se encontró un perfil de ejecutivo activo.' USING errcode = '42501';
  END IF;

  v_base := trim(both '-' from regexp_replace(lower(trim(p_business_name)), '[^a-z0-9]+', '-', 'g'));
  IF v_base = '' THEN v_base := 'comercio'; END IF;
  v_slug := left(v_base, 70) || '-' || substr(gen_random_uuid()::text, 1, 8);

  INSERT INTO public.local_business_listings (
    business_name, slug, category, description, logo_url, phone, whatsapp_number,
    address, city, region, latitude, longitude, google_maps_url,
    membership_status, membership_started_at, membership_expires_at, created_by
  ) VALUES (
    trim(p_business_name), v_slug, coalesce(nullif(trim(p_category),''),'otros'),
    coalesce(p_description,''), coalesce(p_logo_url,''), coalesce(p_phone,''),
    coalesce(p_whatsapp_number,''), trim(p_address), trim(p_city), coalesce(p_region,''),
    p_latitude, p_longitude, coalesce(p_google_maps_url,''),
    'active', v_start, v_expiry, v_uid
  ) RETURNING id INTO v_listing_id;

  INSERT INTO public.local_business_directory_payments (
    listing_id, sales_agent_id, amount_nio, payment_method,
    received_at, membership_starts_at, membership_expires_at, recorded_by
  ) VALUES (v_listing_id, v_agent_id, 100, 'cash', v_start, v_start, v_expiry, v_uid);

  RETURN jsonb_build_object(
    'listing_id', v_listing_id,
    'slug', v_slug,
    'membership_started_at', v_start,
    'membership_expires_at', v_expiry,
    'amount_nio', 100,
    'amount_usd', 2.70,
    'exchange_rate_nio_per_usd', 37,
    'payment_method', 'cash'
  );
END;
$function$;
