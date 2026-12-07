CREATE OR REPLACE FUNCTION public.review_business_branch_inventory_transfer(p_transfer_id uuid, p_decision text, p_notes text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_transfer public.business_branch_inventory_transfers%rowtype;
  v_source_branch public.business_branches%rowtype;
  v_destination_branch public.business_branches%rowtype;
  v_source_product public.products%rowtype;
  v_destination_product public.products%rowtype;
  v_source_category public.categories%rowtype;
  v_category_name text;
  v_source_inventory_account uuid;
  v_destination_inventory_account uuid;
  v_source_clearing_account uuid;
  v_destination_clearing_account uuid;
  v_source_journal uuid;
  v_destination_journal uuid;
  v_unit_cost numeric(12,2);
  v_total numeric(12,2);
  v_source_stock integer;
  v_destination_stock integer;
  v_destination_cost numeric(12,2);
  v_currency text;
  v_destination_currency text;
  v_reference text;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'Decisión no válida.'; end if;
  select * into v_transfer from public.business_branch_inventory_transfers where id=p_transfer_id for update;
  if not found or v_transfer.status<>'pending' then raise exception 'La transferencia ya fue procesada o no existe.'; end if;
  if v_transfer.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false) then raise exception 'No tienes permiso para revisar esta transferencia.' using errcode='42501'; end if;
  select * into v_source_branch from public.business_branches where id=v_transfer.source_branch_id;
  select * into v_destination_branch from public.business_branches where id=v_transfer.destination_branch_id;
  if p_decision='rejected' then
    update public.business_branch_inventory_transfers set status='rejected',approved_by=v_uid,notes=left(coalesce(nullif(trim(p_notes),''),notes),500),updated_at=now() where id=p_transfer_id;
    return;
  end if;
  if v_source_branch.status<>'active' or v_destination_branch.status<>'active' then raise exception 'Ambas sucursales deben estar activas.'; end if;
  if exists(select 1 from public.accounting_period_closures where store_id in (v_source_branch.branch_store_id,v_destination_branch.branch_store_id) and current_date between period_start and period_end) then
    raise exception 'No se puede transferir inventario porque uno de los períodos contables está cerrado.';
  end if;

  if v_source_branch.is_primary then
    select * into v_source_product from public.products where store_id=v_source_branch.branch_store_id and id=v_transfer.primary_product_id;
  else
    select * into v_source_product from public.products where store_id=v_source_branch.branch_store_id and primary_product_id=v_transfer.primary_product_id;
  end if;
  if v_destination_branch.is_primary then
    select * into v_destination_product from public.products where store_id=v_destination_branch.branch_store_id and id=v_transfer.primary_product_id;
  else
    select * into v_destination_product from public.products where store_id=v_destination_branch.branch_store_id and primary_product_id=v_transfer.primary_product_id;
  end if;
  if v_source_product.id is null or v_destination_product.id is null then raise exception 'No se encontró el producto en ambas sucursales.'; end if;
  perform 1 from public.products
    where id in (v_source_product.id,v_destination_product.id)
    order by store_id,id
    for update;
  select * into v_source_product from public.products where id=v_source_product.id for update;
  select * into v_destination_product from public.products where id=v_destination_product.id for update;
  if v_source_product.stock_quantity is null or v_destination_product.stock_quantity is null then raise exception 'El producto no tiene inventario controlado en ambas sucursales.'; end if;
  if v_source_product.stock_quantity<v_transfer.quantity then raise exception 'La sucursal de origen ya no tiene existencias suficientes.'; end if;

  -- Mantener la categoría del producto en el inventario y catálogo de la sucursal receptora.
  v_category_name:=nullif(trim(coalesce(v_source_product.category,v_source_product.category_data->>'menuSection')),'');
  if v_category_name is not null then
    select * into v_source_category
      from public.categories
      where store_id=v_source_branch.branch_store_id and lower(name)=lower(v_category_name)
      order by created_at
      limit 1;
    if not exists (
      select 1 from public.categories
      where store_id=v_destination_branch.branch_store_id and lower(name)=lower(v_category_name)
    ) then
      insert into public.categories(id,store_id,owner_uid,is_public,name,sort_order,primary_category_id)
      values(
        'cat-'||gen_random_uuid()::text,
        v_destination_branch.branch_store_id,
        v_transfer.owner_uid,
        false,
        v_category_name,
        coalesce((select max(sort_order)+1 from public.categories where store_id=v_destination_branch.branch_store_id),0),
        v_source_category.primary_category_id
      );
    end if;
    update public.products
      set category=v_category_name,
          category_data=case
            when coalesce(category_data,'{}'::jsonb) ? 'menuSection'
              then jsonb_set(coalesce(category_data,'{}'::jsonb),'{menuSection}',to_jsonb(v_category_name),true)
            else coalesce(category_data,'{}'::jsonb)
          end
      where id=v_destination_product.id;
  end if;

  select id into v_source_inventory_account from public.accounting_accounts where store_id=v_source_branch.branch_store_id and account_code='1200' and is_active;
  select id into v_destination_inventory_account from public.accounting_accounts where store_id=v_destination_branch.branch_store_id and account_code='1200' and is_active;
  if v_source_inventory_account is null or v_destination_inventory_account is null then raise exception 'El plan contable de una sucursal no tiene configurada la cuenta de inventario 1200.'; end if;

  insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system,is_active)
  values(v_source_branch.branch_store_id,v_transfer.owner_uid,'1290','Cuentas por cobrar a sucursales','asset','debit',true,true)
  on conflict(store_id,account_code) do nothing;
  insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system,is_active)
  values(v_destination_branch.branch_store_id,v_transfer.owner_uid,'2290','Cuentas por pagar a sucursales','liability','credit',true,true)
  on conflict(store_id,account_code) do nothing;
  select id into v_source_clearing_account from public.accounting_accounts where store_id=v_source_branch.branch_store_id and account_code='1290';
  select id into v_destination_clearing_account from public.accounting_accounts where store_id=v_destination_branch.branch_store_id and account_code='2290';

  v_unit_cost:=coalesce(v_source_product.cost_price,0);
  v_total:=round(v_transfer.quantity*v_unit_cost,2);
  v_source_stock:=v_source_product.stock_quantity-v_transfer.quantity;
  v_destination_stock:=v_destination_product.stock_quantity+v_transfer.quantity;
  v_destination_cost:=case when v_destination_stock>0
    then round(((v_destination_product.stock_quantity*coalesce(v_destination_product.cost_price,0))+(v_transfer.quantity*v_unit_cost))/v_destination_stock,2)
    else v_unit_cost end;
  v_currency:=coalesce((select currency from public.accounting_settings where store_id=v_source_branch.branch_store_id),'USD');
  v_destination_currency:=coalesce((select currency from public.accounting_settings where store_id=v_destination_branch.branch_store_id),'USD');
  if v_currency<>v_destination_currency then raise exception 'Las sucursales deben usar la misma moneda contable para transferir inventario.'; end if;
  v_reference:='TRF-'||left(p_transfer_id::text,8);

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(v_source_branch.branch_store_id,v_transfer.owner_uid,current_date,'Transferencia de inventario hacia '||v_destination_branch.branch_name,v_reference,'transfer',p_transfer_id::text,'posted',v_currency,v_total,v_total,v_uid,now())
  returning id into v_source_journal;
  if v_total>0 then
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_source_journal,v_source_branch.branch_store_id,v_transfer.owner_uid,v_source_clearing_account,'Cuenta por cobrar a sucursal destino',v_total,0),
          (v_source_journal,v_source_branch.branch_store_id,v_transfer.owner_uid,v_source_inventory_account,'Salida de inventario por transferencia',0,v_total);
  end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(v_destination_branch.branch_store_id,v_transfer.owner_uid,current_date,'Recepción de inventario desde '||v_source_branch.branch_name,v_reference,'transfer',p_transfer_id::text,'posted',v_destination_currency,v_total,v_total,v_uid,now())
  returning id into v_destination_journal;
  if v_total>0 then
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    values(v_destination_journal,v_destination_branch.branch_store_id,v_transfer.owner_uid,v_destination_inventory_account,'Entrada de inventario por transferencia',v_total,0),
          (v_destination_journal,v_destination_branch.branch_store_id,v_transfer.owner_uid,v_destination_clearing_account,'Cuenta por pagar a sucursal origen',0,v_total);
  end if;

  update public.products set stock_quantity=v_source_stock,stock_status=case when v_source_stock>0 then 'available' else 'out_of_stock' end,updated_at=now()
    where id=v_source_product.id;
  update public.products set stock_quantity=v_destination_stock,cost_price=v_destination_cost,
    stock_status=case when v_destination_stock>0 then 'available' else 'out_of_stock' end,updated_at=now()
    where id=v_destination_product.id;

  insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,source_order_id,journal_id)
  values(v_source_branch.branch_store_id,v_transfer.owner_uid,v_source_product.id,'transfer_out',current_date,v_transfer.quantity,v_unit_cost,v_total,v_reference,'Transferencia a sucursal '||v_destination_branch.branch_name,p_transfer_id::text,v_source_journal),
        (v_destination_branch.branch_store_id,v_transfer.owner_uid,v_destination_product.id,'transfer_in',current_date,v_transfer.quantity,v_unit_cost,v_total,v_reference,'Transferencia recibida desde '||v_source_branch.branch_name,p_transfer_id::text,v_destination_journal);

  update public.business_branch_inventory_transfers
    set status='approved',approved_by=v_uid,notes=left(coalesce(nullif(trim(p_notes),''),notes),500),updated_at=now()
    where id=p_transfer_id;
end;
$function$
;
