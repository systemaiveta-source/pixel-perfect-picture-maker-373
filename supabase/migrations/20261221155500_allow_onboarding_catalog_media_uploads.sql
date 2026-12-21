-- Allow authenticated users to upload their own onboarding images before a store exists.
-- Subscription receipts already have a dedicated pre-activation path.
drop policy if exists catalog_media_owner_upload on storage.objects;

create policy catalog_media_owner_upload
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'catalog-media'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (
    (storage.foldername(name))[2] in ('subscription-receipts', 'onboarding')
    or exists (
      select 1
      from public.stores s
      where s.owner_uid = (select auth.uid())
        and s.status = 'active'
        and (s.subscription_expires_at is null or s.subscription_expires_at > now())
    )
  )
);
