-- Public logos for the independent WhatsShop business directory.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('local-business-directory-logos','local-business-directory-logos',true,5242880,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists local_business_directory_logo_public_read on storage.objects;
create policy local_business_directory_logo_public_read on storage.objects for select to public using (bucket_id='local-business-directory-logos');
drop policy if exists local_business_directory_logo_agent_upload on storage.objects;
create policy local_business_directory_logo_agent_upload on storage.objects for insert to authenticated with check (bucket_id='local-business-directory-logos' and (public.is_sales_agent() or private.is_platform_admin()));
drop policy if exists local_business_directory_logo_agent_update on storage.objects;
create policy local_business_directory_logo_agent_update on storage.objects for update to authenticated using (bucket_id='local-business-directory-logos' and (public.is_sales_agent() or private.is_platform_admin())) with check (bucket_id='local-business-directory-logos' and (public.is_sales_agent() or private.is_platform_admin()));
drop policy if exists local_business_directory_logo_admin_delete on storage.objects;
create policy local_business_directory_logo_admin_delete on storage.objects for delete to authenticated using (bucket_id='local-business-directory-logos' and private.is_platform_admin());