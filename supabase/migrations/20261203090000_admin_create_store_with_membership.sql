-- Crea una tienda y activa su membresía en una sola transacción.
-- Si falla la asignación del plan, también se revierte la creación de la tienda.
CREATE OR REPLACE FUNCTION public.admin_create_store_with_membership(
  p_owner_uid uuid,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_plan text,
  p_duration_months integer
)
RETURNS TABLE (store_id text, store_slug text, expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_created record;
  v_expires_at timestamptz;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(), false) THEN
    RAISE EXCEPTION 'No tienes permisos para crear tiendas y asignar membresías.' USING ERRCODE = '42501';
  END IF;
  IF p_plan IS NULL OR p_plan NOT IN ('free', 'pro', 'business', 'enterprise') THEN
    RAISE EXCEPTION 'El plan de membresía seleccionado no es válido.' USING ERRCODE = '22023';
  END IF;
  IF p_duration_months IS NULL OR p_duration_months NOT IN (1, 3, 6, 12) THEN
    RAISE EXCEPTION 'La duración debe ser de 1, 3, 6 o 12 meses.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_created
  FROM public.admin_create_store_for_user(p_owner_uid, p_store_name, p_slug, p_store_category);

  v_expires_at := now() + make_interval(months => p_duration_months);

  UPDATE public.stores
  SET plan = p_plan,
      subscription_expires_at = v_expires_at,
      is_trial = false,
      status = 'active',
      published = false,
      suspension_message = '',
      membership_status = 'active',
      membership_reason = NULL,
      membership_assigned_at = now(),
      membership_source = 'admin',
      updated_at = now()
  WHERE id = v_created.store_id;

  UPDATE public.profiles
  SET plan = p_plan,
      subscription_expires_at = v_expires_at,
      updated_at = now()
  WHERE uid = p_owner_uid;

  RETURN QUERY SELECT v_created.store_id, v_created.store_slug, v_expires_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_create_store_with_membership(uuid, text, text, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_create_store_with_membership(uuid, text, text, text, text, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_create_store_with_membership(uuid, text, text, text, text, integer) TO authenticated;
