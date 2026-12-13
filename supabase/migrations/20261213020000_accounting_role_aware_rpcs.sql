-- Role-aware accounting RPCs. Records retain the store owner's owner_uid;
-- the authenticated staff member remains recorded as created_by / closed_by.

CREATE OR REPLACE FUNCTION public.close_accounting_period(p_store_id text, p_period_start date, p_period_end date)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid:=auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
 v_re_id uuid;
 v_total_debit numeric(16,2):=0;
 v_total_credit numeric(16,2):=0;
 v_journal uuid;
 v_retained uuid;
 v_balance numeric(16,2);
begin
 if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'create')) then raise exception 'No tienes permiso para cerrar este período.'; end if;
 if p_period_start is null or p_period_end is null or p_period_end<p_period_start then raise exception 'Rango de fechas no válido.'; end if;
 if exists(select 1 from public.accounting_period_closures where store_id=p_store_id and not (p_period_end<period_start or p_period_start>period_end)) then
   raise exception 'El período se solapa con otro cierre existente.';
 end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and journal_date between p_period_start and p_period_end and status='draft') then
   raise exception 'Hay asientos pendientes de contabilizar.';
 end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and journal_date between p_period_start and p_period_end and status='posted' and total_debit<>total_credit) then
   raise exception 'Hay asientos descuadrados; corrígelos antes del cierre.';
 end if;
 if exists(select 1 from public.accounting_bank_reconciliations where store_id=p_store_id and status='open' and not (period_end<p_period_start or period_start>p_period_end)) then
   raise exception 'Completa o cancela las conciliaciones bancarias abiertas antes de cerrar el período.';
 end if;

 select coalesce(sum(greatest(net_credit,0)),0),coalesce(sum(greatest(-net_credit,0)),0)
 into v_total_debit,v_total_credit
 from (
   select a.id,sum(l.credit-l.debit) as net_credit
   from public.accounting_journal_lines l
   join public.accounting_journals j on j.id=l.journal_id
   join public.accounting_accounts a on a.id=l.account_id
   where j.store_id=p_store_id and j.status='posted'
     and j.journal_date between p_period_start and p_period_end
     and a.account_type in ('income','expense','cost_of_sales')
   group by a.id
 ) balances;

 if v_total_debit+v_total_credit>0 then
   select id into v_retained from public.accounting_accounts where store_id=p_store_id and account_code='3100';
   if v_retained is null then raise exception 'Falta la cuenta de resultados acumulados.'; end if;
   v_balance:=greatest(v_total_debit,v_total_credit);
   insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
   values(p_store_id,v_owner_uid,p_period_end,'Cierre de resultados del período',p_period_start||' a '||p_period_end,'adjustment','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_balance,v_balance,v_uid,now())
   returning id into v_journal;

   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   select v_journal,p_store_id,v_owner_uid,a.id,'Cierre de cuenta de resultados',greatest(sum(l.credit-l.debit),0),greatest(sum(l.debit-l.credit),0)
   from public.accounting_journal_lines l
   join public.accounting_journals j on j.id=l.journal_id
   join public.accounting_accounts a on a.id=l.account_id
   where j.store_id=p_store_id and j.status='posted' and j.journal_date between p_period_start and p_period_end
     and a.account_type in ('income','expense','cost_of_sales')
   group by a.id having sum(l.debit-l.credit)<>0;

   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_owner_uid,v_retained,'Resultado neto del período',greatest(v_total_credit-v_total_debit,0),greatest(v_total_debit-v_total_credit,0));
 end if;

 insert into public.accounting_period_closures(store_id,owner_uid,period_start,period_end,closed_by,closing_journal_id)
 values(p_store_id,v_owner_uid,p_period_start,p_period_end,v_uid,v_journal) returning id into v_re_id;
 return v_re_id;
end $function$;

