-- Keep POS checkout operational after a store closes an accounting period.
-- The sale and invoice retain their real transaction date; only the posted ledger
-- journal moves to the first calendar day outside every closed period.
CREATE OR REPLACE FUNCTION public.assert_accounting_period_open()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_candidate_date date := NEW.journal_date;
  v_closed_through date;
BEGIN
  IF NEW.status = 'posted' THEN
    LOOP
      SELECT max(c.period_end)
        INTO v_closed_through
        FROM public.accounting_period_closures c
       WHERE c.store_id = NEW.store_id
         AND v_candidate_date BETWEEN c.period_start AND c.period_end;

      EXIT WHEN v_closed_through IS NULL;

      IF NEW.source_type = 'sale'
         AND NEW.description = 'Venta presencial WhatsShop POS' THEN
        v_candidate_date := v_closed_through + 1;
      ELSE
        RAISE EXCEPTION 'El período contable está cerrado. Registra un asiento de ajuste en un período abierto.';
      END IF;
    END LOOP;

    NEW.journal_date := v_candidate_date;
  END IF;

  RETURN NEW;
END;
$function$;
