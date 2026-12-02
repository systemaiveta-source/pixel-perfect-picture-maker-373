-- Accounting completion: bank reconciliation, inventory valuation and locked fiscal periods.
alter table public.products add column if not exists cost_price numeric(16,2) not null default 0 check (cost_price >= 0);
alter table public.products add column if not exists reorder_level integer not null default 0 check (reorder_level >= 0);
alter table public.order_items add column if not exists unit_cost_snapshot numeric(16,2) not null default 0 check (unit_cost_snapshot >= 0);
update public.order_items oi set unit_cost_snapshot = p.cost_price
from public.products p where p.id=oi.product_id and p.store_id=oi.store_id and oi.unit_cost_snapshot=0 and p.cost_price>0;

create table if not exists public.accounting_inventory_movements (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  movement_type text not null check (movement_type in ('purchase','adjustment_in','adjustment_out','sale')),
  movement_date date not null default current_date,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_cost numeric(16,2) not null check (unit_cost >= 0),
  total_cost numeric(16,2) not null check (total_cost >= 0),
  reference text not null default '',
  notes text not null default '',
  source_order_id text,
  journal_id uuid,
  created_at timestamptz not null default now(),
  foreign key (journal_id,store_id) references public.accounting_journals(id,store_id),
  unique(store_id,movement_type,source_order_id)
);

create table if not exists public.accounting_bank_reconciliations (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null,
  period_start date not null,
  period_end date not null,
  opening_balance numeric(16,2) not null default 0,
  closing_balance numeric(16,2) not null,
  status text not null default 'open' check (status in ('open','completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (period_end >= period_start),
  foreign key (account_id,store_id) references public.accounting_accounts(id,store_id),
  unique(id,store_id)
);

create table if not exists public.accounting_bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  reconciliation_id uuid not null,
  store_id text not null,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  transaction_date date not null,
  description text not null,
  reference text not null default '',
  debit numeric(16,2) not null default 0 check (debit >= 0),
  credit numeric(16,2) not null default 0 check (credit >= 0),
  matched_journal_line_id uuid,
  matched_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (reconciliation_id,store_id) references public.accounting_bank_reconciliations(id,store_id) on delete cascade,
  foreign key (matched_journal_line_id) references public.accounting_journal_lines(id),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);

create table if not exists public.accounting_period_closures (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  period_end date not null,
  closed_by uuid not null references auth.users(id),
  closing_journal_id uuid,
  closed_at timestamptz not null default now(),
  check (period_end >= period_start),
  foreign key (closing_journal_id,store_id) references public.accounting_journals(id,store_id),
  unique(store_id,period_start,period_end)
);

create index if not exists accounting_inventory_store_date_idx on public.accounting_inventory_movements(store_id,movement_date desc);
create index if not exists accounting_bank_lines_rec_idx on public.accounting_bank_statement_lines(reconciliation_id,transaction_date);
create index if not exists accounting_period_closures_store_idx on public.accounting_period_closures(store_id,period_start,period_end);

alter table public.accounting_inventory_movements enable row level security;
alter table public.accounting_bank_reconciliations enable row level security;
alter table public.accounting_bank_statement_lines enable row level security;
alter table public.accounting_period_closures enable row level security;

create policy accounting_inventory_owner_select on public.accounting_inventory_movements for select to authenticated using (owner_uid=(select auth.uid()));
create policy accounting_inventory_owner_insert on public.accounting_inventory_movements for insert to authenticated with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));
create policy accounting_bank_rec_owner_select on public.accounting_bank_reconciliations for select to authenticated using (owner_uid=(select auth.uid()));
create policy accounting_bank_rec_owner_insert on public.accounting_bank_reconciliations for insert to authenticated with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));
create policy accounting_bank_rec_owner_update on public.accounting_bank_reconciliations for update to authenticated using (owner_uid=(select auth.uid()) and private.owns_store(store_id)) with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));
create policy accounting_bank_lines_owner_select on public.accounting_bank_statement_lines for select to authenticated using (owner_uid=(select auth.uid()));
create policy accounting_bank_lines_owner_insert on public.accounting_bank_statement_lines for insert to authenticated with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));
create policy accounting_bank_lines_owner_update on public.accounting_bank_statement_lines for update to authenticated using (owner_uid=(select auth.uid()) and private.owns_store(store_id)) with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));
create policy accounting_period_owner_select on public.accounting_period_closures for select to authenticated using (owner_uid=(select auth.uid()));
create policy accounting_period_owner_insert on public.accounting_period_closures for insert to authenticated with check (owner_uid=(select auth.uid()) and private.owns_store(store_id));