CREATE OR REPLACE FUNCTION public.complete_accounting_bank_reconciliation(p_store_id text, p_reconciliation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid := auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
 v_rec public.accounting_bank_reconciliations%rowtype;
 v_unmatched_statement integer;
 v_unmatched_book integer;
 v_calculated numeric(16,2);
begin
 if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'edit')) then raise exception 'No tienes permiso para cerrar esta conciliación.'; end if;
 select * into v_rec from public.accounting_bank_reconciliations where id=p_reconciliation_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
 if not found or v_rec.status<>'open' then raise exception 'Conciliación no disponible.'; end if;

 select count(*) into v_unmatched_statement
 from public.accounting_bank_statement_lines
 where reconciliation_id=v_rec.id and store_id=p_store_id and matched_journal_line_id is null;
 if v_unmatched_statement>0 then raise exception 'Hay movimientos del estado bancario pendientes de conciliar.'; end if;

 select count(*) into v_unmatched_book
 from public.accounting_journal_lines l
 join public.accounting_journals j on j.id=l.journal_id
 where j.store_id=p_store_id and j.status='posted' and j.journal_date between v_rec.period_start and v_rec.period_end
   and l.account_id=v_rec.account_id
   and not exists(select 1 from public.accounting_bank_statement_lines b where b.reconciliation_id=v_rec.id and b.matched_journal_line_id=l.id);
 if v_unmatched_book>0 then raise exception 'Hay movimientos contables bancarios que todavía no están conciliados.'; end if;

 select v_rec.opening_balance+coalesce(sum(debit-credit),0) into v_calculated
 from public.accounting_bank_statement_lines where reconciliation_id=v_rec.id and store_id=p_store_id;
 if round(v_calculated,2)<>round(v_rec.closing_balance,2) then
   raise exception 'El saldo final del estado de cuenta no coincide con el saldo calculado (%).',v_calculated;
 end if;
 update public.accounting_bank_reconciliations set status='completed',completed_at=now() where id=v_rec.id;
end $function$;

CREATE OR REPLACE FUNCTION public.create_accounting_expense(p_store_id text, p_expense_date date, p_vendor_name text, p_category_account_id uuid, p_payment_account_id uuid, p_description text, p_reference text, p_amount numeric, p_currency text, p_payment_method text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
  v_journal_id uuid;
  v_expense_id uuid;
  v_currency text := upper(coalesce(nullif(p_currency,''),'USD'));
begin
  if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'create')) then
    raise exception 'No tienes permiso para registrar movimientos en esta tienda.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'El importe debe ser mayor que cero.'; end if;
  if length(trim(coalesce(p_description,''))) = 0 then raise exception 'La descripción es obligatoria.'; end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_owner_uid,coalesce(p_expense_date,current_date),trim(p_description),coalesce(p_reference,''),'expense','posted',v_currency,p_amount,p_amount,v_uid,now())
  returning id into v_journal_id;

  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values
    (v_journal_id,p_store_id,v_owner_uid,p_category_account_id,trim(p_description),p_amount,0),
    (v_journal_id,p_store_id,v_owner_uid,p_payment_account_id,trim(p_description),0,p_amount);

  insert into public.accounting_expenses(store_id,owner_uid,expense_date,vendor_name,category_account_id,payment_account_id,description,reference,amount,currency,payment_method,journal_id)
  values(p_store_id,v_owner_uid,coalesce(p_expense_date,current_date),coalesce(p_vendor_name,''),p_category_account_id,p_payment_account_id,trim(p_description),coalesce(p_reference,''),p_amount,v_currency,coalesce(p_payment_method,'cash'),v_journal_id)
  returning id into v_expense_id;

  return v_expense_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_accounting_journal(p_store_id text, p_journal_date date, p_description text, p_reference text, p_lines jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid:=auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
 v_journal uuid;
 v_debit numeric(16,2);
 v_credit numeric(16,2);
 v_count integer;
begin
 if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'create')) then raise exception 'No tienes permiso para crear asientos en esta tienda.'; end if;
 if length(trim(coalesce(p_description,'')))=0 then raise exception 'La descripción del asiento es obligatoria.'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<2 then raise exception 'El asiento debe contener al menos dos líneas.'; end if;
 select count(*),coalesce(sum(x.debit),0),coalesce(sum(x.credit),0)
 into v_count,v_debit,v_credit
 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
 if v_count<2 or v_debit<=0 or v_debit<>v_credit then raise exception 'El asiento debe cuadrar: los débitos deben ser iguales a los créditos.'; end if;
 if exists(
   select 1 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric)
   left join public.accounting_accounts a on a.id=x.account_id and a.store_id=p_store_id and a.owner_uid=v_owner_uid and a.is_active=true
   where a.id is null or coalesce(x.debit,0)<0 or coalesce(x.credit,0)<0
      or not ((coalesce(x.debit,0)>0 and coalesce(x.credit,0)=0) or (coalesce(x.credit,0)>0 and coalesce(x.debit,0)=0))
 ) then raise exception 'Una o más líneas tienen cuentas o importes no válidos.'; end if;

 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_owner_uid,coalesce(p_journal_date,current_date),trim(p_description),coalesce(p_reference,''),'manual','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_debit,v_credit,v_uid,now())
 returning id into v_journal;

 insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
 select v_journal,p_store_id,v_owner_uid,x.account_id,coalesce(x.description,''),coalesce(x.debit,0),coalesce(x.credit,0)
 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
 return v_journal;
