-- Grant the authenticated platform super administrator full control of store accounting.
-- Records remain owned by the store owner; only the verified platform admin receives
-- cross-store access. Normal owners and delegated store roles keep their existing policies.

DO $migration$
DECLARE
  v_table text;
  v_function record;
  v_definition text;
  v_original text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'accounting_accounts',
    'accounting_bank_reconciliations',
    'accounting_bank_statement_lines',
    'accounting_contacts',
    'accounting_document_lines',
    'accounting_documents',
    'accounting_expenses',
    'accounting_inventory_movements',
    'accounting_journal_lines',
    'accounting_journals',
    'accounting_payments',
    'accounting_period_closures',
    'accounting_settings'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS super_admin_full_access ON public.%I', v_table);
    EXECUTE format(
      'CREATE POLICY super_admin_full_access ON public.%I FOR ALL TO authenticated USING (private.is_platform_admin()) WITH CHECK (private.is_platform_admin() AND owner_uid = (SELECT s.owner_uid FROM public.stores s WHERE s.id = %I.store_id))',
      v_table, v_table
    );
  END LOOP;

  -- Super Admin must also be able to create/edit catalog products and categories
  -- while operating the accounting inventory in a store support session.
  FOREACH v_table IN ARRAY ARRAY['products', 'categories'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS super_admin_catalog_full_access ON public.%I', v_table);
    EXECUTE format(
      'CREATE POLICY super_admin_catalog_full_access ON public.%I FOR ALL TO authenticated USING (private.is_platform_admin()) WITH CHECK (private.is_platform_admin() AND owner_uid = (SELECT s.owner_uid FROM public.stores s WHERE s.id = %I.store_id))',
      v_table, v_table
    );
  END LOOP;

  -- Accounting RPCs must authorize the Super Admin without changing the owner
  -- identity stored on accounting records. Keep owner_uid tied to the store owner.
  FOR v_function IN
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'close_accounting_period',
        'complete_accounting_bank_reconciliation',
        'create_accounting_document',
        'create_accounting_expense',
        'create_accounting_journal',
        'create_accounting_product_document',
        'match_accounting_bank_statement_line',
        'record_accounting_inventory_movement',
        'register_accounting_document_payment',
        'reverse_accounting_journal'
      ])
  LOOP
    v_definition := pg_get_functiondef(v_function.oid);
    v_original := v_definition;

    v_definition := regexp_replace(
      v_definition,
      'v_uid uuid\s*:=\s*auth\.uid\(\);',
      'v_uid uuid := coalesce((select s.owner_uid from public.stores s where s.id=p_store_id), auth.uid());',
      'g'
    );

    v_definition := replace(
      v_definition,
      'if v_uid is null or not private.owns_store(p_store_id) then',
      'if auth.uid() is null or v_uid is null or (not private.owns_store(p_store_id) and not private.is_platform_admin()) then'
    );

    v_definition := replace(
      v_definition,
      'if not private.owns_store(p_store_id) then',
      'if auth.uid() is null or (not private.owns_store(p_store_id) and not private.is_platform_admin()) then'
    );

    v_definition := replace(
      v_definition,
      'owner_uid=auth.uid()',
      'owner_uid=(select s.owner_uid from public.stores s where s.id=p_store_id)'
    );
    v_definition := replace(
      v_definition,
      'owner_uid = auth.uid()',
      'owner_uid = (select s.owner_uid from public.stores s where s.id=p_store_id)'
    );

    IF v_definition = v_original THEN
      RAISE EXCEPTION 'No se pudo adaptar la función contable % para Super Admin.', v_function.oid::regprocedure;
    END IF;

    EXECUTE v_definition;
  END LOOP;
END;
$migration$;
