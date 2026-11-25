-- The tracking page is public and uses the anon key. Signed-in users need no
-- additional SECURITY DEFINER capability through this endpoint.
revoke execute on function public.get_public_order_tracking(uuid) from authenticated;
grant execute on function public.get_public_order_tracking(uuid) to anon;
