alter table public.accounting_journals drop constraint if exists accounting_journals_source_type_check;
alter table public.accounting_journals add constraint accounting_journals_source_type_check
check (source_type = any (array['manual','expense','sale','purchase','invoice','payment','adjustment','reversal','transfer']));

alter table public.accounting_inventory_movements drop constraint if exists accounting_inventory_movements_movement_type_check;
alter table public.accounting_inventory_movements add constraint accounting_inventory_movements_movement_type_check
check (movement_type = any (array['purchase','adjustment_in','adjustment_out','sale','transfer_in','transfer_out']));

create table if not exists public.business_branch_inventory_transfers (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.business_branch_groups(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  source_branch_id uuid not null references public.business_branches(id) on delete restrict,
  destination_branch_id uuid not null references public.business_branches(id) on delete restrict,
  primary_product_id text not null,
  quantity integer not null check (quantity>0),
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  notes text not null default '',
  requested_by uuid not null references auth.users(id),
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source_branch_id<>destination_branch_id)
);
create index if not exists branch_inventory_transfers_group_idx on public.business_branch_inventory_transfers(group_id,created_at desc);
create index if not exists branch_inventory_transfers_status_idx on public.business_branch_inventory_transfers(status,created_at desc);
alter table public.business_branch_inventory_transfers enable row level security;

drop policy if exists "branch_inventory_transfer_owner_read" on public.business_branch_inventory_transfers;
create policy "branch_inventory_transfer_owner_read" on public.business_branch_inventory_transfers
for select to authenticated using (
  owner_uid=(select auth.uid()) or (select private.is_platform_admin())
);
grant select on public.business_branch_inventory_transfers to authenticated;

create or replace function public.request_business_branch_inventory_transfer(
  p_source_branch_id uuid,
  p_destination_branch_id uuid,
  p_primary_product_id text,
  p_quantity integer,
  p_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_source public.business_branches%rowtype;
  v_destination public.business_branches%rowtype;
  v_source_product public.products%rowtype;
  v_destination_product public.products%rowtype;
  v_transfer_id uuid;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if p_quantity is null or p_quantity<=0 then raise exception 'La cantidad debe ser mayor que cero.'; end if;
  if coalesce(trim(p_primary_product_id),'')='' then raise exception 'Selecciona un producto.'; end if;
  select * into v_source from public.business_branches where id=p_source_branch_id for update;
  select * into v_destination from public.business_branches where id=p_destination_branch_id for update;
  if v_source.id is null or v_destination.id is null then raise exception 'Sucursal de origen o destino no encontrada.'; end if;
  if v_source.group_id<>v_destination.group_id or v_source.owner_uid<>v_destination.owner_uid then raise exception 'Las sucursales no pertenecen a la misma empresa.'; end if;
  if v_source.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false) then raise exception 'No tienes permiso para esta empresa.' using errcode='42501'; end if;
  if v_source.status<>'active' or v_destination.status<>'active' then raise exception 'Ambas sucursales deben estar activas.'; end if;
  if v_source.id=v_destination.id then raise exception 'Selecciona dos sucursales diferentes.'; end if;

  if v_source.is_primary then
    select * into v_source_product from public.products where store_id=v_source.branch_store_id and id=p_primary_product_id for update;
  else
    select * into v_source_product from public.products where store_id=v_source.branch_store_id and primary_product_id=p_primary_product_id for update;
  end if;
  if v_destination.is_primary then
    select * into v_destination_product from public.products where store_id=v_destination.branch_store_id and id=p_primary_product_id for update;
  else
    select * into v_destination_product from public.products where store_id=v_destination.branch_store_id and primary_product_id=p_primary_product_id for update;
  end if;
  if v_source_product.id is null or v_destination_product.id is null then raise exception 'El producto no está disponible en ambas sucursales.'; end if;
  if v_source_product.stock_quantity is null or v_destination_product.stock_quantity is null then raise exception 'Este producto no tiene control de existencias en ambas sucursales.'; end if;
  if v_source_product.stock_quantity<p_quantity then raise exception 'La sucursal de origen no tiene existencias suficientes.'; end if;
  if exists(select 1 from public.business_branch_inventory_transfers where group_id=v_source.group_id and status='pending' and source_branch_id=v_source.id and primary_product_id=p_primary_product_id and quantity>0) then
    raise exception 'Ya existe una transferencia pendiente de este producto desde esta sucursal.';
  end if;
  insert into public.business_branch_inventory_transfers(
    group_id,owner_uid,source_branch_id,destination_branch_id,primary_product_id,quantity,status,notes,requested_by
  ) values (
    v_source.group_id,v_source.owner_uid,v_source.id,v_destination.id,p_primary_product_id,p_quantity,'pending',
    left(coalesce(trim(p_notes),''),500),v_uid
  ) returning id into v_transfer_id;
  return v_transfer_id;
end;
$function$;

create or replace function public.review_business_branch_inventory_transfer(
  p_transfer_id uuid,
  p_decision text,
  p_notes text default ''
)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_uid uuid:=auth.uid();
  v_transfer public.business_branch_inventory_transfers%rowtype;
  v_source_branch public.business_branches%rowtype;
  v_destination_branch public.business_branches%rowtype;
  v_source_product public.products%rowtype;
  v_destination_product public.products%rowtype;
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
$function$;

revoke all on function public.request_business_branch_inventory_transfer(uuid,uuid,text,integer,text) from public,anon;
grant execute on function public.request_business_branch_inventory_transfer(uuid,uuid,text,integer,text) to authenticated;
revoke all on function public.review_business_branch_inventory_transfer(uuid,text,text) from public,anon;
grant execute on function public.review_business_branch_inventory_transfer(uuid,text,text) to authenticated;