grant select,insert,update on public.accounting_inventory_movements,public.accounting_bank_reconciliations,public.accounting_bank_statement_lines,public.accounting_period_closures to authenticated;
grant select,update on public.products to authenticated;
grant select,update on public.order_items to authenticated;

insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
select store_id,owner_uid,'3100','Resultados acumulados','equity','credit',true
from public.accounting_settings on conflict(store_id,account_code) do nothing;

create or replace function public.assert_accounting_period_open()
returns trigger language plpgsql set search_path=public as $$
begin
  if new.status='posted' and exists(
    select 1 from public.accounting_period_closures c
    where c.store_id=new.store_id and new.journal_date between c.period_start and c.period_end
  ) then raise exception 'El período contable está cerrado. Registra un asiento de ajuste en un período abierto.'; end if;
  return new;
end $$;
drop trigger if exists accounting_journal_open_period_guard on public.accounting_journals;
create trigger accounting_journal_open_period_guard before insert or update of journal_date,status on public.accounting_journals
for each row execute function public.assert_accounting_period_open();

create or replace function public.prevent_posted_journal_mutation()
returns trigger language plpgsql set search_path=public as $$
declare v_status text;
begin
  if tg_table_name='accounting_journals' then
    if old.status='posted' then raise exception 'Los asientos contabilizados son inmutables. Usa un asiento de reversión.'; end if;
    return case when tg_op='DELETE' then old else new end;
  end if;
  select status into v_status from public.accounting_journals where id=old.journal_id and store_id=old.store_id;
  if v_status='posted' then raise exception 'Las líneas de un asiento contabilizado no se pueden editar ni borrar.'; end if;
  return old;
end $$;
drop trigger if exists accounting_journals_immutable on public.accounting_journals;
create trigger accounting_journals_immutable before update or delete on public.accounting_journals
for each row execute function public.prevent_posted_journal_mutation();
drop trigger if exists accounting_journal_lines_immutable on public.accounting_journal_lines;
create trigger accounting_journal_lines_immutable before update or delete on public.accounting_journal_lines
for each row execute function public.prevent_posted_journal_mutation();

create or replace function public.assert_accounting_journal_balanced()
returns trigger language plpgsql set search_path=public as $$
declare v_id uuid; v_header record; v_debit numeric(16,2); v_credit numeric(16,2);
begin
  v_id := case when tg_table_name='accounting_journals' then coalesce(new.id,old.id) else coalesce(new.journal_id,old.journal_id) end;
  select id,status,total_debit,total_credit into v_header from public.accounting_journals where id=v_id;
  if not found or v_header.status<>'posted' then return null; end if;
  select coalesce(sum(debit),0),coalesce(sum(credit),0) into v_debit,v_credit from public.accounting_journal_lines where journal_id=v_id;
  if v_header.total_debit<>v_header.total_credit or v_debit<>v_credit or v_debit<>v_header.total_debit then
    raise exception 'Asiento descuadrado: los débitos y créditos de las líneas deben coincidir con el encabezado.';
  end if;
  return null;
end $$;
drop trigger if exists accounting_journal_header_balance_check on public.accounting_journals;
create constraint trigger accounting_journal_header_balance_check after insert or update on public.accounting_journals
deferrable initially deferred for each row execute function public.assert_accounting_journal_balanced();
drop trigger if exists accounting_journal_lines_balance_check on public.accounting_journal_lines;
create constraint trigger accounting_journal_lines_balance_check after insert or update or delete on public.accounting_journal_lines
deferrable initially deferred for each row execute function public.assert_accounting_journal_balanced();

create or replace function public.record_accounting_inventory_movement(
 p_store_id text,p_product_id text,p_movement_type text,p_quantity numeric,p_unit_cost numeric,
 p_offset_account_id uuid,p_movement_date date,p_reference text,p_notes text
) returns uuid language plpgsql security invoker set search_path=public as $$
declare
 v_uid uuid:=auth.uid(); v_product public.products%rowtype; v_inventory_account uuid; v_offset public.accounting_accounts%rowtype;
 v_journal uuid; v_movement uuid; v_new_stock numeric; v_total numeric;
