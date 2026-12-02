-- Final integrity corrections for the per-store accounting suite.
create or replace function public.seed_store_accounting_accounts()
returns trigger language plpgsql security invoker set search_path=public as $seed$
begin
  insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
  values
    (new.store_id,new.owner_uid,'1000','Caja','asset','debit',true),
    (new.store_id,new.owner_uid,'1010','Bancos','asset','debit',true),
    (new.store_id,new.owner_uid,'1100','Cuentas por cobrar','asset','debit',true),
    (new.store_id,new.owner_uid,'1200','Inventario','asset','debit',true),
    (new.store_id,new.owner_uid,'1210','Impuestos acreditables','asset','debit',true),
    (new.store_id,new.owner_uid,'2000','Cuentas por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'2100','Impuestos por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'3000','Capital del propietario','equity','credit',true),
    (new.store_id,new.owner_uid,'3100','Resultados acumulados','equity','credit',true),
    (new.store_id,new.owner_uid,'4000','Ventas','income','credit',true),
    (new.store_id,new.owner_uid,'4100','Otros ingresos','income','credit',true),
    (new.store_id,new.owner_uid,'5000','Costo de mercancía vendida','cost_of_sales','debit',true),
    (new.store_id,new.owner_uid,'6000','Alquiler','expense','debit',true),
    (new.store_id,new.owner_uid,'6010','Servicios básicos','expense','debit',true),
    (new.store_id,new.owner_uid,'6020','Sueldos y salarios','expense','debit',true),
    (new.store_id,new.owner_uid,'6030','Publicidad y marketing','expense','debit',true),
    (new.store_id,new.owner_uid,'6090','Otros gastos','expense','debit',true)
  on conflict(store_id,account_code) do nothing;
  return new;
end $seed$;

insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
select store_id,owner_uid,'3100','Resultados acumulados','equity','credit',true
from public.accounting_settings on conflict(store_id,account_code) do nothing;

create or replace function public.post_completed_store_sale_to_ledger()
returns trigger language plpgsql security definer set search_path=public,private as $sales$
declare
  v_cash_account uuid;
  v_sales_account uuid;
  v_paid boolean;
  v_post_date date;
begin
  v_paid := (coalesce(new.payment_status,'not_required')='verified')
    or (new.status='completed' and coalesce(new.payment_status,'not_required')='not_required');
  if not v_paid or new.status='cancelled' or new.total_amount<=0 then return new; end if;
  if not exists(select 1 from public.stores s where s.id=new.store_id and s.owner_uid=new.owner_uid) then return new; end if;

  insert into public.accounting_settings(store_id,owner_uid,currency)
  values(new.store_id,new.owner_uid,coalesce(nullif(new.currency,''),'USD'))
  on conflict(store_id) do nothing;

  select id into v_cash_account from public.accounting_accounts where store_id=new.store_id and account_code='1000';
  select id into v_sales_account from public.accounting_accounts where store_id=new.store_id and account_code='4000';
  if v_cash_account is null or v_sales_account is null then return new; end if;

  v_post_date := (new.created_at at time zone 'UTC')::date;
  if exists(select 1 from public.accounting_period_closures c where c.store_id=new.store_id and v_post_date between c.period_start and c.period_end) then
    v_post_date := current_date;
  end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(new.store_id,new.owner_uid,v_post_date,'Venta WhatsShop #'||right(new.id,8),new.id,'sale',new.id,'posted',coalesce(nullif(new.currency,''),'USD'),new.total_amount,new.total_amount,new.owner_uid,now())
  on conflict(store_id,source_type,source_id) where source_id is not null do nothing;

  if found then
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    select j.id,new.store_id,new.owner_uid,v_cash_account,'Cobro de venta '||new.id,new.total_amount,0
    from public.accounting_journals j where j.store_id=new.store_id and j.source_type='sale' and j.source_id=new.id
    union all
    select j.id,new.store_id,new.owner_uid,v_sales_account,'Ingreso por venta '||new.id,0,new.total_amount
    from public.accounting_journals j where j.store_id=new.store_id and j.source_type='sale' and j.source_id=new.id;
  end if;
  return new;
