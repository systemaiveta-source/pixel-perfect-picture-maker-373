-- POS journal source_type is "sale"; identify POS rows by their canonical description to avoid order-sale duplicates.
create or replace function public.post_pos_sale_cost_of_goods()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_cost numeric(16,2); v_inventory uuid; v_cogs uuid; v_sale_id uuid; v_cost_journal uuid;
begin
 if new.source_type<>'sale' or new.status<>'posted' or new.description<>'Venta presencial WhatsShop POS' or coalesce(new.source_id,'')='' then return new; end if;
 begin v_sale_id:=new.source_id::uuid; exception when invalid_text_representation then return new; end;
 select round(coalesce(sum(i.quantity*i.unit_cost_snapshot),0),2) into v_cost from public.pos_sale_items i where i.sale_id=v_sale_id and i.store_id=new.store_id;
 if v_cost<=0 then return new; end if;
 select id into v_inventory from public.accounting_accounts where store_id=new.store_id and account_code='1200';
 select id into v_cogs from public.accounting_accounts where store_id=new.store_id and account_code='5000';
 if v_inventory is null or v_cogs is null then raise exception 'Faltan las cuentas de inventario o costo de ventas para contabilizar el POS.'; end if;
 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(new.store_id,new.owner_uid,new.journal_date,'Costo de mercancía vendida POS',new.reference,'sale','pos-sale-cogs:'||v_sale_id::text,'posted',new.currency,v_cost,v_cost,new.created_by,now())
 on conflict (store_id,source_type,source_id) where source_id is not null do nothing returning id into v_cost_journal;
 if v_cost_journal is not null then
  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values(v_cost_journal,new.store_id,new.owner_uid,v_cogs,'Costo de mercancía vendida POS',v_cost,0),(v_cost_journal,new.store_id,new.owner_uid,v_inventory,'Salida de inventario POS',0,v_cost);
 end if;
 return new;
end $$;