end $function$;

CREATE OR REPLACE FUNCTION public.create_accounting_product_document(p_store_id text, p_contact_id uuid, p_document_type text, p_document_number text, p_issue_date date, p_due_date date, p_currency text, p_product_id text, p_quantity numeric, p_unit_price numeric, p_tax_rate numeric, p_notes text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid:=auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id); v_product public.products%rowtype; v_doc uuid; v_journal uuid; v_movement uuid;
 v_inventory uuid; v_main uuid; v_tax_account uuid; v_counter uuid; v_cogs uuid;
 v_subtotal numeric(16,2); v_tax numeric(16,2); v_total numeric(16,2); v_cost numeric(16,2);
 v_currency text:=upper(coalesce(nullif(p_currency,''),'USD')); v_new_stock numeric(16,3); v_tax_inclusive boolean:=false; v_inventory_unit_cost numeric(16,2);
begin
 if v_uid is null or not (private.owns_store(p_store_id) or (private.has_store_permission(p_store_id, 'accounting', 'create') and private.has_store_permission(p_store_id, 'inventory', 'view') and private.has_store_permission(p_store_id, 'inventory', 'edit'))) then raise exception 'No tienes permiso para registrar facturas en esta tienda.'; end if;
 if p_document_type not in ('sales_invoice','purchase_bill') then raise exception 'Tipo de factura no válido.'; end if;
 if length(trim(coalesce(p_document_number,'')))=0 then raise exception 'El número de factura es obligatorio.'; end if;
 if p_quantity is null or p_quantity<=0 or p_quantity<>trunc(p_quantity) or p_unit_price is null or p_unit_price<0 then raise exception 'Cantidad o precio no válidos; la cantidad debe ser un entero positivo.'; end if;
 if coalesce(p_tax_rate,0)<0 or coalesce(p_tax_rate,0)>100 then raise exception 'IVA no válido.'; end if;
 if p_contact_id is not null and not exists(select 1 from public.accounting_contacts where id=p_contact_id and store_id=p_store_id and owner_uid=v_owner_uid) then raise exception 'El contacto no pertenece a esta tienda.'; end if;
 select * into v_product from public.products where id=p_product_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
 if not found then raise exception 'Selecciona un producto del inventario de esta tienda.'; end if;
 if exists(select 1 from public.accounting_period_closures c where c.store_id=p_store_id and coalesce(p_issue_date,current_date) between c.period_start and c.period_end) then raise exception 'El período contable está cerrado.'; end if;
 select coalesce(tax_inclusive,false) into v_tax_inclusive from public.accounting_settings where store_id=p_store_id;
 v_subtotal:=round(p_quantity*p_unit_price,2);
 if v_tax_inclusive and coalesce(p_tax_rate,0)>0 then
  v_total:=v_subtotal; v_tax:=round(v_total*p_tax_rate/(100+p_tax_rate),2); v_subtotal:=v_total-v_tax;
 else
  v_tax:=round(v_subtotal*coalesce(p_tax_rate,0)/100,2); v_total:=v_subtotal+v_tax;
 end if;
 v_cost:=round(p_quantity*coalesce(v_product.cost_price,0),2);
 v_inventory_unit_cost:=case when p_quantity>0 then round(v_subtotal/p_quantity,2) else 0 end;
 if v_total<=0 then raise exception 'El total de la factura debe ser mayor que cero.'; end if;
 select id into v_inventory from public.accounting_accounts where store_id=p_store_id and account_code='1200';
 select id into v_main from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '4000' else '1200' end;
 select id into v_tax_account from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '2100' else '1210' end;
 select id into v_counter from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '1100' else '2000' end;
 select id into v_cogs from public.accounting_accounts where store_id=p_store_id and account_code='5000';
 if v_inventory is null or v_main is null or v_counter is null or (v_tax>0 and v_tax_account is null) or (p_document_type='sales_invoice' and v_cost>0 and v_cogs is null) then raise exception 'Faltan cuentas contables predeterminadas. Recarga el catálogo contable.'; end if;
 if p_document_type='sales_invoice' and v_product.stock_quantity is not null and v_product.stock_quantity<p_quantity then raise exception 'Inventario insuficiente para %.',v_product.name; end if;
 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_owner_uid,coalesce(p_issue_date,current_date),case when p_document_type='sales_invoice' then 'Factura de venta ' else 'Factura de compra ' end||trim(p_document_number),trim(p_document_number),'invoice',p_document_type||':'||trim(p_document_number),'posted',v_currency,v_total+case when p_document_type='sales_invoice' then v_cost else 0 end,v_total+case when p_document_type='sales_invoice' then v_cost else 0 end,v_uid,now()) returning id into v_journal;
 insert into public.accounting_documents(store_id,owner_uid,contact_id,document_type,document_number,issue_date,due_date,currency,subtotal,tax_total,total,status,notes,journal_id)
 values(p_store_id,v_owner_uid,p_contact_id,p_document_type,trim(p_document_number),coalesce(p_issue_date,current_date),p_due_date,v_currency,v_subtotal,v_tax,v_total,'issued',coalesce(p_notes,''),v_journal) returning id into v_doc;
 insert into public.accounting_document_lines(document_id,store_id,owner_uid,description,quantity,unit_price,tax_rate,line_total,product_id,product_sku,unit,unit_cost)
 values(v_doc,p_store_id,v_owner_uid,v_product.name,p_quantity,p_unit_price,coalesce(p_tax_rate,0),v_total,v_product.id,coalesce(v_product.sku,''),coalesce(v_product.unit,'unidad'),coalesce(v_product.cost_price,0));
 if p_document_type='purchase_bill' then
  v_new_stock:=coalesce(v_product.stock_quantity,0)+p_quantity;
  update public.products set stock_quantity=case when stock_quantity is null then null else v_new_stock::integer end,
   cost_price=case when stock_quantity is null then v_inventory_unit_cost else round(((coalesce(stock_quantity,0)*coalesce(cost_price,0))+(p_quantity*v_inventory_unit_cost))/nullif(v_new_stock,0),2) end,
   stock_status=case when stock_quantity is null or v_new_stock>0 then 'in_stock' else 'out_of_stock' end,updated_at=now() where id=v_product.id and store_id=p_store_id;
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values(v_journal,p_store_id,v_owner_uid,v_inventory,'Entrada por factura de compra',v_subtotal,0),(v_journal,p_store_id,v_owner_uid,v_counter,'Cuenta por pagar al proveedor',0,v_total);
  if v_tax>0 then insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit) values(v_journal,p_store_id,v_owner_uid,v_tax_account,'IVA acreditable de compra',v_tax,0); end if;
  insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
  values(p_store_id,v_owner_uid,v_product.id,'purchase',coalesce(p_issue_date,current_date),p_quantity,v_inventory_unit_cost,round(p_quantity*v_inventory_unit_cost,2),trim(p_document_number),'Entrada automática desde factura de proveedor',v_journal) returning id into v_movement;
 else
  update public.products set stock_quantity=case when stock_quantity is null then null else greatest(stock_quantity-p_quantity,0)::integer end,
   stock_status=case when stock_quantity is null then stock_status when greatest(stock_quantity-p_quantity,0)=0 then 'out_of_stock' else 'in_stock' end,updated_at=now() where id=v_product.id and store_id=p_store_id;
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values(v_journal,p_store_id,v_owner_uid,v_counter,'Cuenta por cobrar al cliente',v_total,0),(v_journal,p_store_id,v_owner_uid,v_main,v_product.name,0,v_subtotal);
  if v_tax>0 then insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit) values(v_journal,p_store_id,v_owner_uid,v_tax_account,'IVA por pagar de venta',0,v_tax); end if;
  if v_cost>0 then
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_owner_uid,v_cogs,'Costo de mercancía vendida · '||v_product.name,v_cost,0),(v_journal,p_store_id,v_owner_uid,v_inventory,'Salida de inventario por venta',0,v_cost);
   insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
   values(p_store_id,v_owner_uid,v_product.id,'sale',coalesce(p_issue_date,current_date),p_quantity,coalesce(v_product.cost_price,0),v_cost,trim(p_document_number),'Salida automática desde factura de venta',v_journal);
  end if;
 end if;
 return v_doc;
