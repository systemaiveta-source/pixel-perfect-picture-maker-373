-- Shared live POS cart: one atomic cart per store, synchronized to every authorized POS screen.
create table if not exists public.pos_live_carts (
  store_id text primary key references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  revision bigint not null default 0,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.pos_live_carts enable row level security;
drop policy if exists pos_live_carts_owner_read on public.pos_live_carts;
create policy pos_live_carts_owner_read
on public.pos_live_carts for select to authenticated
using (owner_uid = (select auth.uid()));

grant select on public.pos_live_carts to authenticated;

create or replace function public.pos_get_or_create_live_cart(p_store_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_cart public.pos_live_carts%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para usar el POS.'; end if;
  select owner_uid into v_owner from public.stores where id = p_store_id;
  if v_owner is null or v_owner <> v_uid then raise exception 'No tienes permiso para usar el POS de esta tienda.'; end if;
  insert into public.pos_live_carts(store_id, owner_uid, updated_by)
  values (p_store_id, v_uid, v_uid) on conflict (store_id) do nothing;
  select * into v_cart from public.pos_live_carts where store_id = p_store_id;
  if v_cart.owner_uid <> v_uid then raise exception 'La sesión POS no pertenece a esta cuenta.'; end if;
  return to_jsonb(v_cart);
end;
$$;

create or replace function public.pos_change_live_cart_item(p_store_id text, p_product_id text, p_delta integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_cart public.pos_live_carts%rowtype;
  v_product public.products%rowtype;
  v_items jsonb;
  v_old_qty integer := 0;
  v_new_qty integer;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para usar el POS.'; end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 100 then raise exception 'Cantidad de cambio no válida.'; end if;
  select owner_uid into v_owner from public.stores where id = p_store_id;
  if v_owner is null or v_owner <> v_uid then raise exception 'No tienes permiso para modificar esta factura.'; end if;
  insert into public.pos_live_carts(store_id, owner_uid, updated_by)
  values (p_store_id, v_uid, v_uid) on conflict (store_id) do nothing;
  select * into v_cart from public.pos_live_carts where store_id = p_store_id for update;
  if v_cart.owner_uid <> v_uid then raise exception 'La factura activa no pertenece a esta cuenta.'; end if;
  select * into v_product from public.products where id = p_product_id and store_id = p_store_id and owner_uid = v_uid;
  if not found then raise exception 'El producto no pertenece a esta tienda o ya no está disponible.'; end if;
  select coalesce((item->>'quantity')::integer, 0) into v_old_qty
  from jsonb_array_elements(v_cart.items) item where item->>'product_id' = p_product_id limit 1;
  v_old_qty := coalesce(v_old_qty, 0);
  v_new_qty := greatest(v_old_qty + p_delta, 0);
  if v_product.stock_quantity is not null and v_new_qty > v_product.stock_quantity then
    raise exception 'No hay más unidades disponibles en inventario para: %', v_product.name;
  end if;
  if v_new_qty = 0 then
    select coalesce(jsonb_agg(item), '[]'::jsonb) into v_items
    from jsonb_array_elements(v_cart.items) item where item->>'product_id' <> p_product_id;
  elsif v_old_qty = 0 then
    v_items := v_cart.items || jsonb_build_array(jsonb_build_object('product_id', p_product_id, 'quantity', v_new_qty));
  else
    select coalesce(jsonb_agg(case when item->>'product_id' = p_product_id
      then jsonb_set(item, '{quantity}', to_jsonb(v_new_qty), true) else item end), '[]'::jsonb)
    into v_items from jsonb_array_elements(v_cart.items) item;
  end if;
  update public.pos_live_carts
  set items = v_items, revision = revision + 1, updated_by = v_uid, updated_at = now()
  where store_id = p_store_id returning * into v_cart;
  return to_jsonb(v_cart);
end;
$$;

create or replace function public.pos_clear_live_cart(p_store_id text, p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_cart public.pos_live_carts%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para usar el POS.'; end if;
  select owner_uid into v_owner from public.stores where id = p_store_id;
  if v_owner is null or v_owner <> v_uid then raise exception 'No tienes permiso para limpiar esta factura.'; end if;
  select * into v_cart from public.pos_live_carts where store_id = p_store_id for update;
  if not found then return jsonb_build_object('items', '[]'::jsonb, 'revision', 0); end if;
  if v_cart.revision = p_expected_revision then
    update public.pos_live_carts set items = '[]'::jsonb, revision = revision + 1,
      updated_by = v_uid, updated_at = now()
    where store_id = p_store_id returning * into v_cart;
  end if;
  return to_jsonb(v_cart);
end;
$$;

revoke all on function public.pos_get_or_create_live_cart(text) from public, anon;
revoke all on function public.pos_change_live_cart_item(text,text,integer) from public, anon;
revoke all on function public.pos_clear_live_cart(text,bigint) from public, anon;
grant execute on function public.pos_get_or_create_live_cart(text) to authenticated;
grant execute on function public.pos_change_live_cart_item(text,text,integer) to authenticated;
grant execute on function public.pos_clear_live_cart(text,bigint) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename = 'pos_live_carts') then
    alter publication supabase_realtime add table public.pos_live_carts;
  end if;
end;
$$;