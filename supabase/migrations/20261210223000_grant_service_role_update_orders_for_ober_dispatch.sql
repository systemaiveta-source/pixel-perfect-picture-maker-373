-- The OBER partner dispatch function persists the external delivery reference
-- and quote on the originating WhatsShop order using service_role.
grant update on table public.orders to service_role;