end $function$;

CREATE OR REPLACE FUNCTION public.match_accounting_bank_statement_line(p_store_id text, p_statement_line_id uuid, p_journal_line_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid := auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
 v_line public.accounting_bank_statement_lines%rowtype;
 v_jline public.accounting_journal_lines%rowtype;
 v_journal public.accounting_journals%rowtype;
 v_rec public.accounting_bank_reconciliations%rowtype;
begin
 if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'edit')) then raise exception 'No tienes permiso para conciliar esta tienda.'; end if;
 select * into v_line from public.accounting_bank_statement_lines where id=p_statement_line_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
 if not found or v_line.matched_journal_line_id is not null then raise exception 'Movimiento bancario no disponible o ya conciliado.'; end if;
 select * into v_rec from public.accounting_bank_reconciliations where id=v_line.reconciliation_id and store_id=p_store_id and owner_uid=v_owner_uid;
 if not found or v_rec.status<>'open' then raise exception 'La conciliación bancaria ya está cerrada.'; end if;
 if v_line.transaction_date not between v_rec.period_start and v_rec.period_end then raise exception 'La fecha del movimiento está fuera del período conciliado.'; end if;
 select * into v_jline from public.accounting_journal_lines where id=p_journal_line_id and store_id=p_store_id and owner_uid=v_owner_uid;
 if not found then raise exception 'Movimiento contable no encontrado.'; end if;
 select * into v_journal from public.accounting_journals where id=v_jline.journal_id and store_id=p_store_id and status='posted';
 if v_journal.id is null or v_journal.journal_date not between v_rec.period_start and v_rec.period_end or v_jline.account_id<>v_rec.account_id then
   raise exception 'La fecha y la cuenta del movimiento no coinciden con el estado bancario.';
 end if;
 if round(v_jline.debit,2)<>round(v_line.debit,2) or round(v_jline.credit,2)<>round(v_line.credit,2) then
   raise exception 'El importe del movimiento no coincide.';
 end if;
 update public.accounting_bank_statement_lines set matched_journal_line_id=p_journal_line_id,matched_at=now() where id=p_statement_line_id;