begin
 if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para cambiar el inventario de esta tienda.'; end if;
 if p_movement_type not in ('purchase','adjustment_in','adjustment_out') then raise exception 'Tipo de movimiento no válido.'; end if;
 if p_quantity is null or p_quantity<=0 or p_quantity<>trunc(p_quantity) or p_unit_cost is null or p_unit_cost<0 then raise exception 'La cantidad debe ser un entero positivo y el costo no puede ser negativo.'; end if;
 if exists(select 1 from public.accounting_period_closures c where c.store_id=p_store_id and coalesce(p_movement_date,current_date) between c.period_start and c.period_end) then raise exception 'El período contable está cerrado.'; end if;
 select * into v_product from public.products where id=p_product_id and store_id=p_store_id and owner_uid=v_uid for update;
 if not found then raise exception 'Producto no encontrado en esta tienda.'; end if;
 select id into v_inventory_account from public.accounting_accounts where store_id=p_store_id and account_code='1200';
 select * into v_offset from public.accounting_accounts where id=p_offset_account_id and store_id=p_store_id and owner_uid=v_uid;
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
 values(p_store_id,v_uid,coalesce(p_movement_date,current_date),case p_movement_type when 'purchase' then 'Compra de inventario: '||v_product.name when 'adjustment_in' then 'Ajuste positivo: '||v_product.name else 'Ajuste negativo: '||v_product.name end,coalesce(p_reference,''),'purchase','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_total,v_total,v_uid,now())
 returning id into v_journal;
 if p_movement_type in ('purchase','adjustment_in') then
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_uid,v_inventory_account,'Entrada de inventario',v_total,0),(v_journal,p_store_id,v_uid,p_offset_account_id,'Contrapartida de inventario',0,v_total);
 else
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_uid,p_offset_account_id,'Salida/merma de inventario',v_total,0),(v_journal,p_store_id,v_uid,v_inventory_account,'Reducción de inventario',0,v_total);
 end if;
 insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,journal_id)
 values(p_store_id,v_uid,p_product_id,p_movement_type,coalesce(p_movement_date,current_date),p_quantity,p_unit_cost,v_total,coalesce(p_reference,''),coalesce(p_notes,''),v_journal)
 returning id into v_movement;
 return v_movement;
end $$;
grant execute on function public.record_accounting_inventory_movement(text,text,text,numeric,numeric,uuid,date,text,text) to authenticated;

create or replace function public.capture_order_item_cost_snapshot()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 select coalesce(cost_price,0) into new.unit_cost_snapshot from public.products
 where id=new.product_id and store_id=new.store_id;
 return new;
end $$;
revoke all on function public.capture_order_item_cost_snapshot() from public,anon,authenticated;
drop trigger if exists order_items_cost_snapshot on public.order_items;
create trigger order_items_cost_snapshot before insert on public.order_items
for each row execute function public.capture_order_item_cost_snapshot();

create or replace function public.post_order_inventory_cost()
returns trigger language plpgsql security definer set search_path=public,private as $$
declare
 v_order public.orders%rowtype; v_quantity numeric; v_cost numeric; v_inventory uuid; v_cogs uuid; v_journal uuid;
begin
 if tg_table_name='orders' then v_order:=new;
 else select * into v_order from public.orders where id=new.order_id and store_id=new.store_id; end if;
 if not found or v_order.status<>'completed' or v_order.status='cancelled' or coalesce(v_order.payment_status,'not_required') not in ('verified','not_required') then return coalesce(new,old); end if;
 if not exists(select 1 from public.stores s where s.id=v_order.store_id and s.owner_uid=v_order.owner_uid) then return coalesce(new,old); end if;
 select coalesce(sum(quantity),0),coalesce(sum(quantity*unit_cost_snapshot),0) into v_quantity,v_cost
 from public.order_items where order_id=v_order.id and store_id=v_order.store_id;
 if v_quantity=0 or v_cost=0 then return coalesce(new,old); end if;
 select id into v_inventory from public.accounting_accounts where store_id=v_order.store_id and account_code='1200';
 select id into v_cogs from public.accounting_accounts where store_id=v_order.store_id and account_code='5000';
 if v_inventory is null or v_cogs is null then return coalesce(new,old); end if;
 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(v_order.store_id,v_order.owner_uid,(v_order.created_at at time zone 'UTC')::date,'Costo de mercancía vendida #'||right(v_order.id,8),v_order.id,'sale',v_order.id||':cogs','posted',coalesce(nullif((select currency from public.accounting_settings where store_id=v_order.store_id),''),'USD'),v_cost,v_cost,v_order.owner_uid,now())
 on conflict(store_id,source_type,source_id) where source_id is not null do nothing returning id into v_journal;
 if v_journal is not null then
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,v_order.store_id,v_order.owner_uid,v_cogs,'Costo de venta',v_cost,0),(v_journal,v_order.store_id,v_order.owner_uid,v_inventory,'Salida de inventario',0,v_cost);
   insert into public.accounting_inventory_movements(store_id,owner_uid,product_id,movement_type,movement_date,quantity,unit_cost,total_cost,reference,notes,source_order_id,journal_id)
   values(v_order.store_id,v_order.owner_uid,'*','sale',(v_order.created_at at time zone 'UTC')::date,v_quantity,v_cost/v_quantity,v_cost,v_order.id,'Costo de artículos vendidos',v_order.id,v_journal)
   on conflict(store_id,movement_type,source_order_id) do nothing;
 end if;
 return coalesce(new,old);
