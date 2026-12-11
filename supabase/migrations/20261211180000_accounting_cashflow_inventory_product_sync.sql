-- WhatsShop accounting: extensible chart, product pricing/tax and transactional invoice inventory sync.
alter table public.accounting_accounts
  add column if not exists parent_account_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname='accounting_accounts_parent_store_fk') then
    alter table public.accounting_accounts
      add constraint accounting_accounts_parent_store_fk
      foreign key (parent_account_id,store_id)
      references public.accounting_accounts(id,store_id);
  end if;
end $$;

alter table public.products
  add column if not exists unit text not null default 'unidad',
  add column if not exists tax_rate numeric(7,4) not null default 0 check (tax_rate between 0 and 100),
  add column if not exists price_mode text not null default 'fixed' check (price_mode in ('fixed','margin')),
  add column if not exists margin_percentage numeric(8,4) not null default 0 check (margin_percentage >= 0 and margin_percentage <= 10000);

alter table public.accounting_document_lines
  add column if not exists product_id text,
  add column if not exists product_sku text not null default '',
  add column if not exists unit text not null default 'unidad',
  add column if not exists unit_cost numeric(16,2) not null default 0 check (unit_cost >= 0);

alter table public.pos_sale_items
  add column if not exists unit_cost_snapshot numeric(16,2) not null default 0 check (unit_cost_snapshot >= 0);

create or replace function public.sync_product_margin_price()
returns trigger language plpgsql set search_path=public as $$
begin
  if new.price_mode='margin' then
    new.price := round(coalesce(new.cost_price,0) * (1 + coalesce(new.margin_percentage,0) / 100), 2);
  end if;
  return new;
end $$;
drop trigger if exists products_margin_price_sync on public.products;
create trigger products_margin_price_sync
before insert or update of cost_price,margin_percentage,price_mode on public.products
for each row execute function public.sync_product_margin_price();

create or replace function public.snapshot_pos_item_cost()
returns trigger language plpgsql set search_path=public as $$
begin
  select coalesce(p.cost_price,0) into new.unit_cost_snapshot
  from public.products p
  where p.id=new.product_id and p.store_id=new.store_id;
  return new;
end $$;
drop trigger if exists pos_sale_item_cost_snapshot on public.pos_sale_items;
create trigger pos_sale_item_cost_snapshot
before insert on public.pos_sale_items
for each row execute function public.snapshot_pos_item_cost();

create or replace function public.post_pos_sale_cost_of_goods()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_cost numeric(16,2);
  v_inventory uuid;
  v_cogs uuid;
  v_sale_id uuid;
begin
  if new.source_type <> 'pos_sale' or new.status <> 'posted' or coalesce(new.source_id,'')='' then
    return new;
  end if;
  begin
    v_sale_id := new.source_id::uuid;
  exception when invalid_text_representation then
    return new;
  end;
  select round(coalesce(sum(i.quantity*i.unit_cost_snapshot),0),2)
    into v_cost
  from public.pos_sale_items i
  where i.sale_id=v_sale_id and i.store_id=new.store_id;
  if v_cost<=0 then return new; end if;
  select id into v_inventory from public.accounting_accounts where store_id=new.store_id and account_code='1200';
  select id into v_cogs from public.accounting_accounts where store_id=new.store_id and account_code='5000';
  if v_inventory is null or v_cogs is null then
    raise exception 'Faltan las cuentas de inventario o costo de ventas para contabilizar el POS.';
  end if;
  update public.accounting_journals
    set total_debit=total_debit+v_cost,total_credit=total_credit+v_cost
    where id=new.id;
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values
    (new.id,new.store_id,new.owner_uid,v_cogs,'Costo de mercancía vendida POS',v_cost,0),
    (new.id,new.store_id,new.owner_uid,v_inventory,'Salida de inventario POS',0,v_cost);
  return new;
end $$;
revoke all on function public.post_pos_sale_cost_of_goods() from public,anon,authenticated;
drop trigger if exists accounting_pos_sale_cogs on public.accounting_journals;
create trigger accounting_pos_sale_cogs
after insert on public.accounting_journals
for each row execute function public.post_pos_sale_cost_of_goods();