end $function$;

CREATE OR REPLACE FUNCTION public.record_accounting_inventory_movement(p_store_id text, p_product_id text, p_movement_type text, p_quantity numeric, p_unit_cost numeric, p_offset_account_id uuid, p_movement_date date, p_reference text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid:=auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id); v_product public.products%rowtype; v_inventory_account uuid; v_offset public.accounting_accounts%rowtype;
 v_journal uuid; v_movement uuid; v_new_stock numeric; v_total numeric;
begin
 if v_uid is null or not (private.owns_store(p_store_id) or (private.has_store_permission(p_store_id, 'accounting', 'create') and private.has_store_permission(p_store_id, 'inventory', 'view') and private.has_store_permission(p_store_id, 'inventory', 'edit'))) then raise exception 'No tienes permiso para cambiar el inventario de esta tienda.'; end if;
 if p_movement_type not in ('purchase','adjustment_in','adjustment_out') then raise exception 'Tipo de movimiento no válido.'; end if;
 if p_quantity is null or p_quantity<=0 or p_quantity<>trunc(p_quantity) or p_unit_cost is null or p_unit_cost<0 then raise exception 'La cantidad debe ser un entero positivo y el costo no puede ser negativo.'; end if;
 if exists(select 1 from public.accounting_period_closures c where c.store_id=p_store_id and coalesce(p_movement_date,current_date) between c.period_start and c.period_end) then raise exception 'El período contable está cerrado.'; end if;
 select * into v_product from public.products where id=p_product_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
 if not found then raise exception 'Producto no encontrado en esta tienda.'; end if;
 select id into v_inventory_account from public.accounting_accounts where store_id=p_store_id and account_code='1200';
 select * into v_offset from public.accounting_accounts where id=p_offset_account_id and store_id=p_store_id and owner_uid=v_owner_uid;
 if v_inventory_account is null or v_offset.id is null then raise exception 'Cuentas contables no configuradas.'; end if;
 if p_movement_type='purchase' and v_offset.account_code not in ('1000','1010','2000') then raise exception 'La compra debe afectar caja, banco o cuentas por pagar.'; end if;
 if p_movement_type='adjustment_in' and v_offset.account_type not in ('income','equity') then raise exception 'El ajuste positivo debe usar una cuenta de ingreso o patrimonio.'; end if;
 if p_movement_type='adjustment_out' and v_offset.account_type not in ('expense','cost_of_sales') then raise exception 'El ajuste negativo debe usar una cuenta de gasto o costo.'; end if;
 v_total:=round(p_quantity*p_unit_cost,2);
 v_new_stock:=coalesce(v_product.stock_quantity,0)+case when p_movement_type='adjustment_out' then -p_quantity else p_quantity end;
 if v_new_stock<0 then raise exception 'El movimiento dejaría inventario negativo.'; end if;
 update public.products set stock_quantity=v_new_stock::integer,
   cost_price=case when p_movement_type='purchase' and v_new_stock>0 then round(((coalesce(v_product.stock_quantity,0)*coalesce(v_product.cost_price,0))+(p_quantity*p_unit_cost))/v_new_stock,2) else v_product.cost_price end,
   stock_status=case when v_new_stock>0 then 'available' else 'out_of_stock' end,updated_at=now()
 where id=p_product_id and store_id=p_store_id;
 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_owner_uid,coalesce(p_movement_date,current_date),case p_movement_type when 'purchase' then 'Compra de inventario: '||v_product.name when 'adjustment_in' then 'Ajuste positivo: '||v_product.name else 'Ajuste negativo: '||v_product.name end,coalesce(p_reference,''),'purchase','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_total,v_total,v_uid,now())
 returning id into v_journal;
 if p_movement_type in ('purchase','adjustment_in') then
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_owner_uid,v_inventory_account,'Entrada de inventario',v_total,0),(v_journal,p_store_id,v_owner_uid,p_offset_account_id,'Contrapartida de inventario',0,v_total);
 else
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_owner_uid,p_offset_account_id,'Salida/merma de inventario',v_total,0),(v_journal,p_store_id,v_owner_uid,v_inventory_account,'Reducción de inventario',0,v_total);
 end if;
 insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
 values(p_store_id,v_owner_uid,p_product_id,p_movement_type,coalesce(p_movement_date,current_date),p_quantity,p_unit_cost,v_total,coalesce(p_reference,''),coalesce(p_notes,''),v_journal)
 returning id into v_movement;
 return v_movement;
