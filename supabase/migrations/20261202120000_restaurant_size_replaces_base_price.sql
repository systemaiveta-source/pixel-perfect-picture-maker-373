-- A restaurant size is a price variant, not an add-on.
-- The base checkout still validates product price/stock atomically; this wrapper
-- adjusts each order line to the selected size and only adds true extras.

-- Restaurant add-ons: store a server-validated snapshot on each order line.
alter table public.products
  add column if not exists restaurant_extras jsonb not null default '[]'::jsonb;

alter table public.order_items
  add column if not exists selected_extras jsonb not null default '[]'::jsonb,
  add column if not exists extras_amount numeric(12,2) not null default 0;

alter table public.order_items
  add constraint order_items_extras_amount_nonnegative check (extras_amount >= 0);

-- Keep the original atomic checkout as the base operation. The wrapper below
-- runs in the same transaction, so any invalid add-on rolls back the order,
-- inventory deductions, tracking row, and accounting side effects.
alter function public.submit_public_order_atomic(text,text,uuid,text,jsonb,jsonb)
  rename to submit_public_order_atomic_base;

create or replace function public.submit_public_order_atomic(
  p_store_id text,
  p_order_id text,
  p_tracking_code uuid,
  p_currency text,
  p_customer jsonb,
  p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $function$
declare
  v_tracking uuid;
  v_item jsonb;
  v_extra jsonb;
  v_product public.products%rowtype;
  v_order_item_id text;
  v_qty integer;
  v_name text;
  v_price numeric;
  v_extra_total numeric;
  v_selected_base_price numeric;
  v_is_base_override boolean;
  v_is_included boolean;
  v_line_extras jsonb;
  v_order_extras numeric := 0;
  v_line_subtotal numeric;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no contiene productos.';
  end if;

  -- Base function validates store, payment, shipping, stock and base prices.
  v_tracking := public.submit_public_order_atomic_base(
    p_store_id, p_order_id, p_tracking_code, p_currency, p_customer, p_items
  );

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product
      from public.products
     where id = v_item->>'productId'
       and store_id = (select store_id from public.orders where id = p_order_id);

    if not found then
      raise exception 'No se pudo validar un producto del pedido.';
    end if;

    v_line_extras := '[]'::jsonb;
    v_extra_total := 0;
    v_selected_base_price := v_product.price;

    if v_item ? 'selectedExtras' then
      if jsonb_typeof(v_item->'selectedExtras') <> 'array' then
        raise exception 'La selección de extras no es válida.';
      end if;

      for v_extra in select value from jsonb_array_elements(v_item->'selectedExtras')
      loop
        v_name := left(trim(v_extra #>> '{}'), 80);
        if v_name = '' then
          raise exception 'Hay un extra sin nombre.';
        end if;

        -- New option-group selections use stable group/option IDs. The server
        -- resolves names and prices from the product row, never from client values.
        if starts_with(v_extra #>> '{}', 'linked-product-extra::') then
          select name, price into v_name, v_price
            from public.products
           where id::text = substring(v_extra #>> '{}' from length('linked-product-extra::') + 1)
             and store_id = v_product.store_id
             and id <> v_product.id
             and coalesce(stock_status, 'available') <> 'out_of_stock'
           limit 1;
        elsif starts_with(v_extra #>> '{}', 'restaurant-option::') then
          select trim(group_data->>'title') || ' / ' || trim(option_data->>'name'),
                 (option_data->>'price')::numeric,
                 coalesce(group_data->>'priceMode', case when lower(coalesce(group_data->>'id','') || ' ' || coalesce(group_data->>'title','')) ~ '(size|tamaño|tamano|porción|porcion)' then 'replace' else 'add' end) = 'replace',
                 coalesce((option_data->>'included')::boolean, false)
            into v_name, v_price, v_is_base_override, v_is_included
            from jsonb_array_elements(coalesce(nullif(v_product.category_data->>'optionGroups', '')::jsonb, '[]'::jsonb)) as group_data
            cross join lateral jsonb_array_elements(coalesce(group_data->'options', '[]'::jsonb)) as option_data
           where group_data->>'id' = split_part(v_extra #>> '{}', '::', 2)
             and option_data->>'id' = split_part(v_extra #>> '{}', '::', 3)
             and coalesce((option_data->>'available')::boolean, true)
           limit 1;
        else
          -- Backward-compatible legacy extras: Name: 30 or Name: C$30.
          select trim(split_part(option_line, ':', 1)),
                 nullif(regexp_replace(split_part(option_line, ':', 2), '[^0-9.]', '', 'g'), '')::numeric
            into v_name, v_price
            from regexp_split_to_table(
              coalesce(v_product.category_data->>'extras', ''),
              E'[,;\\n]+'
            ) as option_line
           where position(':' in option_line) > 0
             and lower(trim(split_part(option_line, ':', 1))) =
                 lower(trim(v_extra #>> '{}'))
           limit 1;
        end if;

        if not found or v_price is null or v_price < 0 then
          raise exception 'El extra "%" ya no está disponible o no tiene un precio válido.', v_extra #>> '{}';
        end if;

        if starts_with(v_extra #>> '{}', 'restaurant-option::') and coalesce(v_is_base_override, false) then
          v_selected_base_price := case when coalesce(v_is_included, false) then 0 else v_price end;
          v_price := 0;
        elsif starts_with(v_extra #>> '{}', 'restaurant-option::') and coalesce(v_is_included, false) then
          v_price := 0;
        end if;
        v_extra_total := v_extra_total + v_price;
        v_line_extras := v_line_extras || jsonb_build_array(
          jsonb_build_object('name', v_name, 'unitPrice', v_price)
        );
      end loop;
    end if;

    select id, subtotal into v_order_item_id, v_line_subtotal
      from public.order_items
     where order_id = p_order_id
       and product_id = v_product.id
       and variant = left(coalesce(v_item->>'variant','Estándar'),100)
     limit 1
     for update;

    if v_order_item_id is null then
      raise exception 'No se pudo encontrar el detalle del pedido.';
    end if;

    update public.order_items
       set selected_extras = v_line_extras,
           extras_amount = v_extra_total * v_qty,
           subtotal = v_line_subtotal + ((v_selected_base_price - v_product.price + v_extra_total) * v_qty)
     where id = v_order_item_id;

    v_order_extras := v_order_extras + ((v_selected_base_price - v_product.price + v_extra_total) * v_qty);
    v_order_item_id := null;
    v_line_subtotal := null;
  end loop;

  if v_order_extras <> 0 then
    update public.orders
       set total_amount = total_amount + v_order_extras
     where id = p_order_id;

    update public.order_tracking
       set total_amount = total_amount + v_order_extras
     where order_id = p_order_id;
  end if;

  return v_tracking;
end;
$function$;

revoke all on function public.submit_public_order_atomic(text,text,uuid,text,jsonb,jsonb) from public;
grant execute on function public.submit_public_order_atomic(text,text,uuid,text,jsonb,jsonb) to anon, authenticated, service_role;