end $$;
revoke all on function public.post_order_inventory_cost() from public,anon,authenticated;
drop trigger if exists orders_accounting_inventory_cost on public.orders;
create trigger orders_accounting_inventory_cost after insert or update of status,payment_status on public.orders
for each row execute function public.post_order_inventory_cost();
drop trigger if exists order_items_accounting_inventory_cost on public.order_items;
create trigger order_items_accounting_inventory_cost after insert on public.order_items
for each row execute function public.post_order_inventory_cost();

create or replace function public.match_accounting_bank_statement_line(p_store_id text,p_statement_line_id uuid,p_journal_line_id uuid)
returns void language plpgsql security invoker set search_path=public as $$
declare v_line public.accounting_bank_statement_lines%rowtype; v_jline public.accounting_journal_lines%rowtype; v_journal public.accounting_journals%rowtype; v_account uuid;
begin
 if not private.owns_store(p_store_id) then raise exception 'No tienes permiso para conciliar esta tienda.'; end if;
 select * into v_line from public.accounting_bank_statement_lines where id=p_statement_line_id and store_id=p_store_id and owner_uid=auth.uid() for update;
 if not found or v_line.matched_journal_line_id is not null then raise exception 'Movimiento bancario no disponible o ya conciliado.'; end if;
 if not exists(select 1 from public.accounting_bank_reconciliations r where r.id=v_line.reconciliation_id and r.store_id=p_store_id and r.status='open') then raise exception 'La conciliación bancaria ya está cerrada.'; end if;
 select * into v_jline from public.accounting_journal_lines where id=p_journal_line_id and store_id=p_store_id and owner_uid=auth.uid();
 if not found then raise exception 'Movimiento contable no encontrado.'; end if;
 select * into v_journal from public.accounting_journals where id=v_jline.journal_id and store_id=p_store_id and status='posted';
 select account_id into v_account from public.accounting_bank_reconciliations where id=v_line.reconciliation_id and store_id=p_store_id;
 if v_journal.id is null or v_account is null or v_jline.account_id<>v_account or v_journal.journal_date<>v_line.transaction_date then raise exception 'La fecha y la cuenta del movimiento no coinciden.'; end if;
 if round(v_jline.debit,2)<>round(v_line.debit,2) or round(v_jline.credit,2)<>round(v_line.credit,2) then raise exception 'El importe del movimiento no coincide.'; end if;
 update public.accounting_bank_statement_lines set matched_journal_line_id=p_journal_line_id,matched_at=now() where id=p_statement_line_id;
end $$;
grant execute on function public.match_accounting_bank_statement_line(text,uuid,uuid) to authenticated;

create or replace function public.complete_accounting_bank_reconciliation(p_store_id text,p_reconciliation_id uuid)
returns void language plpgsql security invoker set search_path=public as $
declare v_rec public.accounting_bank_reconciliations%rowtype; v_unmatched integer; v_calculated numeric(16,2);
begin
 if not private.owns_store(p_store_id) then raise exception 'No tienes permiso para cerrar esta conciliación.'; end if;
 select * into v_rec from public.accounting_bank_reconciliations where id=p_reconciliation_id and store_id=p_store_id and owner_uid=auth.uid() for update;
 if not found or v_rec.status<>'open' then raise exception 'Conciliación no disponible.'; end if;
 select count(*) into v_unmatched from public.accounting_bank_statement_lines where reconciliation_id=v_rec.id and store_id=p_store_id and matched_journal_line_id is null;
 if v_unmatched>0 then raise exception 'Hay movimientos bancarios pendientes de conciliar.'; end if;
 select v_rec.opening_balance+coalesce(sum(debit-credit),0) into v_calculated from public.accounting_bank_statement_lines where reconciliation_id=v_rec.id and store_id=p_store_id;
 if round(v_calculated,2)<>round(v_rec.closing_balance,2) then raise exception 'El saldo final del estado de cuenta no coincide con el saldo calculado (%).',v_calculated; end if;
 update public.accounting_bank_reconciliations set status='completed',completed_at=now() where id=v_rec.id;
