-- Verified product and store reviews for completed WhatsShop orders.
-- A tracking UUID is a high-entropy bearer token; no customer account is required.

create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders(id) on delete cascade,
  product_id text not null references public.products(id) on delete restrict,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  unique (order_id, product_id)
);

create index if not exists product_reviews_product_created_idx
  on public.product_reviews (product_id, created_at desc);
create index if not exists product_reviews_store_created_idx
  on public.product_reviews (store_id, created_at desc);

create table if not exists public.store_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique references public.orders(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now()
);

create index if not exists store_reviews_store_created_idx
  on public.store_reviews (store_id, created_at desc);

create table if not exists public.product_review_responses (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null unique references public.product_reviews(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  response text not null check (char_length(response) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.store_review_responses (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null unique references public.store_reviews(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  response text not null check (char_length(response) between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.product_reviews enable row level security;
alter table public.store_reviews enable row level security;
alter table public.product_review_responses enable row level security;
alter table public.store_review_responses enable row level security;

grant select on public.product_reviews, public.store_reviews,
  public.product_review_responses, public.store_review_responses to anon, authenticated;
grant insert, update on public.product_review_responses,
  public.store_review_responses to authenticated;

drop policy if exists product_reviews_public_read on public.product_reviews;
create policy product_reviews_public_read on public.product_reviews
  for select to anon, authenticated using (true);

drop policy if exists store_reviews_public_read on public.store_reviews;
create policy store_reviews_public_read on public.store_reviews
  for select to anon, authenticated using (true);

drop policy if exists product_review_responses_public_read on public.product_review_responses;
create policy product_review_responses_public_read on public.product_review_responses
  for select to anon, authenticated using (true);

drop policy if exists store_review_responses_public_read on public.store_review_responses;
create policy store_review_responses_public_read on public.store_review_responses
  for select to anon, authenticated using (true);

drop policy if exists product_review_responses_owner_insert on public.product_review_responses;
create policy product_review_responses_owner_insert on public.product_review_responses
  for insert to authenticated with check (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
    and exists (select 1 from public.product_reviews r where r.id = review_id and r.store_id = product_review_responses.store_id)
  );

drop policy if exists product_review_responses_owner_update on public.product_review_responses;
create policy product_review_responses_owner_update on public.product_review_responses
  for update to authenticated
  using (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
  )
  with check (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
    and exists (select 1 from public.product_reviews r where r.id = review_id and r.store_id = product_review_responses.store_id)
  );

drop policy if exists store_review_responses_owner_insert on public.store_review_responses;
create policy store_review_responses_owner_insert on public.store_review_responses
  for insert to authenticated with check (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
    and exists (select 1 from public.store_reviews r where r.id = review_id and r.store_id = store_review_responses.store_id)
  );

drop policy if exists store_review_responses_owner_update on public.store_review_responses;
create policy store_review_responses_owner_update on public.store_review_responses
  for update to authenticated
  using (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
  )
  with check (
    owner_uid = (select auth.uid())
    and exists (select 1 from public.stores s where s.id = store_id and s.owner_uid = (select auth.uid()))
    and exists (select 1 from public.store_reviews r where r.id = review_id and r.store_id = store_review_responses.store_id)
  );

create or replace function public.get_order_review_context(p_tracking_code uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_order_id text;
  v_store_id text;
  v_store_name text;
  v_status text;
  v_products jsonb;
  v_already_reviewed boolean;
begin
  select t.order_id, t.store_id, t.store_name, t.status
    into v_order_id, v_store_id, v_store_name, v_status
  from public.order_tracking t
  join public.orders o on o.id = t.order_id and o.store_id = t.store_id
  join public.stores s on s.id = t.store_id and s.published = true and s.status = 'active'
  where t.tracking_code = p_tracking_code
    and t.status = 'completed'
    and o.status = 'completed'
  limit 1;

  if v_order_id is null then
    return jsonb_build_object('eligible', false, 'message', 'La reseña estará disponible cuando el pedido figure como entregado.');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'productId', items.product_id,
    'productName', items.product_name,
    'imageUrl', items.product_image_url
  ) order by items.product_name), '[]'::jsonb)
  into v_products
  from (
    select distinct oi.product_id, oi.product_name, oi.product_image_url
    from public.order_items oi
    where oi.order_id = v_order_id
  ) items;

  select exists(select 1 from public.store_reviews sr where sr.order_id = v_order_id)
    into v_already_reviewed;

  return jsonb_build_object(
    'eligible', true,
    'storeId', v_store_id,
    'storeName', v_store_name,
    'products', v_products,
    'alreadyReviewed', v_already_reviewed
  );
end;
$function$;

create or replace function public.submit_order_reviews(
  p_tracking_code uuid,
  p_store_rating integer,
  p_store_comment text default '',
  p_product_ratings jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order_id text;
  v_store_id text;
  v_owner_uid uuid;
  v_expected_count integer;
  v_submitted_count integer;
  v_unique_count integer;
  v_item jsonb;
  v_product_id text;
  v_rating integer;
  v_comment text;
  v_store_review_id uuid;
  v_product_count integer := 0;
begin
  if p_tracking_code is null then raise exception 'Código de seguimiento requerido.'; end if;
  if p_store_rating is null or p_store_rating < 1 or p_store_rating > 5 then
    raise exception 'La calificación de la tienda debe estar entre 1 y 5.';
  end if;
  if jsonb_typeof(p_product_ratings) <> 'array' then
    raise exception 'Las calificaciones de productos no tienen un formato válido.';
  end if;
  if char_length(coalesce(p_store_comment, '')) > 1000 then
    raise exception 'El comentario de la tienda supera el máximo permitido.';
  end if;

  select t.order_id, t.store_id, t.owner_uid
    into v_order_id, v_store_id, v_owner_uid
  from public.order_tracking t
  join public.orders o on o.id = t.order_id and o.store_id = t.store_id
  join public.stores s on s.id = t.store_id and s.published = true and s.status = 'active'
  where t.tracking_code = p_tracking_code
    and t.status = 'completed'
    and o.status = 'completed'
  for update of t, o;

  if v_order_id is null then
    raise exception 'Solo se pueden calificar pedidos entregados.';
  end if;

  select count(distinct oi.product_id) into v_expected_count
  from public.order_items oi where oi.order_id = v_order_id;

  select count(*), count(distinct value->>'productId')
    into v_submitted_count, v_unique_count
  from jsonb_array_elements(p_product_ratings);

  if v_expected_count = 0 or v_submitted_count <> v_expected_count or v_unique_count <> v_expected_count then
    raise exception 'Debes calificar cada producto del pedido una sola vez.';
  end if;

  if exists(select 1 from public.store_reviews sr where sr.order_id = v_order_id) then
    raise exception 'Este pedido ya fue calificado.';
  end if;

  insert into public.store_reviews(order_id, store_id, owner_uid, rating, comment)
  values (v_order_id, v_store_id, v_owner_uid, p_store_rating::smallint, left(trim(coalesce(p_store_comment, '')), 1000))
  returning id into v_store_review_id;

  for v_item in select value from jsonb_array_elements(p_product_ratings)
  loop
    v_product_id := left(trim(coalesce(v_item->>'productId', '')), 128);
    begin
      v_rating := (v_item->>'rating')::integer;
    exception when others then
      raise exception 'Una calificación de producto no es válida.';
    end;
    v_comment := left(trim(coalesce(v_item->>'comment', '')), 1000);

    if v_product_id = '' or v_rating < 1 or v_rating > 5 then
      raise exception 'Cada producto requiere una calificación entre 1 y 5.';
    end if;

    if not exists (
      select 1 from public.order_items oi
      where oi.order_id = v_order_id and oi.store_id = v_store_id and oi.product_id = v_product_id
    ) then
      raise exception 'El producto no pertenece a este pedido.';
    end if;

    insert into public.product_reviews(order_id, product_id, store_id, owner_uid, rating, comment)
    values (v_order_id, v_product_id, v_store_id, v_owner_uid, v_rating::smallint, v_comment);

    v_product_count := v_product_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'storeReviewId', v_store_review_id, 'productsReviewed', v_product_count);
end;
$function$;

revoke all on function public.get_order_review_context(uuid) from public;
revoke all on function public.submit_order_reviews(uuid, integer, text, jsonb) from public;
grant execute on function public.get_order_review_context(uuid) to anon, authenticated;
grant execute on function public.submit_order_reviews(uuid, integer, text, jsonb) to anon, authenticated;