end $sales$;
revoke all on function public.post_completed_store_sale_to_ledger() from public,anon,authenticated;

create or replace function public.post_order_inventory_cost()
returns trigger language plpgsql security definer set search_path=public,private as $cogs$
declare
 v_order public.orders%rowtype;
 v_quantity numeric;
 v_cost numeric;
 v_inventory uuid;
 v_cogs uuid;
 v_journal uuid;
 v_post_date date;
begin
 if tg_table_name='orders' then
   v_order:=new;
 else
   select * into v_order from public.orders where id=new.order_id and store_id=new.store_id;
   if not found then return new; end if;
 end if;
 if v_order.status<>'completed' or coalesce(v_order.payment_status,'not_required') not in ('verified','not_required') then return new; end if;
 if not exists(select 1 from public.stores s where s.id=v_order.store_id and s.owner_uid=v_order.owner_uid) then return new; end if;

 select coalesce(sum(quantity),0),coalesce(sum(quantity*unit_cost_snapshot),0)
 into v_quantity,v_cost
 from public.order_items where order_id=v_order.id and store_id=v_order.store_id;
 if v_quantity<coalesce(v_order.items_count,0) or v_quantity=0 or v_cost=0 then return new; end if;

 select id into v_inventory from public.accounting_accounts where store_id=v_order.store_id and account_code='1200';
 select id into v_cogs from public.accounting_accounts where store_id=v_order.store_id and account_code='5000';
 if v_inventory is null or v_cogs is null then return new; end if;

 v_post_date := (v_order.created_at at time zone 'UTC')::date;
 if exists(select 1 from public.accounting_period_closures c where c.store_id=v_order.store_id and v_post_date between c.period_start and c.period_end) then
   v_post_date := current_date;
 end if;

 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(v_order.store_id,v_order.owner_uid,v_post_date,'Costo de mercancía vendida #'||right(v_order.id,8),v_order.id,'sale',v_order.id||':cogs','posted',coalesce(nullif((select currency from public.accounting_settings where store_id=v_order.store_id),''),'USD'),v_cost,v_cost,v_order.owner_uid,now())
 on conflict(store_id,source_type,source_id) where source_id is not null do nothing returning id into v_journal;

 if v_journal is not null then
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,v_order.store_id,v_order.owner_uid,v_cogs,'Costo de venta',v_cost,0),
         (v_journal,v_order.store_id,v_order.owner_uid,v_inventory,'Salida de inventario',0,v_cost);
   insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,source_order_id,journal_id)
   values(v_order.store_id,v_order.owner_uid,'*','sale',v_post_date,v_quantity,v_cost/v_quantity,v_cost,v_order.id,'Costo de artículos vendidos',v_order.id,v_journal)
   on conflict(store_id,movement_type,source_order_id) do nothing;
 end if;
 return new;
end $cogs$;
revoke all on function public.post_order_inventory_cost() from public,anon,authenticated;

create or replace function public.match_accounting_bank_statement_line(p_store_id text,p_statement_line_id uuid,p_journal_line_id uuid)
returns void language plpgsql security invoker set search_path=public as $match$
declare
 v_line public.accounting_bank_statement_lines%rowtype;
 v_jline public.accounting_journal_lines%rowtype;
 v_journal public.accounting_journals%rowtype;
 v_rec public.accounting_bank_reconciliations%rowtype;