end $function$;

CREATE OR REPLACE FUNCTION public.register_accounting_document_payment(p_store_id text, p_document_id uuid, p_payment_date date, p_payment_method text, p_cash_account_id uuid, p_amount numeric, p_currency text, p_reference text, p_notes text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
  v_doc public.accounting_documents%rowtype;
  v_payment_id uuid;
  v_journal_id uuid;
  v_cash_account uuid;
  v_counter_account uuid;
  v_debit_account uuid;
  v_credit_account uuid;
  v_remaining numeric(16,2);
begin
  if v_uid is null or not (private.owns_store(p_store_id) or (private.has_store_permission(p_store_id, 'accounting', 'create') and private.has_store_permission(p_store_id, 'accounting', 'edit'))) then raise exception 'No tienes permiso para registrar pagos en esta tienda.'; end if;
  select * into v_doc from public.accounting_documents where id=p_document_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
  if not found or v_doc.status='void' then raise exception 'Documento no encontrado o anulado.'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'El importe debe ser mayor que cero.'; end if;
  v_remaining := v_doc.total-v_doc.amount_paid;
  if p_amount>v_remaining then raise exception 'El pago supera el saldo pendiente.'; end if;
  select id into v_cash_account from public.accounting_accounts where id=p_cash_account_id and store_id=p_store_id and owner_uid=v_owner_uid and account_type='asset' and account_code in ('1000','1010');
  if v_cash_account is null then raise exception 'Selecciona una cuenta de caja o banco válida.'; end if;
  if v_doc.document_type='sales_invoice' then
    select id into v_counter_account from public.accounting_accounts where store_id=p_store_id and account_code='1100';
    v_debit_account:=v_cash_account; v_credit_account:=v_counter_account;
  else
    select id into v_counter_account from public.accounting_accounts where store_id=p_store_id and account_code='2000';
    v_debit_account:=v_counter_account; v_credit_account:=v_cash_account;
  end if;
  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_owner_uid,coalesce(p_payment_date,current_date),case when v_doc.document_type='sales_invoice' then 'Cobro de factura ' else 'Pago de factura ' end||v_doc.document_number,coalesce(p_reference,''),'payment',v_doc.id::text||':'||gen_random_uuid()::text,'posted',coalesce(nullif(p_currency,''),v_doc.currency),p_amount,p_amount,v_uid,now())
  returning id into v_journal_id;
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values(v_journal_id,p_store_id,v_owner_uid,v_debit_account,'Movimiento de caja/banco',p_amount,0),
        (v_journal_id,p_store_id,v_owner_uid,v_credit_account,'Aplicación al saldo del documento',0,p_amount);
  insert into public.accounting_payments(store_id,owner_uid,document_id,payment_date,payment_type,payment_method,cash_account_id,amount,currency,reference,notes,journal_id)
  values(p_store_id,v_owner_uid,v_doc.id,coalesce(p_payment_date,current_date),case when v_doc.document_type='sales_invoice' then 'collection' else 'disbursement' end,coalesce(p_payment_method,'cash'),v_cash_account,p_amount,coalesce(nullif(p_currency,''),v_doc.currency),coalesce(p_reference,''),coalesce(p_notes,''),v_journal_id)
  returning id into v_payment_id;
  update public.accounting_documents set amount_paid=amount_paid+p_amount,
    status=case when amount_paid+p_amount>=total then 'paid' else 'partially_paid' end
  where id=v_doc.id and store_id=p_store_id;
  return v_payment_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_accounting_journal(p_store_id text, p_journal_id uuid, p_reversal_date date, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
 v_uid uuid:=auth.uid();
 v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
 v_original public.accounting_journals%rowtype;
 v_reversal uuid;
begin
 if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'create')) then raise exception 'No tienes permiso para revertir asientos de esta tienda.'; end if;
 select * into v_original from public.accounting_journals where id=p_journal_id and store_id=p_store_id and owner_uid=v_owner_uid for update;
 if not found or v_original.status<>'posted' then raise exception 'El asiento original no está disponible.'; end if;
 if v_original.source_type='reversal' or v_original.description='Cierre de resultados del período' then raise exception 'Este asiento no se puede revertir directamente.'; end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and source_type='reversal' and source_id=v_original.id::text) then raise exception 'Este asiento ya tiene una reversión.'; end if;

 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_owner_uid,coalesce(p_reversal_date,current_date),'Reversión: '||v_original.description,coalesce(nullif(p_reason,''),v_original.reference),'reversal',v_original.id::text,'posted',v_original.currency,v_original.total_debit,v_original.total_credit,v_uid,now())
 returning id into v_reversal;

 insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
 select v_reversal,p_store_id,v_owner_uid,account_id,'Reversión · '||description,credit,debit
 from public.accounting_journal_lines where journal_id=v_original.id and store_id=p_store_id;
 return v_reversal;
