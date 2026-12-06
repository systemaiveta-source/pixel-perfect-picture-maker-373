
create or replace function public.enforce_store_membership_write_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id text;
  v_expires_at timestamptz;
  v_admin boolean := coalesce(private.is_platform_admin(), false);
begin
  if v_admin or coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_table_name = 'stores' then
    v_store_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    v_store_id := coalesce(
      case when tg_op <> 'INSERT' then to_jsonb(old)->>'store_id' end,
      case when tg_op <> 'DELETE' then to_jsonb(new)->>'store_id' end
    );
  end if;

  if v_store_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select s.subscription_expires_at into v_expires_at
    from public.stores s where s.id = v_store_id;

  if v_expires_at is not null and v_expires_at <= pg_catalog.now() then
    raise exception 'La membresía de esta tienda venció. Puedes consultar tus datos y enviar el comprobante de renovación, pero las operaciones están pausadas hasta la aprobación del Administrador General.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists enforce_membership_write_stores on public.stores;
create trigger enforce_membership_write_stores
before insert or update or delete on public.stores
for each row execute function public.enforce_store_membership_write_access();

do $$
declare
  t text;
  target_tables text[] := array[
    'products','categories','store_settings','orders','order_items',
    'pos_sales','pos_sale_items','pos_device_integrations',
    'accounting_accounts','accounting_bank_reconciliations','accounting_bank_statement_lines',
    'accounting_contacts','accounting_document_lines','accounting_documents',
    'accounting_expenses','accounting_inventory_movements','accounting_journal_lines',
    'accounting_journals','accounting_payments','accounting_period_closures','accounting_settings',
    'advertising_campaigns','consultations','inventory_reservations',
    'store_access_roles','store_user_role_assignments','store_verification_documents',
    'store_reviews','store_review_responses','product_reviews','product_review_responses',
    'business_branch_inventory_transfers','business_branch_payment_requests'
  ];
begin
  foreach t in array target_tables loop
    if exists (
      select 1 from information_schema.columns
       where table_schema='public' and table_name=t and column_name='store_id'
    ) then
      execute format('drop trigger if exists enforce_membership_write_%I on public.%I', t, t);
      execute format(
        'create trigger enforce_membership_write_%I before insert or update or delete on public.%I for each row execute function public.enforce_store_membership_write_access()',
        t, t
      );
    end if;
  end loop;
end;
$$;

create index if not exists stores_subscription_expires_at_idx
  on public.stores (subscription_expires_at)
  where subscription_expires_at is not null;
