
create or replace function public.sync_order_inventory_reservations()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product record;
  v_current integer;
begin
  if new.status is not distinct from old.status then return new; end if;

  if new.status = 'cancelled' then
    update public.products p
       set stock_quantity = p.stock_quantity + r.quantity,
           stock_status = case
             when p.stock_status = 'out_of_stock' and p.stock_quantity + r.quantity > 0 then 'in_stock'
             else p.stock_status
           end,
           updated_at = now()
      from (
        select product_id, store_id, sum(quantity)::integer as quantity
        from public.inventory_reservations
        where order_id = new.id and store_id = new.store_id and state = 'reserved'
        group by product_id, store_id
      ) r
     where p.id = r.product_id and p.store_id = r.store_id and p.stock_quantity is not null;

    update public.inventory_reservations
       set state = 'released', updated_at = now()
     where order_id = new.id and store_id = new.store_id and state = 'reserved';
    return new;
  end if;

  if old.status = 'cancelled' and new.status <> 'cancelled' then
    if exists (
      select 1 from public.inventory_reservations
      where order_id = new.id and store_id = new.store_id and state = 'legacy_unreconciled'
    ) then
      raise exception 'Este pedido cancelado es anterior al control de reservas. Revisa sus existencias antes de reabrirlo.';
    end if;

    for v_product in
      select product_id, sum(quantity)::integer as quantity
      from public.inventory_reservations
      where order_id = new.id and store_id = new.store_id and state = 'released'
      group by product_id
      order by product_id
    loop
      select stock_quantity into v_current
      from public.products
      where id = v_product.product_id and store_id = new.store_id
        and stock_quantity is not null
      for update;

      if not found or v_current < v_product.quantity then
        raise exception 'Existencias insuficientes para reactivar el pedido (producto %).', v_product.product_id;
      end if;

      update public.products
         set stock_quantity = stock_quantity - v_product.quantity,
             stock_status = case when stock_quantity - v_product.quantity <= 0 then 'out_of_stock' else stock_status end,
             updated_at = now()
       where id = v_product.product_id and store_id = new.store_id;
    end loop;

    update public.inventory_reservations
       set state = 'reserved', updated_at = now()
     where order_id = new.id and store_id = new.store_id and state = 'released';
  end if;

  if new.status = 'completed' then
    update public.inventory_reservations
       set state = 'consumed', updated_at = now()
     where order_id = new.id and store_id = new.store_id and state = 'reserved';
  end if;

  return new;
end;
$$;
