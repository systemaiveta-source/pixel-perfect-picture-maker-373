-- Transactional sales/purchase documents and payment posting for each store.
insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
select s.store_id,s.owner_uid,'1210','Impuestos acreditables','asset','debit',true
from public.accounting_settings s
on conflict (store_id,account_code) do nothing;

create or replace function public.create_accounting_document(
  p_store_id text, p_contact_id uuid, p_document_type text, p_document_number text,
  p_issue_date date, p_due_date date, p_currency text, p_description text,
  p_quantity numeric, p_unit_price numeric, p_tax_rate numeric, p_notes text
) returns uuid
language plpgsql security invoker set search_path=public
as $$
declare
  v_uid uuid := auth.uid();
  v_subtotal numeric(16,2);
  v_tax numeric(16,2);
  v_total numeric(16,2);
  v_doc_id uuid;
  v_journal_id uuid;
  v_main_account uuid;
  v_tax_account uuid;
  v_counter_account uuid;
  v_currency text := upper(coalesce(nullif(p_currency,''),'USD'));
begin
  if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para emitir documentos en esta tienda.'; end if;
  if p_document_type not in ('sales_invoice','purchase_bill') then raise exception 'Tipo de documento no válido.'; end if;
  if length(trim(coalesce(p_document_number,'')))=0 or length(trim(coalesce(p_description,'')))=0 then raise exception 'Número y descripción son obligatorios.'; end if;
  if p_quantity is null or p_quantity<=0 or p_unit_price is null or p_unit_price<0 then raise exception 'Cantidad o precio no válidos.'; end if;
  if coalesce(p_tax_rate,0)<0 or coalesce(p_tax_rate,0)>100 then raise exception 'La tasa fiscal debe estar entre 0 y 100.'; end if;
  if p_contact_id is not null and not exists(select 1 from public.accounting_contacts c where c.id=p_contact_id and c.store_id=p_store_id and c.owner_uid=v_uid) then raise exception 'El contacto no pertenece a esta tienda.'; end if;

  v_subtotal := round(p_quantity*p_unit_price,2);
  v_tax := round(v_subtotal*coalesce(p_tax_rate,0)/100,2);
  v_total := v_subtotal+v_tax;
  if v_total<=0 then raise exception 'El total debe ser mayor que cero.'; end if;

  select id into v_main_account from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '4000' else '6090' end;
  select id into v_tax_account from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '2100' else '1210' end;
  select id into v_counter_account from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '1100' else '2000' end;
  if v_main_account is null or v_counter_account is null or (v_tax>0 and v_tax_account is null) then raise exception 'Faltan cuentas contables predeterminadas.'; end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_uid,coalesce(p_issue_date,current_date),trim(p_description),trim(p_document_number),'invoice',p_document_type||':'||trim(p_document_number),'posted',v_currency,v_total,v_total,v_uid,now())
  returning id into v_journal_id;

  insert into public.accounting_documents(store_id,owner_uid,contact_id,document_type,document_number,issue_date,due_date,currency,subtotal,tax_total,total,status,notes,journal_id)
  values(p_store_id,v_uid,p_contact_id,p_document_type,trim(p_document_number),coalesce(p_issue_date,current_date),p_due_date,v_currency,v_subtotal,v_tax,v_total,'issued',coalesce(p_notes,''),v_journal_id)
  returning id into v_doc_id;

  insert into public.accounting_document_lines(document_id,store_id,owner_uid,description,quantity,unit_price,tax_rate,line_total)
  values(v_doc_id,p_store_id,v_uid,trim(p_description),p_quantity,p_unit_price,coalesce(p_tax_rate,0),v_total);

  if p_document_type='sales_invoice' then
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_journal_id,p_store_id,v_uid,v_counter_account,'Cuenta por cobrar',v_total,0),
          (v_journal_id,p_store_id,v_uid,v_main_account,trim(p_description),0,v_subtotal);
    if v_tax>0 then insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit) values(v_journal_id,p_store_id,v_uid,v_tax_account,'Impuesto de venta',0,v_tax); end if;
  else
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_journal_id,p_store_id,v_uid,v_main_account,trim(p_description),v_subtotal,0),
          (v_journal_id,p_store_id,v_uid,v_counter_account,'Cuenta por pagar',0,v_total);
    if v_tax>0 then insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit) values(v_journal_id,p_store_id,v_uid,v_tax_account,'Impuesto acreditable',v_tax,0); end if;
  end if;
  return v_doc_id;
