-- Expose only public review fields. Order IDs and owner UUIDs stay private.
revoke select on public.product_reviews, public.store_reviews,
  public.product_review_responses, public.store_review_responses
  from anon, authenticated;

create or replace view public.product_reviews_public
with (security_barrier = true)
as
select id, product_id, store_id, rating, comment, created_at
from public.product_reviews;

create or replace view public.store_reviews_public
with (security_barrier = true)
as
select id, store_id, rating, comment, created_at
from public.store_reviews;

create or replace view public.product_review_responses_public
with (security_barrier = true)
as
select review_id, store_id, response, created_at, updated_at
from public.product_review_responses;

create or replace view public.store_review_responses_public
with (security_barrier = true)
as
select review_id, store_id, response, created_at, updated_at
from public.store_review_responses;

grant select on public.product_reviews_public, public.store_reviews_public,
  public.product_review_responses_public, public.store_review_responses_public
  to anon, authenticated;


-- Owner replies are written through a narrowly scoped RPC so public users
-- never need direct mutation privileges on response tables.
revoke insert, update on public.product_review_responses,
  public.store_review_responses from authenticated;

create or replace function public.save_review_response(
  p_review_type text,
  p_review_id uuid,
  p_store_id text,
  p_response text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_owner_uid uuid := (select auth.uid());
  v_response text := left(trim(coalesce(p_response, '')), 1000);
begin
  if v_owner_uid is null then raise exception 'Debes iniciar sesión como propietario de la tienda.'; end if;
  if p_store_id is null or not exists (
    select 1 from public.stores s
    where s.id = p_store_id and s.owner_uid = v_owner_uid
  ) then
    raise exception 'No tienes permiso para responder reseñas de esta tienda.';
  end if;
  if p_review_id is null or char_length(v_response) = 0 then
    raise exception 'Escribe una respuesta antes de guardar.';
  end if;

  if p_review_type = 'product' then
    if not exists (
      select 1 from public.product_reviews r
      where r.id = p_review_id and r.store_id = p_store_id
    ) then
      raise exception 'La reseña de producto no pertenece a esta tienda.';
    end if;
    insert into public.product_review_responses(review_id, store_id, owner_uid, response)
    values (p_review_id, p_store_id, v_owner_uid, v_response)
    on conflict (review_id) do update
      set owner_uid = excluded.owner_uid,
          response = excluded.response,
          updated_at = now()
      where public.product_review_responses.store_id = excluded.store_id;
  elsif p_review_type = 'store' then
    if not exists (
      select 1 from public.store_reviews r
      where r.id = p_review_id and r.store_id = p_store_id
    ) then
      raise exception 'La reseña de tienda no pertenece a esta tienda.';
    end if;
    insert into public.store_review_responses(review_id, store_id, owner_uid, response)
    values (p_review_id, p_store_id, v_owner_uid, v_response)
    on conflict (review_id) do update
      set owner_uid = excluded.owner_uid,
          response = excluded.response,
          updated_at = now()
      where public.store_review_responses.store_id = excluded.store_id;
  else
    raise exception 'Tipo de reseña no válido.';
  end if;
end;
$function$;

revoke all on function public.save_review_response(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.save_review_response(text, uuid, text, text) to authenticated;
