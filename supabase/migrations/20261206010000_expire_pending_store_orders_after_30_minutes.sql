-- Automatically expire unconfirmed public-store orders after 30 minutes.
-- Existing orders are intentionally left without an expiry timestamp.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz;

CREATE OR REPLACE FUNCTION public.set_order_reservation_expiry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status = 'pending' AND NEW.reservation_expires_at IS NULL THEN
    NEW.reservation_expires_at := now() + interval '30 minutes';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_set_order_reservation_expiry ON public.orders;
CREATE TRIGGER trg_set_order_reservation_expiry
BEFORE INSERT ON public.orders
FOR EACH ROW
EXECUTE FUNCTION public.set_order_reservation_expiry();

CREATE OR REPLACE FUNCTION public.expire_pending_store_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_expired integer := 0;
BEGIN
  UPDATE public.orders
     SET status = 'cancelled',
         updated_at = now()
   WHERE status = 'pending'
     AND reservation_expires_at IS NOT NULL
     AND reservation_expires_at <= now()
     AND coalesce(payment_status, '') NOT IN ('submitted', 'verified')
     AND coalesce(payment_proof_path, '') = '';

  GET DIAGNOSTICS v_expired = ROW_COUNT;
  RETURN v_expired;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_pending_store_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.expire_pending_store_orders() TO service_role;

DO $block$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'expire_pending_store_orders_every_minute') THEN
    PERFORM cron.unschedule(jobid)
      FROM cron.job
     WHERE jobname = 'expire_pending_store_orders_every_minute';
  END IF;
  PERFORM cron.schedule(
    'expire_pending_store_orders_every_minute',
    '* * * * *',
    'select public.expire_pending_store_orders();'
  );
END;
$block$;
