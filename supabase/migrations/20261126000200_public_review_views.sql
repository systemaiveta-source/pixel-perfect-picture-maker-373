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
