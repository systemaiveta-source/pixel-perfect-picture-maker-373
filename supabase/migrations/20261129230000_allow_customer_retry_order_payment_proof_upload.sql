create or replace function private.can_upload_order_payment_proof(
  p_store_id text,
  p_order_id text
) returns boolean
language sql
stable
security definer
set search_path = public, private, auth
as $function$
  select exists (
    select 1
    from public.orders o
    join public.store_settings ss on ss.store_id = o.store_id
    cross join lateral jsonb_array_elements(ss.checkout_payment_methods) m
    where o.id = p_order_id
      and o.store_id = p_store_id
      and o.payment_status in ('awaiting_proof', 'submitted')
      and ss.checkout_payment_enabled = true
      and coalesce((m->>'enabled')::boolean, false) = true
      and coalesce((m->>'requiresProof')::boolean, false) = true
      and m->>'name' = o.payment_method
  );
$function$;
