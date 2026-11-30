drop policy if exists "Customers create temporary links for their own uploaded order proofs" on storage.objects;
create policy "Customers create temporary links for their own uploaded order proofs"
on storage.objects
for select
to anon, authenticated
using (
  bucket_id = 'order-payment-proofs'
  and private.can_upload_order_payment_proof(
    (storage.foldername(name))[1],
    (storage.foldername(name))[2]
  )
  and exists (
    select 1 from public.orders o
    where o.id = (storage.foldername(name))[2]
      and o.store_id = (storage.foldername(name))[1]
      and o.payment_proof_path = objects.name
      and o.payment_status = 'submitted'
  )
);
