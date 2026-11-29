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
      and o.payment_status = 'awaiting_proof'
      and ss.checkout_payment_enabled = true
      and coalesce((m->>'enabled')::boolean, false) = true
      and coalesce((m->>'requiresProof')::boolean, false) = true
      and m->>'name' = o.payment_method
  );
$function$;

revoke all on function private.can_upload_order_payment_proof(text,text) from public;
grant usage on schema private to anon, authenticated;
grant execute on function private.can_upload_order_payment_proof(text,text) to anon, authenticated;

drop policy if exists "Public customers upload proof for their own order" on storage.objects;
create policy "Public customers upload proof for their own order"
on storage.objects for insert to anon, authenticated
with check (
  bucket_id = 'order-payment-proofs'
  and private.can_upload_order_payment_proof(
    (storage.foldername(name))[1],
    (storage.foldername(name))[2]
  )
);