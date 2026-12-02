
-- Public clients must use the wrapper that validates and prices restaurant extras.
revoke all on function public.submit_public_order_atomic_base(text,text,uuid,text,jsonb,jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_public_order_atomic_base(text,text,uuid,text,jsonb,jsonb)
  to service_role;