create or replace function public.create_accounting_product_document(
  p_store_id text,
  p_contact_id uuid,
  p_document_type text,
  p_document_number text,
  p_issue_date date,
  p_due_date date,
  p_currency text,
  p_product_id text,
  p_quantity numeric,
  p_unit_price numeric,
  p_tax_rate numeric,
  p_notes text default ''
) returns uuid
language plpgsql security invoker set search_path=public
as $$
declare
  v_uid uuid:=auth.uid();
  v_product public.products%rowtype;
  v_doc uuid;
  v_journal uuid;
  v_movement uuid;
  v_inventory uuid;
  v_main uuid;
  v_tax_account uuid;
  v_counter uuid;
  v_cogs uuid;
  v_subtotal numeric(16,2);
  v_tax numeric(16,2);
  v_total numeric(16,2);
  v_cost numeric(16,2);
  v_currency text:=upper(coalesce(nullif(p_currency,''),'USD'));
  v_new_stock numeric(16,3);
begin
  if v_uid is null or not private.owns_store(p_store_id) then
    raise exception 'No tienes permiso para registrar facturas en esta tienda.';
  end if;
  if p_document_type not in ('sales_invoice','purchase_bill') then
    raise exception 'Tipo de factura no válido.';
  end if;
  if length(trim(coalesce(p_document_number,'')))=0 then raise exception 'El número de factura es obligatorio.'; end if;
  if p_quantity is null or p_quantity<=0 or p_unit_price is null or p_unit_price<0 then
    raise exception 'Cantidad o precio no válidos.';
  end if;
  if coalesce(p_tax_rate,0)<0 or coalesce(p_tax_rate,0)>100 then raise exception 'IVA no válido.'; end if;
  if p_contact_id is not null and not exists(
    select 1 from public.accounting_contacts where id=p_contact_id and store_id=p_store_id and owner_uid=v_uid
  ) then raise exception 'El contacto no pertenece a esta tienda.'; end if;
  select * into v_product from public.products
    where id=p_product_id and store_id=p_store_id and owner_uid=v_uid for update;
  if not found then raise exception 'Selecciona un producto del inventario de esta tienda.'; end if;
  if exists(select 1 from public.accounting_period_closures c where c.store_id=p_store_id and coalesce(p_issue_date,current_date) between c.period_start and c.period_end) then
    raise exception 'El período contable está cerrado.';
  end if;

  v_subtotal:=round(p_quantity*p_unit_price,2);
  v_tax:=round(v_subtotal*coalesce(p_tax_rate,0)/100,2);
  v_total:=v_subtotal+v_tax;
  v_cost:=round(p_quantity*coalesce(v_product.cost_price,0),2);
  if v_total<=0 then raise exception 'El total de la factura debe ser mayor que cero.'; end if;

  select id into v_inventory from public.accounting_accounts where store_id=p_store_id and account_code='1200';
  select id into v_main from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '4000' else '1200' end;
  select id into v_tax_account from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '2100' else '1210' end;
  select id into v_counter from public.accounting_accounts where store_id=p_store_id and account_code=case when p_document_type='sales_invoice' then '1100' else '2000' end;
  select id into v_cogs from public.accounting_accounts where store_id=p_store_id and account_code='5000';
  if v_inventory is null or v_main is null or v_counter is null or (v_tax>0 and v_tax_account is null) or (p_document_type='sales_invoice' and v_cost>0 and v_cogs is null) then
    raise exception 'Faltan cuentas contables predeterminadas. Recarga el catálogo contable.';
  end if;

  if p_document_type='sales_invoice' and v_product.stock_quantity is not null and v_product.stock_quantity<p_quantity then
    raise exception 'Inventario insuficiente para %.',v_product.name;
  end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_uid,coalesce(p_issue_date,current_date),case when p_document_type='sales_invoice' then 'Factura de venta ' else 'Factura de compra ' end||trim(p_document_number),trim(p_document_number),'invoice',p_document_type||':'||trim(p_document_number),'posted',v_currency,v_total+case when p_document_type='sales_invoice' then v_cost else 0 end,v_total+case when p_document_type='sales_invoice' then v_cost else 0 end,v_uid,now())
  returning id into v_journal;

  insert into public.accounting_documents(store_id,owner_uid,contact_id,document_type,document_number,issue_date,due_date,currency,subtotal,tax_total,total,status,notes,journal_id)
  values(p_store_id,v_uid,p_contact_id,p_document_type,trim(p_document_number),coalesce(p_issue_date,current_date),p_due_date,v_currency,v_subtotal,v_tax,v_total,'issued',coalesce(p_notes,''),v_journal)
  returning id into v_doc;

  insert into public.accounting_document_lines(document_id,store_id,owner_uid,description,quantity,unit_price,tax_rate,line_total,product_id,product_sku,unit,unit_cost)
  values(v_doc,p_store_id,v_uid,v_product.name,p_quantity,p_unit_price,coalesce(p_tax_rate,0),v_total,v_product.id,coalesce(v_product.sku,''),coalesce(v_product.unit,'unidad'),coalesce(v_product.cost_price,0));

  if p_document_type='purchase_bill' then
    -- A supplier invoice adds received units immediately and updates weighted-average cost.
    v_new_stock:=coalesce(v_product.stock_quantity,0)+p_quantity;
    update public.products set
      stock_quantity=case when stock_quantity is null then null else v_new_stock::integer end,
      cost_price=case when stock_quantity is null then p_unit_price else round(((coalesce(stock_quantity,0)*coalesce(cost_price,0))+(p_quantity*p_unit_price))/nullif(v_new_stock,0),2) end,
      stock_status=case when stock_quantity is null or v_new_stock>0 then 'in_stock' else 'out_of_stock' end,
      updated_at=now()
    where id=v_product.id and store_id=p_store_id;
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_journal,p_store_id,v_uid,v_inventory,'Entrada por factura de compra',v_subtotal,0),
          (v_journal,p_store_id,v_uid,v_counter,'Cuenta por pagar al proveedor',0,v_total);
    if v_tax>0 then
      insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
      values(v_journal,p_store_id,v_uid,v_tax_account,'IVA acreditable de compra',v_tax,0);
    end if;
    insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
    values(p_store_id,v_uid,v_product.id,'purchase',coalesce(p_issue_date,current_date),p_quantity,p_unit_price,round(p_quantity*p_unit_price,2),trim(p_document_number),'Entrada automática desde factura de proveedor',v_journal)
    returning id into v_movement;
  else
    update public.products set
      stock_quantity=case when stock_quantity is null then null else greatest(stock_quantity-p_quantity,0)::integer end,
      stock_status=case when stock_quantity is null then stock_status when greatest(stock_quantity-p_quantity,0)=0 then 'out_of_stock' else 'in_stock' end,
      updated_at=now()
    where id=v_product.id and store_id=p_store_id;
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_journal,p_store_id,v_uid,v_counter,'Cuenta por cobrar al cliente',v_total,0),
          (v_journal,p_store_id,v_uid,v_main,v_product.name,0,v_subtotal);
    if v_tax>0 then
      insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
      values(v_journal,p_store_id,v_uid,v_tax_account,'IVA por pagar de venta',0,v_tax);
    end if;
    if v_cost>0 then
      insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
      values(v_journal,p_store_id,v_uid,v_cogs,'Costo de mercancía vendida · '||v_product.name,v_cost,0),
            (v_journal,p_store_id,v_uid,v_inventory,'Salida de inventario por venta',0,v_cost);
      insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
      values(p_store_id,v_uid,v_product.id,'sale',coalesce(p_issue_date,current_date),p_quantity,coalesce(v_product.cost_price,0),v_cost,trim(p_document_number),'Salida automática desde factura de venta',v_journal);
    end if;
  end if;
  return v_doc;
end;
$$;
revoke all on function public.create_accounting_product_document(text,uuid,text,text,date,date,text,text,numeric,numeric,numeric,text) from public,anon;
grant execute on function public.create_accounting_product_document(text,uuid,text,text,date,date,text,text,numeric,numeric,numeric,text) to authenticated;

-- Backfill existing products with stable defaults; preserve every existing sale price and cost.
update public.products set unit=coalesce(nullif(unit,''),'unidad'),price_mode=coalesce(nullif(price_mode,''),'fixed')
where unit is null or unit='' or price_mode is null or price_mode='';
