-- POS checkout fix: use the supported accounting journal source type.
CREATE OR REPLACE FUNCTION public.create_pos_sale(p_store_id text, p_items jsonb, p_customer_name text DEFAULT 'Cliente general'::text, p_customer_phone text DEFAULT ''::text, p_payment_method text DEFAULT 'cash'::text, p_discount numeric DEFAULT 0, p_notes text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_store public.stores%rowtype;
  v_settings public.accounting_settings%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_subtotal numeric(14,2) := 0;
  v_discount numeric(14,2) := greatest(coalesce(p_discount,0),0);
  v_tax_rate numeric(8,4) := 0;
  v_tax numeric(14,2) := 0;
  v_total numeric(14,2) := 0;
  v_currency text := 'NIO';
  v_sale_id uuid;
  v_doc_id uuid;
  v_number text;
  v_line_total numeric(14,2);
  v_doc_number text;
  v_journal_id uuid;
  v_cash_account_id uuid;
  v_sales_account_id uuid;
  v_tax_account_id uuid;
  v_net_sales numeric(14,2);
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para facturar.'; end if;
  select * into v_store from public.stores where id = p_store_id for update;
  if not found or v_store.owner_uid <> v_uid then raise exception 'No tienes permiso para vender en esta tienda.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Agrega al menos un producto.'; end if;
  if p_payment_method not in ('cash','transfer','card','other') then raise exception 'Método de pago no válido.'; end if;
  select * into v_settings from public.accounting_settings where store_id = p_store_id;
  if found then
    v_currency := coalesce(nullif(v_settings.currency,''),'NIO');
    v_tax_rate := coalesce(v_settings.tax_rate,0);
  else
    insert into public.accounting_settings(store_id,owner_uid,currency)
    values(p_store_id,v_uid,'NIO') on conflict(store_id) do nothing;
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := greatest(coalesce((v_item->>'quantity')::integer,0),0);
    if v_qty < 1 then raise exception 'Cantidad de producto no válida.'; end if;
    select * into v_product from public.products
      where id = v_item->>'product_id' and store_id = p_store_id and owner_uid = v_uid
      for update;
    if not found then raise exception 'Uno de los productos ya no está disponible.'; end if;
    if v_product.stock_quantity is not null and v_product.stock_quantity < v_qty then
      raise exception 'Inventario insuficiente para: %', v_product.name;
    end if;
    v_subtotal := v_subtotal + round(v_product.price * v_qty,2);
  end loop;
  if v_discount > v_subtotal then raise exception 'El descuento no puede superar el subtotal.'; end if;
  v_tax := round(greatest(v_subtotal-v_discount,0) * v_tax_rate / 100,2);
  v_total := greatest(v_subtotal-v_discount,0) + v_tax;
  v_number := 'POS-' || to_char(now() at time zone 'UTC','YYYYMMDD') || '-' ||
    lpad((select (count(*)+1)::text from public.pos_sales where store_id=p_store_id and created_at::date=(now() at time zone 'UTC')::date),4,'0');

  insert into public.pos_sales(store_id,owner_uid,sale_number,customer_name,customer_phone,payment_method,currency,subtotal,discount,tax_total,total,notes,created_by)
  values(p_store_id,v_uid,v_number,coalesce(nullif(trim(p_customer_name),''),'Cliente general'),coalesce(p_customer_phone,''),p_payment_method,v_currency,v_subtotal,v_discount,v_tax,v_total,coalesce(p_notes,''),v_uid)
  returning id into v_sale_id;

  insert into public.accounting_documents(store_id,owner_uid,document_type,document_number,issue_date,currency,subtotal,tax_total,total,amount_paid,status,notes)
  values(p_store_id,v_uid,'sales_invoice',v_number,current_date,v_currency,v_subtotal-v_discount,v_tax,v_total,v_total,'paid','Venta presencial POS · '||coalesce(nullif(trim(p_customer_name),''),'Cliente general'))
  returning id into v_doc_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id=v_item->>'product_id' and store_id=p_store_id and owner_uid=v_uid for update;
    v_line_total := round(v_product.price*v_qty,2);
    insert into public.pos_sale_items(sale_id,store_id,owner_uid,product_id,product_name,sku,quantity,unit_price,line_total)
    values(v_sale_id,p_store_id,v_uid,v_product.id,v_product.name,coalesce(v_product.sku,''),v_qty,v_product.price,v_line_total);
    insert into public.accounting_document_lines(document_id,store_id,owner_uid,description,quantity,unit_price,tax_rate,line_total)
    values(v_doc_id,p_store_id,v_uid,v_product.name,v_qty,v_product.price,v_tax_rate, v_line_total);
    if v_product.stock_quantity is not null then
      update public.products set stock_quantity=greatest(stock_quantity-v_qty,0),
        stock_status=case when greatest(stock_quantity-v_qty,0)=0 then 'out_of_stock' else stock_status end,
        updated_at=now()
      where id=v_product.id and store_id=p_store_id;
      insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes)
      values(p_store_id,v_uid,v_product.id,'sale',current_date,v_qty,coalesce(v_product.cost_price,0),round(coalesce(v_product.cost_price,0)*v_qty,2),v_number,'Salida por venta presencial POS');
    end if;
  end loop;

  update public.pos_sales set accounting_document_id=v_doc_id where id=v_sale_id;
  if v_total > 0 then
    insert into public.accounting_payments(store_id,owner_uid,document_id,payment_date,payment_type,payment_method,amount,currency,reference,notes)
    values(p_store_id,v_uid,v_doc_id,current_date,'collection',p_payment_method,v_total,v_currency,v_number,'Cobro registrado desde WhatsShop POS');

    -- Asiento automático: débito a caja/bancos, crédito a ventas e impuestos por pagar.
    select id into v_cash_account_id from public.accounting_accounts
      where store_id=p_store_id and account_type='asset' and is_active
      order by account_code limit 1;
    if v_cash_account_id is null then
      insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
      values(p_store_id,v_uid,'1100-POS','Caja y bancos · POS','asset','debit',true)
      returning id into v_cash_account_id;
    end if;
    select id into v_sales_account_id from public.accounting_accounts
      where store_id=p_store_id and account_type='income' and is_active
      order by account_code limit 1;
    if v_sales_account_id is null then
      insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
      values(p_store_id,v_uid,'4100-POS','Ingresos por ventas · POS','income','credit',true)
      returning id into v_sales_account_id;
    end if;
    if v_tax > 0 then
      select id into v_tax_account_id from public.accounting_accounts
        where store_id=p_store_id and account_type='liability' and is_active
        order by account_code limit 1;
      if v_tax_account_id is null then
        insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
        values(p_store_id,v_uid,'2100-POS','Impuestos por pagar · POS','liability','credit',true)
        returning id into v_tax_account_id;
      end if;
    end if;
    v_net_sales := v_subtotal-v_discount;
    insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
    values(p_store_id,v_uid,current_date,'Venta presencial WhatsShop POS',v_number,'sale',v_sale_id::text,'posted',v_currency,v_total,v_total,v_uid,now())
    returning id into v_journal_id;
    update public.accounting_documents set journal_id=v_journal_id where id=v_doc_id;
    update public.accounting_payments set journal_id=v_journal_id where document_id=v_doc_id and store_id=p_store_id;
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_journal_id,p_store_id,v_uid,v_cash_account_id,'Cobro de venta POS · '||v_number,v_total,0);
    if v_net_sales > 0 then
      insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
      values(v_journal_id,p_store_id,v_uid,v_sales_account_id,'Ingreso por venta POS · '||v_number,0,v_net_sales);
    end if;
    if v_tax > 0 then
      insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
      values(v_journal_id,p_store_id,v_uid,v_tax_account_id,'Impuestos de venta POS · '||v_number,0,v_tax);
    end if;
  end if;

  return jsonb_build_object('sale_id',v_sale_id,'sale_number',v_number,'document_id',v_doc_id,'subtotal',v_subtotal,'discount',v_discount,'tax_total',v_tax,'total',v_total,'currency',v_currency);
end;
$function$

