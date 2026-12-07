insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('promotion-banners','promotion-banners',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Promotion banners public read" on storage.objects;
create policy "Promotion banners public read" on storage.objects for select to anon,authenticated
using (bucket_id='promotion-banners');

drop policy if exists "Platform admins upload promotion banners" on storage.objects;
create policy "Platform admins upload promotion banners" on storage.objects for insert to authenticated
with check (bucket_id='promotion-banners' and private.is_platform_admin());

drop policy if exists "Platform admins update promotion banners" on storage.objects;
create policy "Platform admins update promotion banners" on storage.objects for update to authenticated
using (bucket_id='promotion-banners' and private.is_platform_admin())
with check (bucket_id='promotion-banners' and private.is_platform_admin());

drop policy if exists "Platform admins delete promotion banners" on storage.objects;
create policy "Platform admins delete promotion banners" on storage.objects for delete to authenticated
using (bucket_id='promotion-banners' and private.is_platform_admin());
