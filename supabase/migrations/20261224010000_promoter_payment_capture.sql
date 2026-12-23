-- Promoter payment capture for independent Directory memberships and WhatsShop store subscriptions.
-- Directory cash is marked received by the promoter and activates the Directory membership.
-- Non-cash Directory payments and all store subscriptions remain pending admin approval.

CREATE OR REPLACE FUNCTION public.sales_agent_register_directory_business(
  p_business_name text,
  p_slug text,
  p_category text,
  p_description text,
  p_logo_url text,
  p_phone text,
  p_whatsapp_number text,
  p_owner_contact_name text,
  p_address text,
  p_city text,
  p_region text,
  p_country_code text,
  p_google_maps_url text,
  p_registration_source text,
  p_latitude double precision,
  p_longitude double precision,
  p_payment_method_id text,
  p_receipt_path text DEFAULT '',
  p_reference_number text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_agent public.sales_agents%rowtype;
  v_method jsonb;
  v_entry_id uuid;
  v_payment_id uuid;
  v_cash boolean := coalesce(p_payment_method_id, '') = 'promoter-cash';
  v_now timestamptz := now();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida.' USING errcode = '42501';
  END IF;

  SELECT sa.* INTO v_agent
  FROM public.sales_agents sa
  JOIN public.user_roles ur ON ur.user_id = sa.user_id AND ur.role = 'sales_agent'
  WHERE sa.user_id = auth.uid()
    AND sa.status = 'active'
    AND sa.directory_access_enabled = true
  FOR UPDATE OF sa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes habilitado el registro del Directorio.' USING errcode = '42501';
  END IF;

  IF length(btrim(coalesce(p_business_name, ''))) < 2
     OR length(btrim(coalesce(p_business_name, ''))) > 120
     OR btrim(coalesce(p_address, '')) = ''
     OR btrim(coalesce(p_city, '')) = '' THEN
    RAISE EXCEPTION 'Completa el nombre, la dirección y la ciudad del comercio.';
  END IF;
  IF coalesce(p_slug, '') !~ '^[a-z0-9-]{3,90}$' THEN
    RAISE EXCEPTION 'El enlace del comercio no es válido.';
  END IF;
  IF p_latitude IS NOT NULL AND (p_latitude < -90 OR p_latitude > 90) THEN
    RAISE EXCEPTION 'La latitud no es válida.';
  END IF;
  IF p_longitude IS NOT NULL AND (p_longitude < -180 OR p_longitude > 180) THEN
    RAISE EXCEPTION 'La longitud no es válida.';
  END IF;

  IF v_cash THEN
    IF coalesce(p_receipt_path, '') <> '' THEN
      RAISE EXCEPTION 'El pago en efectivo no requiere comprobante.';
    END IF;
  ELSE
    SELECT methods.item INTO v_method
    FROM public.platform_settings ps,
         LATERAL jsonb_array_elements(coalesce(ps.payment_methods, '[]'::jsonb)) AS methods(item)
    WHERE ps.id = 'plans'
      AND methods.item->>'id' = p_payment_method_id
      AND coalesce((methods.item->>'enabled')::boolean, false)
      AND coalesce((methods.item->>'subscriptions')::boolean, false)
    LIMIT 1;
    IF v_method IS NULL THEN
      RAISE EXCEPTION 'Selecciona un método de pago habilitado.';
    END IF;
    IF btrim(coalesce(p_receipt_path, '')) = ''
       OR split_part(p_receipt_path, '/', 1) <> auth.uid()::text
       OR NOT EXISTS (
         SELECT 1 FROM storage.objects o
         WHERE o.bucket_id = 'promoter-store-payment-proofs'
           AND o.name = p_receipt_path
       ) THEN
      RAISE EXCEPTION 'Adjunta un comprobante válido guardado de forma privada para continuar.';
    END IF;
  END IF;

  INSERT INTO public.business_directory_entries (
    store_id, business_name, slug, category, description, logo_url, phone,
    whatsapp_number, owner_contact_name, address, city, region, country_code,
    google_maps_url, registration_source, membership_status, membership_plan,
    membership_started_at, membership_expires_at, last_payment_amount_usd,
    last_payment_amount_nio, is_published, created_by, updated_at
  ) VALUES (
    NULL, btrim(p_business_name), p_slug, coalesce(nullif(p_category, ''), 'otros'),
    coalesce(p_description, ''), coalesce(p_logo_url, ''), coalesce(p_phone, ''),
    coalesce(p_whatsapp_number, ''), coalesce(p_owner_contact_name, ''),
    btrim(p_address), btrim(p_city), coalesce(p_region, ''),
    coalesce(nullif(p_country_code, ''), '+505'), coalesce(p_google_maps_url, ''),
    coalesce(nullif(p_registration_source, ''), 'manual_address'),
    CASE WHEN v_cash THEN 'active' ELSE 'pending' END,
    'monthly',
    CASE WHEN v_cash THEN v_now ELSE NULL END,
    CASE WHEN v_cash THEN v_now + interval '1 month' ELSE NULL END,
    CASE WHEN v_cash THEN 2.70 ELSE NULL END,
    CASE WHEN v_cash THEN 100 ELSE NULL END,
    v_cash, auth.uid(), v_now
  ) RETURNING id INTO v_entry_id;

  INSERT INTO public.business_directory_payment_requests (
    directory_entry_id, plan, duration_months, amount_usd, amount_nio,
    exchange_rate_nio_per_usd, payment_method, reference_number,
    receipt_image_url, status, admin_note, reviewed_by, reviewed_at
  ) VALUES (
    v_entry_id, 'monthly', 1, 2.70, 100, 37,
    CASE WHEN v_cash THEN 'promoter-cash' ELSE p_payment_method_id END,
    coalesce(p_reference_number, ''),
    CASE WHEN v_cash THEN '' ELSE p_receipt_path END,
    CASE WHEN v_cash THEN 'approved' ELSE 'pending' END,
    CASE WHEN v_cash
      THEN 'Efectivo recibido por el promotor. Membresía activada. C$100 · US$2.70 · tasa C$37/US$.'
      ELSE 'Comprobante enviado por el promotor; pendiente de revisión administrativa. C$100 · US$2.70 · tasa C$37/US$.'
    END,
    NULL, NULL
  ) RETURNING id INTO v_payment_id;

  RETURN jsonb_build_object(
    'entry_id', v_entry_id,
    'payment_request_id', v_payment_id,
    'payment_status', CASE WHEN v_cash THEN 'received_by_promoter' ELSE 'pending' END,
    'membership_status', CASE WHEN v_cash THEN 'active' ELSE 'pending' END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sales_agent_register_directory_business(text,text,text,text,text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sales_agent_register_directory_business(text,text,text,text,text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text) TO authenticated;


-- Allow the assigned promoter to submit a pending subscription request for a store
-- created for an existing owner. Normal owner checkout keeps its existing quote validation.
CREATE OR REPLACE FUNCTION public.validate_subscription_payment_request()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_plan_config jsonb;
  v_expected_amount numeric;
  v_is_assigned_promoter boolean := false;
BEGIN
  IF NEW.request_type = 'verification' THEN
    IF NEW.plan <> 'free'
       OR NOT ((NEW.duration_months = 1 AND NEW.amount_usd = 8)
            OR (NEW.duration_months = 12 AND NEW.amount_usd = 84)) THEN
      RAISE EXCEPTION 'El precio o la duración de la verificación no son válidos.';
    END IF;
    IF coalesce(NEW.payment_method_id, '') = '' OR NOT EXISTS (
      SELECT 1 FROM public.platform_settings ps
      CROSS JOIN LATERAL jsonb_array_elements(ps.payment_methods) m(value)
      WHERE ps.id = 'plans'
        AND m.value->>'id' = NEW.payment_method_id
        AND coalesce((m.value->>'enabled')::boolean, false)
        AND coalesce((m.value->>'verification')::boolean, false)
    ) THEN
      RAISE EXCEPTION 'El método de pago no está habilitado para verificación.';
    END IF;
    RETURN NEW;
  END IF;

  IF coalesce(NEW.subscription_plan_id, '') = '' THEN
    RAISE EXCEPTION 'Selecciona un plan válido.';
  END IF;

  SELECT p.value INTO v_plan_config
  FROM public.platform_settings ps
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(ps.subscription_plans) = 'array'
      THEN ps.subscription_plans ELSE '[]'::jsonb END
  ) p(value)
  WHERE ps.id = 'plans'
    AND p.value->>'id' = NEW.subscription_plan_id
    AND coalesce((p.value->>'enabled')::boolean, false)
  LIMIT 1;

  IF v_plan_config IS NULL THEN
    RAISE EXCEPTION 'El plan seleccionado no está disponible.';
  END IF;
  IF v_plan_config->>'plan' IS DISTINCT FROM NEW.plan THEN
    RAISE EXCEPTION 'El plan seleccionado no coincide.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.stores s
    JOIN public.sales_agents sa ON sa.id = s.agent_id
    JOIN public.user_roles ur ON ur.user_id = sa.user_id AND ur.role = 'sales_agent'
    WHERE s.id = NEW.store_id
      AND sa.user_id = (SELECT auth.uid())
      AND sa.status = 'active'
      AND sa.directory_access_enabled = true
  ) INTO v_is_assigned_promoter;

  IF v_is_assigned_promoter THEN
    IF NEW.duration_months NOT IN (1, 12) THEN
      RAISE EXCEPTION 'La duración del plan no es válida.';
    END IF;
    v_expected_amount := CASE
      WHEN NEW.duration_months = 12 THEN round(
        (v_plan_config->>'priceUsd')::numeric * 12
        * (1 - coalesce((v_plan_config->>'annualDiscountPercent')::numeric, 0) / 100), 2
      )
      ELSE round((v_plan_config->>'priceUsd')::numeric, 2)
    END;
  ELSE
    v_expected_amount := private.calculate_membership_payment_amount(
      NEW.store_id, NEW.subscription_plan_id, NEW.duration_months, NEW.promotion_applied
    );
  END IF;

  IF NEW.amount_usd IS NULL OR abs(NEW.amount_usd - round(v_expected_amount, 2)) > 0.01 THEN
    RAISE EXCEPTION 'El precio o la duración del plan no son válidos. Revisa tu selección de promoción.';
  END IF;

  IF NEW.payment_method_id = 'promoter-cash' THEN
    IF coalesce(NEW.receipt_image_url, '') <> '' THEN
      RAISE EXCEPTION 'El pago en efectivo no debe adjuntar un comprobante de transferencia.';
    END IF;
    IF NOT v_is_assigned_promoter THEN
      RAISE EXCEPTION 'El efectivo solo puede ser registrado por el promotor asignado a esta tienda.';
    END IF;
  ELSE
    IF coalesce(NEW.payment_method_id, '') = '' OR NOT EXISTS (
      SELECT 1 FROM public.platform_settings ps
      CROSS JOIN LATERAL jsonb_array_elements(ps.payment_methods) m(value)
      WHERE ps.id = 'plans'
        AND m.value->>'id' = NEW.payment_method_id
        AND coalesce((m.value->>'enabled')::boolean, false)
        AND coalesce((m.value->>'subscriptions')::boolean, false)
    ) THEN
      RAISE EXCEPTION 'El método de pago no está habilitado para suscripciones.';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

-- Create a store for the already-registered owner and submit its selected subscription payment atomically.
CREATE OR REPLACE FUNCTION public.sales_agent_create_store_for_owner(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_logo_url text DEFAULT '',
  p_store_address text DEFAULT '',
  p_city text DEFAULT '',
  p_region text DEFAULT '',
  p_country_code text DEFAULT '+505',
  p_store_whatsapp text DEFAULT '',
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL,
  p_subscription_plan_id text DEFAULT '',
  p_payment_method_id text DEFAULT '',
  p_receipt_image_path text DEFAULT '',
  p_reference_number text DEFAULT ''
)
RETURNS TABLE(store_id text, store_slug text, payment_request_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_agent public.sales_agents%rowtype;
  v_profile public.profiles%rowtype;
  v_store_id text;
  v_plan jsonb;
  v_method jsonb;
  v_amount numeric(10,2);
  v_duration integer;
  v_plan_code text;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_store_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_payment_request_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Autenticación requerida.' USING errcode = '42501';
  END IF;

  SELECT sa.* INTO v_agent
  FROM public.sales_agents sa
  JOIN public.user_roles ur ON ur.user_id = sa.user_id AND ur.role = 'sales_agent'
  WHERE sa.user_id = auth.uid()
    AND sa.status = 'active'
    AND sa.directory_access_enabled = true
  FOR UPDATE OF sa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No tienes habilitado el acceso para crear tiendas.' USING errcode = '42501';
  END IF;

  IF v_email = '' OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Escribe el correo de una cuenta propietaria válida.';
  END IF;
  SELECT * INTO v_profile FROM public.profiles p WHERE lower(p.email) = v_email LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No existe una cuenta WhatsShop con ese correo. El propietario debe registrarse primero.';
  END IF;
  IF v_profile.status <> 'active' THEN
    RAISE EXCEPTION 'La cuenta propietaria está suspendida o inactiva.';
  END IF;
  IF btrim(coalesce(v_profile.whatsapp_number, '')) = '' THEN
    RAISE EXCEPTION 'El propietario debe registrar un número de WhatsApp en su cuenta antes de crear la tienda.';
  END IF;
  IF v_store_whatsapp = '' THEN v_store_whatsapp := v_profile.whatsapp_number; END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'El nombre de la tienda debe tener entre 2 y 80 caracteres.';
  END IF;
  IF v_slug !~ '^[a-z0-9-]{3,60}$' THEN
    RAISE EXCEPTION 'El enlace de la tienda no es válido.';
  END IF;
  IF v_category NOT IN (
    'restaurante','supermercado','tienda','farmacia','ropa','tecnologia','belleza',
    'hogar','libreria','ferreteria','mascotas','automotriz','vehiculos','renta-autos',
    'servicios','panaderia','carniceria','frutas-verduras','bebidas','joyeria',
    'deportes','jugueteria','floreria','hoteles','viajes','transporte','educacion',
    'inmobiliaria','agropecuario','industrial','imprenta','fotografia','talleres',
    'construccion','clinicas','opticas','lavanderia','eventos','artesanias',
    'segunda-mano','mayorista','otros'
  ) THEN
    RAISE EXCEPTION 'La categoría comercial seleccionada no es válida.';
  END IF;
  IF btrim(coalesce(p_store_address, '')) = '' OR btrim(coalesce(p_city, '')) = '' THEN
    RAISE EXCEPTION 'La dirección y la ciudad del comercio son obligatorias.';
  END IF;
  IF p_latitude IS NOT NULL AND (p_latitude < -90 OR p_latitude > 90) THEN
    RAISE EXCEPTION 'La latitud no es válida.';
  END IF;
  IF p_longitude IS NOT NULL AND (p_longitude < -180 OR p_longitude > 180) THEN
    RAISE EXCEPTION 'La longitud no es válida.';
  END IF;
  IF coalesce(p_country_code, '') !~ '^\+[0-9]{1,4}$' THEN
    RAISE EXCEPTION 'El código telefónico del país no es válido.';
  END IF;

  SELECT plans.item INTO v_plan
  FROM public.platform_settings ps,
       LATERAL jsonb_array_elements(coalesce(ps.subscription_plans, '[]'::jsonb)) AS plans(item)
  WHERE ps.id = 'plans'
    AND plans.item->>'id' = p_subscription_plan_id
    AND coalesce((plans.item->>'enabled')::boolean, false)
    AND coalesce((plans.item->>'priceUsd')::numeric, 0) > 0
  LIMIT 1;
  IF v_plan IS NULL THEN
    RAISE EXCEPTION 'Selecciona un plan activo de WhatsShop.';
  END IF;
  SELECT methods.item INTO v_method
  FROM public.platform_settings ps,
       LATERAL jsonb_array_elements(coalesce(ps.payment_methods, '[]'::jsonb)) AS methods(item)
  WHERE ps.id = 'plans'
    AND methods.item->>'id' = p_payment_method_id
    AND coalesce((methods.item->>'enabled')::boolean, false)
    AND coalesce((methods.item->>'subscriptions')::boolean, false)
  LIMIT 1;
  IF v_method IS NULL THEN
    RAISE EXCEPTION 'Selecciona un método de pago habilitado para suscripciones.';
  END IF;
  IF btrim(coalesce(p_receipt_image_path, '')) = ''
     OR split_part(p_receipt_image_path, '/', 1) <> auth.uid()::text THEN
    RAISE EXCEPTION 'Adjunta el comprobante de pago para continuar.';
  END IF;

  v_duration := greatest(1, coalesce((v_plan->>'durationMonths')::integer, 1));
  v_plan_code := coalesce(v_plan->>'plan', 'free');

  INSERT INTO public.stores (
    id, owner_uid, store_name, slug, country_code, whatsapp_number,
    tagline, logo_url, published, status, plan, store_category,
    products_count, orders_count, agent_id, store_address, city, region,
    latitude, longitude, store_country_code, membership_plan_id
  ) VALUES (
    v_slug, v_profile.uid, v_name, v_slug, coalesce(v_profile.country_code, '+505'),
    v_store_whatsapp, '', coalesce(p_logo_url, ''), false, 'active',
    'free', v_category, 0, 0, v_agent.id, btrim(p_store_address),
    btrim(p_city), btrim(coalesce(p_region, '')), p_latitude, p_longitude,
    coalesce(p_country_code, '+505'), p_subscription_plan_id
  )
  RETURNING id INTO v_store_id;

  INSERT INTO public.store_settings (
    store_id, owner_uid, is_public, location_line, hero_image_url
  ) VALUES (
    v_store_id, v_profile.uid, false,
    concat_ws(', ', nullif(btrim(p_store_address), ''), nullif(btrim(p_city), ''), nullif(btrim(coalesce(p_region, '')), '')),
    coalesce(p_logo_url, '')
  );

  INSERT INTO public.sales_agent_referrals (agent_id, store_id, owner_uid, referral_code)
  VALUES (v_agent.id, v_store_id, v_profile.uid, v_agent.referral_code);

  v_amount := round(
    (v_plan->>'priceUsd')::numeric
    * CASE WHEN v_duration = 12
      THEN 12 * (1 - coalesce((v_plan->>'annualDiscountPercent')::numeric, 0) / 100)
      ELSE v_duration
    END,
    2
  );
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'No se pudo calcular el precio del plan seleccionado.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects o
    WHERE o.bucket_id = 'promoter-store-payment-proofs'
      AND o.name = p_receipt_image_path
      AND split_part(o.name, '/', 1) = auth.uid()::text
  ) THEN
    RAISE EXCEPTION 'El comprobante no existe en el almacenamiento privado del promotor.';
  END IF;

  INSERT INTO public.payment_requests (
    uid, owner_name, owner_email, whatsapp_number, store_id, store_name,
    plan, amount_usd, bank_name, bank_account, reference_number,
    receipt_image_url, status, duration_months, request_type,
    payment_method_id, payment_method_name, payment_checkout_url,
    subscription_plan_id
  ) VALUES (
    v_profile.uid, v_profile.owner_name, v_profile.email, v_store_whatsapp,
    v_store_id, v_name, v_plan_code, v_amount,
    coalesce(v_method->>'name', ''), coalesce(v_method->>'details', ''),
    coalesce(p_reference_number, ''), 'storage://promoter-store-payment-proofs/' || p_receipt_image_path, 'pending',
    v_duration, 'subscription', p_payment_method_id,
    coalesce(v_method->>'name', ''), coalesce(v_method->>'checkoutUrl', ''),
    p_subscription_plan_id
  ) RETURNING id INTO v_payment_request_id;

  RETURN QUERY SELECT v_store_id, v_slug, v_payment_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision,text,text,text,text) TO authenticated;