end $;
grant execute on function public.complete_accounting_bank_reconciliation(text,uuid) to authenticated;


create or replace function public.close_accounting_period(p_store_id text,p_period_start date,p_period_end date)
returns uuid language plpgsql security invoker set search_path=public as $$
declare v_uid uuid:=auth.uid(); v_re_id uuid; v_income numeric:=0; v_expense numeric:=0; v_total_debit numeric:=0; v_total_credit numeric:=0; v_journal uuid; v_retained uuid; v_currency text;
begin
 if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para cerrar este período.'; end if;
 if p_period_start is null or p_period_end is null or p_period_end<p_period_start then raise exception 'Rango de fechas no válido.'; end if;
 if exists(select 1 from public.accounting_period_closures where store_id=p_store_id and not (p_period_end<period_start or p_period_start>period_end)) then raise exception 'El período se solapa con otro cierre existente.'; end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and journal_date between p_period_start and p_period_end and status='draft') then raise exception 'Hay asientos pendientes de contabilizar.'; end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and journal_date between p_period_start and p_period_end and status='posted' and total_debit<>total_credit) then raise exception 'Hay asientos descuadrados; corrígelos antes del cierre.'; end if;
 select coalesce(sum(l.credit-l.debit),0) into v_income from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id join public.accounting_accounts a on a.id=l.account_id where j.store_id=p_store_id and j.status='posted' and j.journal_date between p_period_start and p_period_end and a.account_type='income';
 select coalesce(sum(l.debit-l.credit),0) into v_expense from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id join public.accounting_accounts a on a.id=l.account_id where j.store_id=p_store_id and j.status='posted' and j.journal_date between p_period_start and p_period_end and a.account_type in ('expense','cost_of_sales');
 v_total_debit:=greatest(v_income,0)+greatest(-v_expense,0);
 v_total_credit:=greatest(v_expense,0)+greatest(-v_income,0);
 if v_total_debit+v_total_credit>0 then
   select id into v_retained from public.accounting_accounts where store_id=p_store_id and account_code='3100';
   if v_retained is null then raise exception 'Falta la cuenta de resultados acumulados.'; end if;
   insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
   values(p_store_id,v_uid,p_period_end,'Cierre de resultados del período',p_period_start||' a '||p_period_end,'adjustment','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),greatest(v_income,v_expense,0),greatest(v_income,v_expense,0),v_uid,now())
   returning id into v_journal;
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   select v_journal,p_store_id,v_uid,a.id,'Cierre de cuenta de resultados',greatest(sum(l.credit-l.debit),0),greatest(sum(l.debit-l.credit),0)
   from public.accounting_journal_lines l join public.accounting_journals j on j.id=l.journal_id join public.accounting_accounts a on a.id=l.account_id
   where j.store_id=p_store_id and j.status='posted' and j.journal_date between p_period_start and p_period_end and a.account_type in ('income','expense','cost_of_sales')
   group by a.id having sum(l.debit-l.credit)<>0;
   -- Balance the net result in retained earnings.
   insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
   values(v_journal,p_store_id,v_uid,v_retained,'Resultado neto del período',greatest(v_income-v_expense,0),greatest(v_expense-v_income,0));
 end if;
 insert into public.accounting_period_closures(store_id,owner_uid,period_start,period_end,closed_by,closing_journal_id)
 values(p_store_id,v_uid,p_period_start,p_period_end,v_uid,v_journal) returning id into v_re_id;
 return v_re_id;
end $$;
grant execute on function public.close_accounting_period(text,date,date) to authenticated;

grant select,insert,update on public.accounting_inventory_movements,public.accounting_bank_reconciliations,public.accounting_bank_statement_lines,public.accounting_period_closures to authenticated;
