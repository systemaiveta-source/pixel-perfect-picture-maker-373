CREATE OR REPLACE FUNCTION public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text, p_store_name text, p_slug text, p_store_category text,
  p_logo_url text, p_store_address text, p_city text, p_region text,
  p_country_code text, p_store_whatsapp text, p_latitude double precision,
  p_longitude double precision, p_subscription_plan_id text,
  p_payment_method_id text, p_receipt_image_path text, p_reference_number text,
  p_banner_url text
)
RETURNS TABLE(store_id text, store_slug text, payment_request_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_created record;
BEGIN
  SELECT * INTO v_created
  FROM public.sales_agent_create_store_for_owner_from_directory(
    p_owner_email, p_store_name, p_slug, p_store_category, p_logo_url,
    p_store_address, p_city, p_region, p_country_code, p_store_whatsapp,
    p_latitude, p_longitude, p_subscription_plan_id, p_payment_method_id,
    p_receipt_image_path, p_reference_number
  );

  UPDATE public.store_settings AS settings
     SET hero_image_url = coalesce(nullif(btrim(p_banner_url), ''), settings.hero_image_url),
         updated_at = now()
   WHERE settings.store_id = v_created.store_id;

  RETURN QUERY
  SELECT v_created.store_id, v_created.store_slug, v_created.payment_request_id;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text,text
) TO authenticated;