end;
$$;

create or replace function public.register_accounting_document_payment(
  p_store_id text, p_document_id uuid, p_payment_date date, p_payment_method text,
  p_cash_account_id uuid, p_amount numeric, p_currency text, p_reference text, p_notes text
) returns uuid
language plpgsql security invoker set search_path=public
as $$
declare
  v_uid uuid := auth.uid();
  v_doc public.accounting_documents%rowtype;
  v_payment_id uuid;
  v_journal_id uuid;
  v_cash_account uuid;
  v_counter_account uuid;
  v_debit_account uuid;
  v_credit_account uuid;
  v_remaining numeric(16,2);
begin
  if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para registrar pagos en esta tienda.'; end if;
  select * into v_doc from public.accounting_documents where id=p_document_id and store_id=p_store_id and owner_uid=v_uid for update;
  if not found or v_doc.status='void' then raise exception 'Documento no encontrado o anulado.'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'El importe debe ser mayor que cero.'; end if;
  v_remaining := v_doc.total-v_doc.amount_paid;
  if p_amount>v_remaining then raise exception 'El pago supera el saldo pendiente.'; end if;
  select id into v_cash_account from public.accounting_accounts where id=p_cash_account_id and store_id=p_store_id and owner_uid=v_uid and account_type='asset' and account_code in ('1000','1010');
  if v_cash_account is null then raise exception 'Selecciona una cuenta de caja o banco válida.'; end if;
  if v_doc.document_type='sales_invoice' then
    select id into v_counter_account from public.accounting_accounts where store_id=p_store_id and account_code='1100';
    v_debit_account:=v_cash_account; v_credit_account:=v_counter_account;
  else
    select id into v_counter_account from public.accounting_accounts where store_id=p_store_id and account_code='2000';
    v_debit_account:=v_counter_account; v_credit_account:=v_cash_account;
  end if;
  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_uid,coalesce(p_payment_date,current_date),case when v_doc.document_type='sales_invoice' then 'Cobro de factura ' else 'Pago de factura ' end||v_doc.document_number,coalesce(p_reference,''),'payment',v_doc.id::text||':'||gen_random_uuid()::text,'posted',coalesce(nullif(p_currency,''),v_doc.currency),p_amount,p_amount,v_uid,now())
  returning id into v_journal_id;
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values(v_journal_id,p_store_id,v_uid,v_debit_account,'Movimiento de caja/banco',p_amount,0),
        (v_journal_id,p_store_id,v_uid,v_credit_account,'Aplicación al saldo del documento',0,p_amount);
  insert into public.accounting_payments(store_id,owner_uid,document_id,payment_date,payment_type,payment_method,cash_account_id,amount,currency,reference,notes,journal_id)
  values(p_store_id,v_uid,v_doc.id,coalesce(p_payment_date,current_date),case when v_doc.document_type='sales_invoice' then 'collection' else 'disbursement' end,coalesce(p_payment_method,'cash'),v_cash_account,p_amount,coalesce(nullif(p_currency,''),v_doc.currency),coalesce(p_reference,''),coalesce(p_notes,''),v_journal_id)
  returning id into v_payment_id;
  update public.accounting_documents set amount_paid=amount_paid+p_amount,
    status=case when amount_paid+p_amount>=total then 'paid' else 'partially_paid' end
  where id=v_doc.id and store_id=p_store_id;
  return v_payment_id;
end;
$$;

grant execute on function public.create_accounting_document(text,uuid,text,text,date,date,text,text,numeric,numeric,numeric,text) to authenticated;
grant execute on function public.register_accounting_document_payment(text,uuid,date,text,uuid,numeric,text,text,text) to authenticated;
