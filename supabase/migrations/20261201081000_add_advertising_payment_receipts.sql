alter table public.advertising_campaigns
  add column if not exists receipt_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('advertising-receipts', 'advertising-receipts', false, 8388608, array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 8388608, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists advertising_receipts_owner_upload on storage.objects;
create policy advertising_receipts_owner_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'advertising-receipts'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists advertising_receipts_owner_read on storage.objects;
create policy advertising_receipts_owner_read
on storage.objects for select to authenticated
using (
  bucket_id = 'advertising-receipts'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or private.is_platform_admin()
  )
);

drop policy if exists advertising_receipts_owner_delete on storage.objects;
create policy advertising_receipts_owner_delete
on storage.objects for delete to authenticated
using (
  bucket_id = 'advertising-receipts'
  and (storage.foldername(name))[1] = auth.uid()::text
);
