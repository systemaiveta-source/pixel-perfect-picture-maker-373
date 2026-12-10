-- OBER dispatch reads order_items using the Supabase service_role client.
-- Keep this explicit for fresh environments; RLS remains enabled for client roles.
grant select on table public.order_items to service_role;
