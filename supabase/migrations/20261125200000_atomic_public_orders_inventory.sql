-- WhatsShop: creación de pedidos y descuento de inventario en una sola transacción.
-- stock_quantity NULL conserva el comportamiento anterior (sin control numérico).
create or replace function public.submit_public_order_atomic(
  p_store_id text,
  p_order_id text,
  p_tracking_code uuid,
  p_currency text,
  p_customer jsonb,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_store public.stores%rowtype;
  v_catalog_store_id text;
  v_agent_id uuid;
  v_product public.products%rowtype;
  v_item jsonb;
  v_qty integer;
  v_total numeric := 0;
  v_count integer := 0;
  v_summary text := '';
  v_cover text := '';
  v_tracking_id uuid := gen_random_uuid();
  v_name text;
  v_phone text;
  v_address text;
  v_payment text;
  v_notes text;
  v_variant text;
  v_subtotal numeric;
begin
  if p_currency is null or p_currency not in ('NIO','USD') then
    raise exception 'Moneda no válida';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'El pedido no contiene artículos válidos';
  end if;
  if jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 50 then
    raise exception 'El pedido no contiene artículos válidos';
  end if;

  select * into v_store
  from public.stores
  where id = p_store_id and slug = p_store_id
    and published = true and status = 'active'
    and (subscription_expires_at is null or subscription_expires_at > now())
  for share;
  if not found then raise exception 'La tienda no está disponible'; end if;

  -- Los escaparates de agentes comparten el catálogo y stock de la tienda matriz.
  v_catalog_store_id := coalesce(v_store.parent_store_id, v_store.id);
  v_agent_id := v_store.agent_id;
  if v_store.parent_store_id is not null then
    if not exists (
      select 1 from public.stores p
      where p.id = v_catalog_store_id
        and p.published = true
        and p.status = 'active'
        and (p.subscription_expires_at is null or p.subscription_expires_at > now())
    ) then
      raise exception 'La tienda principal no está disponible';
    end if;
    if v_agent_id is null or not exists (
      select 1 from public.store_agents a
      where a.id = v_agent_id and a.agent_store_id = v_store.id
        and a.owner_store_id = v_catalog_store_id and a.active = true
    ) then
      raise exception 'El agente no está activo';
    end if;
  end if;

  v_name := left(coalesce(nullif(btrim(p_customer->>'name'),''),'Cliente Web'),100);
  v_phone := left(coalesce(btrim(p_customer->>'phone'),''),30);
  v_address := left(coalesce(btrim(p_customer->>'address'),''),240);
  v_payment := left(coalesce(nullif(btrim(p_customer->>'paymentMethod'),''),'Efectivo contra entrega'),60);
  v_notes := left(coalesce(btrim(p_customer->>'notes'),''),400);
  if length(v_phone) < 7 then raise exception 'Ingresa un teléfono válido'; end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty < 1 or v_qty > 999 then raise exception 'Cantidad no válida'; end if;

    select * into v_product
    from public.products
    where id = left(v_item->>'productId',120)
      and store_id = v_catalog_store_id
      and owner_uid = v_store.owner_uid
      and is_public = true
      and stock_status <> 'out_of_stock'
      and (stock_quantity is null or stock_quantity >= v_qty)
    for update;
    if not found then
      raise exception 'Un producto ya no está disponible o no tiene existencias suficientes';
    end if;

    if v_product.stock_quantity is not null then
      update public.products
      set stock_quantity = stock_quantity - v_qty
      where id = v_product.id and store_id = v_catalog_store_id;
    end if;

    v_subtotal := v_product.price * v_qty;
    v_total := v_total + v_subtotal;
    v_count := v_count + v_qty;
    if v_summary <> '' then v_summary := v_summary || ', '; end if;
    v_summary := left(v_summary || v_qty::text || 'x ' || v_product.name,1000);
    if v_cover = '' then v_cover := left(v_product.image_url,500); end if;
  end loop;

  if v_count > 100 then raise exception 'El pedido supera el límite de artículos'; end if;

  insert into public.orders (
    id, store_id, owner_uid, customer_name, customer_phone, customer_address,
    payment_method, notes, shipping_note, total_amount, currency, items_count, status, agent_id
  ) values (
    p_order_id, v_catalog_store_id, v_store.owner_uid, v_name, v_phone, v_address,
    v_payment, v_notes, '', v_total, p_currency, v_count, 'pending', v_agent_id
  );

  -- El pedido padre ya existe; ahora se insertan sus líneas (FK order_id).
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from public.products
    where id = left(v_item->>'productId',120) and store_id = v_catalog_store_id
      and owner_uid = v_store.owner_uid;
    if not found then raise exception 'Producto no encontrado al finalizar el pedido'; end if;
    v_variant := left(coalesce(nullif(btrim(v_item->>'variant'),''),'Estándar'),60);
    v_subtotal := v_product.price * v_qty;
    insert into public.order_items (
      id, order_id, store_id, owner_uid, product_id, product_name,
      product_image_url, variant, quantity, unit_price, subtotal
    ) values (
      gen_random_uuid()::text, p_order_id, v_catalog_store_id, v_store.owner_uid,
      v_product.id, left(v_product.name,120), left(v_product.image_url,500),
      v_variant, v_qty, v_product.price, v_subtotal
    );
  end loop;

  insert into public.order_tracking (
    id, tracking_code, order_id, store_id, store_name, owner_uid, status,
    shipping_note, items_summary, cover_image_url, total_amount, currency, items_count
  ) values (
    v_tracking_id, p_tracking_code, p_order_id, v_catalog_store_id, left(v_store.store_name,80),
    v_store.owner_uid, 'pending', '', v_summary, v_cover, v_total, p_currency, v_count
  );

  update public.stores set orders_count = orders_count + 1 where id = v_catalog_store_id;
  return p_tracking_code;
end;
$$;

revoke all on function public.submit_public_order_atomic(text,text,uuid,text,jsonb,jsonb) from public;
grant execute on function public.submit_public_order_atomic(text,text,uuid,text,jsonb,jsonb) to anon, authenticated;
