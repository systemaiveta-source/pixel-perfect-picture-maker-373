alter table public.orders
  add column if not exists payment_proof_path text not null default '',
  add column if not exists payment_status text not null default 'not_required',
  add column if not exists shipping_method text not null default '',
  add column if not exists shipping_fee numeric not null default 0;

alter table public.orders
  add constraint orders_payment_status_check
    check (payment_status in ('not_required','awaiting_proof','submitted','verified','rejected')),
  add constraint orders_shipping_fee_nonnegative
    check (shipping_fee >= 0);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('order-payment-proofs', 'order-payment-proofs', false, 5242880,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public customers upload proof for their own order" on storage.objects;
create policy "Public customers upload proof for their own order"
on storage.objects for insert to anon, authenticated
with check (
  bucket_id = 'order-payment-proofs'
  and exists (
    select 1 from public.orders o
    where o.id = (storage.foldername(name))[2]
      and o.store_id = (storage.foldername(name))[1]
      and o.payment_method <> ''
      and o.payment_status = 'awaiting_proof'
  )
);

drop policy if exists "Store owners read their order payment proofs" on storage.objects;
create policy "Store owners read their order payment proofs"
on storage.objects for select to authenticated
using (
  bucket_id = 'order-payment-proofs'
  and exists (
    select 1 from public.orders o
    where o.payment_proof_path = name
      and o.owner_uid = (select auth.uid())
  )
);

create or replace function public.attach_public_order_payment_proof(
  p_order_id text,
  p_tracking_code uuid,
  p_storage_path text
) returns boolean
language plpgsql
security definer
set search_path = public, storage, auth
as $function$
declare
  v_order public.orders%rowtype;
  v_required boolean;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found then raise exception 'Pedido no encontrado.'; end if;

  if not exists (
    select 1 from public.order_tracking t
    where t.order_id = p_order_id and t.tracking_code = p_tracking_code
  ) then
    raise exception 'El código de seguimiento no corresponde al pedido.';
  end if;

  select exists (
    select 1
    from public.store_settings ss
    cross join lateral jsonb_array_elements(ss.checkout_payment_methods) m
    where ss.store_id = v_order.store_id
      and ss.checkout_payment_enabled = true
      and coalesce((m->>'enabled')::boolean, false) = true
      and coalesce((m->>'requiresProof')::boolean, false) = true
      and m->>'name' = v_order.payment_method
  ) into v_required;

  if not v_required then raise exception 'Este método no requiere comprobante.'; end if;
  if p_storage_path not like v_order.store_id || '/' || p_order_id || '/%' then
    raise exception 'Ruta de comprobante no válida.';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'order-payment-proofs' and name = p_storage_path
  ) then
    raise exception 'No se encontró el archivo cargado.';
  end if;

  update public.orders
  set payment_proof_path = p_storage_path, payment_status = 'submitted',
      updated_at = now()
  where id = p_order_id;
  return true;
end;
$function$;

revoke all on function public.attach_public_order_payment_proof(text, uuid, text) from public;
grant execute on function public.attach_public_order_payment_proof(text, uuid, text) to anon, authenticated;