-- Remove the former payment-less entry point so a promoter cannot bypass the new checkout.
DROP FUNCTION IF EXISTS public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision);


-- Reuse the existing admin activation action: approve the promoter's pending receipt instead
-- of creating a second, unrelated payment record.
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
  v_payment_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(), false) THEN
    RAISE EXCEPTION 'Solo el administrador puede registrar pagos del Directorio.'
      USING errcode = '42501';
  END IF;
  SELECT * INTO v_entry FROM public.business_directory_entries
  WHERE id = p_entry_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el comercio del Directorio.'; END IF;

  SELECT id INTO v_payment_id
  FROM public.business_directory_payment_requests
  WHERE directory_entry_id = p_entry_id AND status = 'pending'
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;

  v_started_at := coalesce(v_entry.membership_started_at, now());
  v_expires_at := greatest(coalesce(v_entry.membership_expires_at, now()), now()) + interval '1 month';

  IF v_payment_id IS NULL THEN
    INSERT INTO public.business_directory_payment_requests (
      directory_entry_id, plan, duration_months, amount_usd, amount_nio,
      exchange_rate_nio_per_usd, payment_method, reference_number,
      receipt_image_url, status, admin_note, reviewed_by, reviewed_at
    ) VALUES (
      p_entry_id, 'monthly', 1, 2.70, 100, 37, 'admin_confirmed', '', '',
      'approved', 'Pago mensual de C$100 confirmado por administración. Tasa aplicada: C$37 por US$1.',
      auth.uid(), now()
    ) RETURNING id INTO v_payment_id;
  ELSE
    UPDATE public.business_directory_payment_requests
    SET status = 'approved',
        admin_note = 'Comprobante aprobado por administración. C$100 · US$2.70 · tasa C$37 por US$1.',
        reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = v_payment_id;
  END IF;

  UPDATE public.business_directory_entries
  SET membership_plan = 'monthly', membership_status = 'active',
      membership_started_at = v_started_at, membership_expires_at = v_expires_at,
      last_payment_amount_usd = 2.70, last_payment_amount_nio = 100,
      is_published = true, updated_at = now()
  WHERE id = p_entry_id;

  RETURN jsonb_build_object(
    'entry_id', p_entry_id, 'payment_request_id', v_payment_id,
    'amount_usd', 2.70, 'amount_nio', 100, 'exchange_rate_nio_per_usd', 37,
    'membership_started_at', v_started_at, 'membership_expires_at', v_expires_at,
    'membership_status', 'active'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_business_directory_payment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_record_business_directory_payment(uuid) TO authenticated;