end $function$;

CREATE OR REPLACE FUNCTION public.import_accounting_journals(p_store_id text, p_journals jsonb)
RETURNS integer
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_owner_uid uuid := (select owner_uid from public.stores where id=p_store_id);
  v_item jsonb;
  v_lines jsonb;
  v_date date;
  v_description text;
  v_reference text;
  v_line_count integer;
  v_debit numeric(16,2);
  v_credit numeric(16,2);
  v_journal uuid;
  v_imported integer := 0;
begin
  if v_uid is null or not (private.owns_store(p_store_id) or private.has_store_permission(p_store_id, 'accounting', 'create')) then
    raise exception 'No tienes permiso para importar asientos en esta tienda.';
  end if;
  if p_journals is null or jsonb_typeof(p_journals)<>'array' then
    raise exception 'El archivo debe contener una lista de asientos.';
  end if;
  if jsonb_array_length(p_journals)<1 or jsonb_array_length(p_journals)>1000 then
    raise exception 'El archivo debe contener entre 1 y 1,000 asientos.';
  end if;

  for v_item in select value from jsonb_array_elements(p_journals) as entries(value) loop
    v_date := nullif(v_item->>'journal_date','')::date;
    v_description := trim(coalesce(v_item->>'description',''));
    v_reference := left(coalesce(v_item->>'reference',''),120);
    v_lines := v_item->'lines';
    if v_date is null or v_description='' then raise exception 'Cada asiento debe tener fecha y descripción.'; end if;
    if exists(select 1 from public.accounting_period_closures c where c.store_id=p_store_id and v_date between c.period_start and c.period_end) then
      raise exception 'El asiento % corresponde a un período contable cerrado.',coalesce(v_reference,v_description);
    end if;
    if v_lines is null or jsonb_typeof(v_lines)<>'array' then
      raise exception 'Cada asiento debe contener una lista de líneas.';
    end if;
    if jsonb_array_length(v_lines)<2 then
      raise exception 'Cada asiento debe contener al menos dos líneas.';
    end if;
    select count(*),coalesce(sum(x.debit),0),coalesce(sum(x.credit),0)
      into v_line_count,v_debit,v_credit
    from jsonb_to_recordset(v_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
    if v_line_count<2 or v_debit<=0 or round(v_debit,2)<>round(v_credit,2) then
      raise exception 'El asiento % no cuadra: débitos % y créditos %.',coalesce(v_reference,v_description),v_debit,v_credit;
    end if;
    if exists(
      select 1
      from jsonb_to_recordset(v_lines) as x(account_id uuid,description text,debit numeric,credit numeric)
      left join public.accounting_accounts a on a.id=x.account_id and a.store_id=p_store_id and a.owner_uid=v_owner_uid and a.is_active=true
      where a.id is null or coalesce(x.debit,0)<0 or coalesce(x.credit,0)<0
        or not ((coalesce(x.debit,0)>0 and coalesce(x.credit,0)=0) or (coalesce(x.credit,0)>0 and coalesce(x.debit,0)=0))
    ) then raise exception 'Una o más líneas usan cuentas inactivas o importes no válidos.'; end if;

    insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
    values(p_store_id,v_owner_uid,v_date,v_description,v_reference,'manual','posted',
      coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),
      v_debit,v_credit,v_uid,now())
    returning id into v_journal;

    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    select v_journal,p_store_id,v_owner_uid,x.account_id,coalesce(x.description,''),coalesce(x.debit,0),coalesce(x.credit,0)
    from jsonb_to_recordset(v_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
    v_imported := v_imported + 1;
  end loop;
  return v_imported;
end;
$function$;

REVOKE ALL ON FUNCTION public.import_accounting_journals(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.import_accounting_journals(text,jsonb) TO authenticated;
