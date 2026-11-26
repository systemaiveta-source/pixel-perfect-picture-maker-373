-- Run public review views with caller privileges and grant only their safe columns.
create or replace view public.product_reviews_public
with (security_invoker = true, security_barrier = true)
as
select id, product_id, store_id, rating, comment, created_at
from public.product_reviews;

create or replace view public.store_reviews_public
with (security_invoker = true, security_barrier = true)
as
select id, store_id, rating, comment, created_at
from public.store_reviews;

create or replace view public.product_review_responses_public
with (security_invoker = true, security_barrier = true)
as
select review_id, store_id, response, created_at, updated_at
from public.product_review_responses;

create or replace view public.store_review_responses_public
with (security_invoker = true, security_barrier = true)
as
select review_id, store_id, response, created_at, updated_at
from public.store_review_responses;

grant select (id, product_id, store_id, rating, comment, created_at)
  on public.product_reviews to anon, authenticated;
grant select (id, store_id, rating, comment, created_at)
  on public.store_reviews to anon, authenticated;
grant select (review_id, store_id, response, created_at, updated_at)
  on public.product_review_responses to anon, authenticated;
grant select (review_id, store_id, response, created_at, updated_at)
  on public.store_review_responses to anon, authenticated;
