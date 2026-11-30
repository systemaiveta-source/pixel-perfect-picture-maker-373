create or replace function private.can_read_order_payment_proof(
  p_store_id text,
  p_order_id text,
  p_storage_path text
) returns boolean
language sql
stable
security definer
set search_path = public, private, auth
as $function$
  select exists (
    select 1
    from public.orders o
    where o.id = p_order_id
      and o.store_id = p_store_id
      and o.payment_proof_path = p_storage_path
      and o.payment_status = 'submitted'
      and private.can_upload_order_payment_proof(o.store_id, o.id)
  );
$function$;

grant execute on function private.can_read_order_payment_proof(text,text,text) to anon, authenticated;

drop policy if exists "Customers create temporary links for their own uploaded order proofs" on storage.objects;
create policy "Customers create temporary links for their own uploaded order proofs"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'order-payment-proofs'
  and private.can_read_order_payment_proof(
    (storage.foldername(name))[1],
    (storage.foldername(name))[2],
    name
  )
);
