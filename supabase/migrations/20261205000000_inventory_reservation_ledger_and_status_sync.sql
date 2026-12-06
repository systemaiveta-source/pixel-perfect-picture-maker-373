-- Production migration: inventory reservation ledger and atomic cancellation/reopen handling.
create table if not exists public.inventory_reservations (
  order_item_id text primary key,
  order_id text not null,
  store_id text not null,
  owner_uid uuid not null,
  product_id text not null,
  quantity integer not null check (quantity > 0),
  state text not null check (state in ('reserved','released','consumed','legacy_unreconciled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists inventory_reservations_order_state_idx on public.inventory_reservations(order_id, state);
create index if not exists inventory_reservations_store_product_state_idx on public.inventory_reservations(store_id, product_id, state);
alter table public.inventory_reservations enable row level security;
revoke all on public.inventory_reservations from anon, authenticated;

-- Stock was already deducted at online checkout; backfill only records that fact.
insert into public.inventory_reservations(order_item_id,order_id,store_id,owner_uid,product_id,quantity,state)
select oi.id,oi.order_id,oi.store_id,oi.owner_uid,oi.product_id,oi.quantity,
       case when o.status='cancelled' then 'legacy_unreconciled'
            when o.status='completed' then 'consumed' else 'reserved' end
from public.order_items oi
join public.orders o on o.id=oi.order_id and o.store_id=oi.store_id
join public.products p on p.id=oi.product_id and p.store_id=oi.store_id
where p.stock_quantity is not null
on conflict(order_item_id) do nothing;

create or replace function public.capture_inventory_reservation()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id=new.order_id and store_id=new.store_id;
  if not found then raise exception 'No se encontró el pedido para registrar la reserva.'; end if;
  insert into public.inventory_reservations(order_item_id,order_id,store_id,owner_uid,product_id,quantity,state)
  select new.id,new.order_id,new.store_id,new.owner_uid,new.product_id,new.quantity,
         case when v_order.status='completed' then 'consumed'
              when v_order.status='cancelled' then 'legacy_unreconciled' else 'reserved' end
  from public.products p where p.id=new.product_id and p.store_id=new.store_id and p.stock_quantity is not null
  on conflict(order_item_id) do nothing;
  return new;
end; $$;

drop trigger if exists trg_capture_inventory_reservation on public.order_items;
create trigger trg_capture_inventory_reservation after insert on public.order_items
for each row execute function public.capture_inventory_reservation();

create or replace function public.sync_order_inventory_reservations()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_product record; v_current integer;
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status='cancelled' then
    update public.products p set stock_quantity=p.stock_quantity+r.quantity,
      stock_status=case when p.stock_status='out_of_stock' and p.stock_quantity+r.quantity>0 then 'in_stock' else p.stock_status end,
      updated_at=now()
    from public.inventory_reservations r
    where r.order_id=new.id and r.store_id=new.store_id and r.state='reserved'
      and p.id=r.product_id and p.store_id=r.store_id and p.stock_quantity is not null;
    update public.inventory_reservations set state='released',updated_at=now()
      where order_id=new.id and store_id=new.store_id and state='reserved';
    return new;
  end if;
  if old.status='cancelled' and new.status<>'cancelled' then
    if exists(select 1 from public.inventory_reservations where order_id=new.id and store_id=new.store_id and state='legacy_unreconciled') then
      raise exception 'Este pedido cancelado es anterior al control de reservas. Revisa sus existencias antes de reabrirlo.';
    end if;
    for v_product in
      select product_id,sum(quantity)::integer quantity from public.inventory_reservations
      where order_id=new.id and store_id=new.store_id and state='released'
      group by product_id order by product_id
    loop
      select stock_quantity into v_current from public.products
      where id=v_product.product_id and store_id=new.store_id and stock_quantity is not null for update;
      if not found or v_current<v_product.quantity then
        raise exception 'Existencias insuficientes para reactivar el pedido (producto %).',v_product.product_id;
      end if;
      update public.products set stock_quantity=stock_quantity-v_product.quantity,
        stock_status=case when stock_quantity-v_product.quantity<=0 then 'out_of_stock' else stock_status end,
        updated_at=now() where id=v_product.product_id and store_id=new.store_id;
    end loop;
    update public.inventory_reservations set state='reserved',updated_at=now()
      where order_id=new.id and store_id=new.store_id and state='released';
  end if;
  if new.status='completed' then
    update public.inventory_reservations set state='consumed',updated_at=now()
      where order_id=new.id and store_id=new.store_id and state='reserved';
  end if;
  return new;
end; $$;

drop trigger if exists trg_sync_order_inventory_reservations on public.orders;
create trigger trg_sync_order_inventory_reservations after update of status on public.orders
for each row execute function public.sync_order_inventory_reservations();
