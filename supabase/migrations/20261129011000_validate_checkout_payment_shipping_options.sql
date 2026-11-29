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
set search_path to 'public', 'auth'
as $function$
declare
  v_store public.stores%rowtype;
  v_parent public.stores%rowtype;
  v_agent_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_qty integer;
  v_total numeric := 0;
  v_count integer := 0;
  v_summary text := '';
  v_cover text := '';
  v_payment_method text := '';
  v_shipping_method text := '';
  v_shipping_fee numeric := 0;
  v_requires_proof boolean := false;
  v_payment_enabled boolean := false;
  v_shipping_enabled boolean := false;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or not v_store.published or v_store.status <> 'active' then
    raise exception 'Esta tienda no está disponible.';
  end if;
  if v_store.parent_store_id is not null then
    select * into v_parent from public.stores where id = v_store.parent_store_id;
    if not found or v_store.agent_id is null then raise exception 'Tienda de agente no válida.'; end if;
    if not v_parent.published or v_parent.status <> 'active'
      or (v_parent.subscription_expires_at is not null and v_parent.subscription_expires_at <= now()) then
      raise exception 'La suscripción de la tienda principal no está activa.';
    end if;
    if not exists(select 1 from public.store_agents where id = v_store.agent_id and owner_store_id = v_parent.id and active = true) then
      raise exception 'Este agente está desactivado.';
    end if;
    v_agent_id := v_store.agent_id;
  else
    v_parent := v_store;
    if v_store.subscription_expires_at is not null and v_store.subscription_expires_at <= now() then
      raise exception 'La suscripción de la tienda está vencida.';
    end if;
  end if;

  select coalesce(checkout_payment_enabled,false), coalesce(checkout_shipping_enabled,false)
    into v_payment_enabled, v_shipping_enabled
  from public.store_settings where store_id = v_parent.id;

  if v_payment_enabled then
    v_payment_method := left(coalesce(p_customer->>'paymentMethod',''),100);
    select coalesce((m->>'requiresProof')::boolean,false) into v_requires_proof
    from public.store_settings ss cross join lateral jsonb_array_elements(ss.checkout_payment_methods) m
    where ss.store_id = v_parent.id and coalesce((m->>'enabled')::boolean,false) = true
      and m->>'name' = v_payment_method limit 1;
    if not found or v_payment_method = '' then raise exception 'Selecciona un método de pago válido.'; end if;
  else
    v_payment_method := left(coalesce(p_customer->>'paymentMethod',''),100);
  end if;

  if v_shipping_enabled then
    v_shipping_method := left(coalesce(p_customer->>'shippingMethod',''),100);
    select coalesce((m->>'price')::numeric,0) into v_shipping_fee
    from public.store_settings ss cross join lateral jsonb_array_elements(ss.checkout_shipping_methods) m
    where ss.store_id = v_parent.id and coalesce((m->>'enabled')::boolean,false) = true
      and m->>'name' = v_shipping_method limit 1;
    if not found or v_shipping_method = '' then raise exception 'Selecciona un método de envío válido.'; end if;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'El pedido no contiene productos.'; end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty < 1 or v_qty > 999 then raise exception 'Cantidad no válida.'; end if;
    select * into v_product from public.products where id = v_item->>'productId' and store_id = v_parent.id and is_public = true for update;
    if not found then raise exception 'Uno de los productos ya no está disponible.'; end if;
    if v_product.stock_status = 'out_of_stock' then raise exception 'Producto agotado: %', v_product.name; end if;
    if v_product.stock_quantity is not null and v_product.stock_quantity < v_qty then raise exception 'Existencias insuficientes para: %', v_product.name; end if;
    v_total := v_total + (v_product.price * v_qty);
    v_count := v_count + v_qty;
    if v_cover = '' then v_cover := v_product.image_url; end if;
    v_summary := left(v_summary || case when v_summary = '' then '' else ', ' end || v_product.name || ' x' || v_qty, 900);
    if v_product.stock_quantity is not null then
      update public.products set stock_quantity = stock_quantity - v_qty,
        stock_status = case when stock_quantity - v_qty <= 0 then 'out_of_stock' else stock_status end,
        updated_at = now() where id = v_product.id and store_id = v_parent.id;
    end if;
  end loop;

  v_total := v_total + v_shipping_fee;
  insert into public.orders(
    id, store_id, owner_uid, customer_name, customer_phone, customer_address,
    payment_method, notes, shipping_note, total_amount, currency, items_count,
    status, agent_id, payment_status, shipping_method, shipping_fee
  ) values (
    p_order_id, v_parent.id, v_parent.owner_uid,
    left(coalesce(p_customer->>'name',''),120),
    left(coalesce(p_customer->>'phone',''),40),
    left(coalesce(p_customer->>'address',''),500),
    v_payment_method, left(coalesce(p_customer->>'notes',''),500), '', v_total,
    case when p_currency in ('NIO','USD') then p_currency else 'NIO' end,
    v_count, 'pending', v_agent_id,
    case when v_requires_proof then 'awaiting_proof' else 'not_required' end,
    v_shipping_method, v_shipping_fee
  );

  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_product from public.products where id = v_item->>'productId' and store_id = v_parent.id;
    v_qty := (v_item->>'quantity')::integer;
    insert into public.order_items(id, order_id, store_id, owner_uid, product_id, product_name, product_image_url, variant, quantity, unit_price, subtotal)
    values (gen_random_uuid()::text, p_order_id, v_parent.id, v_parent.owner_uid,
      v_product.id, v_product.name, v_product.image_url,
      left(coalesce(v_item->>'variant','Estándar'),100), v_qty, v_product.price, v_product.price * v_qty);
  end loop;

  insert into public.order_tracking(tracking_code, order_id, store_id, store_name, owner_uid, status, shipping_note, items_summary, cover_image_url, total_amount, currency, items_count)
  values (p_tracking_code, p_order_id, v_parent.id, v_parent.store_name, v_parent.owner_uid, 'pending', '', v_summary, v_cover, v_total,
    case when p_currency in ('NIO','USD') then p_currency else 'NIO' end, v_count);
  update public.stores set orders_count = orders_count + 1, updated_at = now() where id = v_parent.id;
  return p_tracking_code;
end;
$function$;