begin
 if not private.owns_store(p_store_id) then raise exception 'No tienes permiso para conciliar esta tienda.'; end if;
 select * into v_line from public.accounting_bank_statement_lines where id=p_statement_line_id and store_id=p_store_id and owner_uid=auth.uid() for update;
 if not found or v_line.matched_journal_line_id is not null then raise exception 'Movimiento bancario no disponible o ya conciliado.'; end if;
 select * into v_rec from public.accounting_bank_reconciliations where id=v_line.reconciliation_id and store_id=p_store_id and owner_uid=auth.uid();
 if not found or v_rec.status<>'open' then raise exception 'La conciliación bancaria ya está cerrada.'; end if;
 if v_line.transaction_date not between v_rec.period_start and v_rec.period_end then raise exception 'La fecha del movimiento está fuera del período conciliado.'; end if;
 select * into v_jline from public.accounting_journal_lines where id=p_journal_line_id and store_id=p_store_id and owner_uid=auth.uid();
 if not found then raise exception 'Movimiento contable no encontrado.'; end if;
 select * into v_journal from public.accounting_journals where id=v_jline.journal_id and store_id=p_store_id and status='posted';
 if v_journal.id is null or v_journal.journal_date not between v_rec.period_start and v_rec.period_end or v_jline.account_id<>v_rec.account_id then
   raise exception 'La fecha y la cuenta del movimiento no coinciden con el estado bancario.';
 end if;
 if round(v_jline.debit,2)<>round(v_line.debit,2) or round(v_jline.credit,2)<>round(v_line.credit,2) then
   raise exception 'El importe del movimiento no coincide.';
 end if;
 update public.accounting_bank_statement_lines set matched_journal_line_id=p_journal_line_id,matched_at=now() where id=p_statement_line_id;
end $match$;

create or replace function public.complete_accounting_bank_reconciliation(p_store_id text,p_reconciliation_id uuid)
returns void language plpgsql security invoker set search_path=public as $complete$
declare
 v_rec public.accounting_bank_reconciliations%rowtype;
 v_unmatched_statement integer;
 v_unmatched_book integer;
 v_calculated numeric(16,2);
begin
 if not private.owns_store(p_store_id) then raise exception 'No tienes permiso para cerrar esta conciliación.'; end if;
 select * into v_rec from public.accounting_bank_reconciliations where id=p_reconciliation_id and store_id=p_store_id and owner_uid=auth.uid() for update;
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
end $complete$;

create or replace function public.close_accounting_period(p_store_id text,p_period_start date,p_period_end date)
returns uuid language plpgsql security invoker set search_path=public as $close$
declare
 v_uid uuid:=auth.uid();
 v_re_id uuid;
 v_total_debit numeric(16,2):=0;
 v_total_credit numeric(16,2):=0;
 v_journal uuid;
 v_retained uuid;
 v_balance numeric(16,2);
begin
 if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para cerrar este período.'; end if;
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
   values(p_store_id,v_uid,p_period_end,'Cierre de resultados del período',p_period_start||' a '||p_period_end,'adjustment','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_balance,v_balance,v_uid,now())
   returning id into v_journal;

   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   select v_journal,p_store_id,v_uid,a.id,'Cierre de cuenta de resultados',greatest(sum(l.credit-l.debit),0),greatest(sum(l.debit-l.credit),0)
   from public.accounting_journal_lines l
   join public.accounting_journals j on j.id=l.journal_id
   join public.accounting_accounts a on a.id=l.account_id
   where j.store_id=p_store_id and j.status='posted' and j.journal_date between p_period_start and p_period_end
     and a.account_type in ('income','expense','cost_of_sales')
   group by a.id having sum(l.debit-l.credit)<>0;

   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_uid,v_retained,'Resultado neto del período',greatest(v_total_credit-v_total_debit,0),greatest(v_total_debit-v_total_credit,0));
 end if;

 insert into public.accounting_period_closures(store_id,owner_uid,period_start,period_end,closed_by,closing_journal_id)
 values(p_store_id,v_uid,p_period_start,p_period_end,v_uid,v_journal) returning id into v_re_id;
 return v_re_id;
end $close$;
