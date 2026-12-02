-- Permite que el administrador general cree una tienda vinculada a una cuenta existente.
-- La operación es atómica: tienda y configuración inicial se crean juntas.
ALTER TABLE public.stores DROP CONSTRAINT IF EXISTS stores_store_category_check;
ALTER TABLE public.stores ADD CONSTRAINT stores_store_category_check
CHECK (store_category = ANY (ARRAY[
  'restaurante','supermercado','tienda','farmacia','ropa','tecnologia','belleza',
  'hogar','libreria','ferreteria','mascotas','automotriz','vehiculos','renta-autos',
  'servicios','panaderia','carniceria','frutas-verduras','bebidas','joyeria',
  'deportes','jugueteria','floreria','hoteles','viajes','transporte','educacion',
  'inmobiliaria','agropecuario','industrial','imprenta','fotografia','talleres',
  'construccion','clinicas','opticas','lavanderia','eventos','artesanias',
  'segunda-mano','mayorista','otros'
]));

CREATE OR REPLACE FUNCTION public.admin_create_store_for_user(
  p_owner_uid uuid,
  p_store_name text,
  p_slug text,
  p_store_category text
)
RETURNS TABLE (store_id text, store_slug text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_store_id text;
  v_name text := btrim(p_store_name);
  v_slug text := lower(btrim(p_slug));
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_platform_admin() THEN
    RAISE EXCEPTION 'No tienes permisos para crear tiendas para otros usuarios.';
  END IF;

  IF p_owner_uid IS NULL THEN
    RAISE EXCEPTION 'Selecciona un usuario propietario.';
  END IF;
  IF v_name IS NULL OR char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'El nombre de la tienda debe tener entre 2 y 80 caracteres.';
  END IF;
  IF v_slug IS NULL OR v_slug !~ '^[a-z0-9-]{3,60}$' THEN
    RAISE EXCEPTION 'El enlace de la tienda no es válido.';
  END IF;
  IF p_store_category IS NULL OR p_store_category NOT IN (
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

  SELECT * INTO v_profile FROM public.profiles WHERE uid = p_owner_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el perfil del usuario seleccionado.';
  END IF;
  IF v_profile.status <> 'active' THEN
    RAISE EXCEPTION 'No se puede crear una tienda para una cuenta suspendida.';
  END IF;
  IF btrim(coalesce(v_profile.whatsapp_number, '')) = '' THEN
    RAISE EXCEPTION 'El usuario debe registrar un número de WhatsApp antes de crear su tienda.';
  END IF;

  INSERT INTO public.stores (
    id, owner_uid, store_name, slug, country_code, whatsapp_number,
    tagline, logo_url, published, status, plan, store_category,
    products_count, orders_count
  ) VALUES (
    v_slug, p_owner_uid, v_name, v_slug, coalesce(v_profile.country_code, '+505'),
    v_profile.whatsapp_number, '', '', false, 'active', 'free', p_store_category, 0, 0
  )
  RETURNING id INTO v_store_id;

  INSERT INTO public.store_settings (store_id, owner_uid, is_public)
  VALUES (v_store_id, p_owner_uid, false);

  RETURN QUERY SELECT v_store_id, v_slug;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_store_for_user(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_create_store_for_user(uuid, text, text, text) TO authenticated;
