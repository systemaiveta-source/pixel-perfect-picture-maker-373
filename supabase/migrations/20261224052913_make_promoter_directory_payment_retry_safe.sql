CREATE OR REPLACE FUNCTION public.sales_agent_submit_existing_directory_membership_payment(
  p_entry_id uuid, p_payment_method_id text, p_receipt_path text, p_reference_number text
)
RETURNS TABLE(payment_request_id uuid, membership_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_entry public.business_directory_entries%rowtype;
  v_method jsonb;
  v_cash boolean := coalesce(p_payment_method_id, '') = 'promoter-cash';
  v_payment_id uuid;
  v_status text := CASE WHEN coalesce(p_payment_method_id, '') = 'promoter-cash' THEN 'approved' ELSE 'pending' END;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_directory_promoter() THEN RAISE EXCEPTION 'No tienes permiso para registrar pagos del Directorio.' USING errcode = '42501'; END IF;
  SELECT * INTO v_entry FROM public.business_directory_entries e WHERE e.id = p_entry_id
    AND (e.created_by = auth.uid() OR e.created_by IS NULL) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el comercio del Directorio para este promotor.'; END IF;
  IF v_entry.store_id IS NOT NULL THEN RAISE EXCEPTION 'Este comercio ya tiene una tienda vinculada.'; END IF;
  IF v_entry.membership_status = 'active' AND (v_entry.membership_expires_at IS NULL OR v_entry.membership_expires_at > now()) THEN
    RAISE EXCEPTION 'La membresía del Directorio ya está activa. No se requiere otro pago.';
  END IF;
  IF v_cash THEN
    IF coalesce(p_receipt_path, '') <> '' THEN RAISE EXCEPTION 'El pago en efectivo no requiere comprobante.'; END IF;
  ELSE
    SELECT methods.item INTO v_method FROM public.platform_settings ps,
      LATERAL jsonb_array_elements(coalesce(ps.payment_methods, '[]'::jsonb)) AS methods(item)
    WHERE ps.id = 'plans' AND methods.item->>'id' = p_payment_method_id
      AND coalesce((methods.item->>'enabled')::boolean, false)
      AND coalesce((methods.item->>'subscriptions')::boolean, false) LIMIT 1;
    IF v_method IS NULL THEN RAISE EXCEPTION 'Selecciona un método de pago habilitado.'; END IF;
    IF btrim(coalesce(p_receipt_path, '')) = '' OR split_part(p_receipt_path, '/', 1) <> auth.uid()::text
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'promoter-store-payment-proofs' AND o.name = p_receipt_path) THEN
      RAISE EXCEPTION 'Adjunta un comprobante válido del pago del Directorio.';
    END IF;
  END IF;
  SELECT id INTO v_payment_id FROM public.business_directory_payment_requests
    WHERE directory_entry_id = v_entry.id AND status = 'pending'
    ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF v_payment_id IS NULL THEN
    INSERT INTO public.business_directory_payment_requests(
      directory_entry_id, plan, duration_months, amount_usd, amount_nio, exchange_rate_nio_per_usd,
      payment_method, reference_number, receipt_image_url, status, admin_note, reviewed_by, reviewed_at
    ) VALUES (
      v_entry.id, 'monthly', 1, 2.70, 100, 37, CASE WHEN v_cash THEN 'promoter-cash' ELSE p_payment_method_id END,
      coalesce(p_reference_number, ''), CASE WHEN v_cash THEN '' ELSE p_receipt_path END, v_status,
      CASE WHEN v_cash THEN 'Efectivo recibido por el promotor. Membresía activada. C$100 · US$2.70 · tasa C$37/US$.'
        ELSE 'Comprobante enviado por el promotor; pendiente de revisión administrativa. C$100 · US$2.70 · tasa C$37/US$.' END,
      NULL, NULL
    ) RETURNING id INTO v_payment_id;
  ELSE
    UPDATE public.business_directory_payment_requests SET
      payment_method = CASE WHEN v_cash THEN 'promoter-cash' ELSE p_payment_method_id END,
      reference_number = coalesce(p_reference_number, ''),
      receipt_image_url = CASE WHEN v_cash THEN '' ELSE p_receipt_path END, status = v_status,
      admin_note = CASE WHEN v_cash THEN 'Efectivo recibido por el promotor. Membresía activada. C$100 · US$2.70 · tasa C$37/US$.'
        ELSE 'Comprobante enviado por el promotor; pendiente de revisión administrativa. C$100 · US$2.70 · tasa C$37/US$.' END,
      reviewed_by = NULL, reviewed_at = NULL WHERE id = v_payment_id;
  END IF;
  UPDATE public.business_directory_entries SET
    membership_status = CASE WHEN v_cash THEN 'active' ELSE 'pending' END,
    membership_started_at = CASE WHEN v_cash THEN now() ELSE membership_started_at END,
    membership_expires_at = CASE WHEN v_cash THEN now() + interval '1 month' ELSE membership_expires_at END,
    last_payment_amount_usd = CASE WHEN v_cash THEN 2.70 ELSE last_payment_amount_usd END,
    last_payment_amount_nio = CASE WHEN v_cash THEN 100 ELSE last_payment_amount_nio END,
    is_published = CASE WHEN v_cash THEN true ELSE false END, updated_at = now()
  WHERE id = v_entry.id;
  RETURN QUERY SELECT v_payment_id, CASE WHEN v_cash THEN 'active' ELSE 'pending' END;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.sales_agent_submit_existing_directory_membership_payment(uuid,text,text,text) TO authenticated;
