insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-verification-documents','store-verification-documents',false,8388608,array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.store_verification_documents (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  document_type text not null check (document_type in ('identity','business_registration','additional')),
  storage_path text not null unique,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_verification_documents_store_status_idx on public.store_verification_documents(store_id,status);
alter table public.store_verification_documents enable row level security;
grant select,insert,update on public.store_verification_documents to authenticated;

drop policy if exists store_verification_documents_owner_read on public.store_verification_documents;
create policy store_verification_documents_owner_read on public.store_verification_documents for select to authenticated
using (owner_uid=(select auth.uid()) or (select private.is_platform_admin()));
drop policy if exists store_verification_documents_owner_insert on public.store_verification_documents;
create policy store_verification_documents_owner_insert on public.store_verification_documents for insert to authenticated
with check (owner_uid=(select auth.uid()) and (storage.foldername(storage_path))[1]=(select auth.uid())::text and exists(select 1 from public.stores s where s.id=store_id and s.owner_uid=(select auth.uid())) and status='pending');
drop policy if exists store_verification_documents_admin_update on public.store_verification_documents;
create policy store_verification_documents_admin_update on public.store_verification_documents for update to authenticated
using ((select private.is_platform_admin())) with check ((select private.is_platform_admin()));

drop policy if exists store_verification_documents_owner_upload on storage.objects;
create policy store_verification_documents_owner_upload on storage.objects for insert to authenticated
with check (bucket_id='store-verification-documents' and (storage.foldername(name))[1]=(select auth.uid())::text);
drop policy if exists store_verification_documents_owner_or_admin_read on storage.objects;
create policy store_verification_documents_owner_or_admin_read on storage.objects for select to authenticated
using (bucket_id='store-verification-documents' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select private.is_platform_admin())));
drop policy if exists store_verification_documents_owner_delete on storage.objects;
create policy store_verification_documents_owner_delete on storage.objects for delete to authenticated
using (bucket_id='store-verification-documents' and (storage.foldername(name))[1]=(select auth.uid())::text);

create or replace function public.validate_subscription_payment_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.request_type='verification' then
    if new.plan<>'free' or not ((new.duration_months=1 and new.amount_usd=8) or (new.duration_months=12 and new.amount_usd=84)) then
      raise exception 'El precio o la duración de la verificación no son válidos.';
    end if;
  elsif not (
    (new.plan='free' and new.duration_months=1 and new.amount_usd=1)
    or (new.plan='pro' and new.duration_months=3 and new.amount_usd=5)
    or (new.plan='business' and new.duration_months=6 and new.amount_usd=10)
    or (new.plan='enterprise' and new.duration_months=12 and new.amount_usd=20)
  ) then
    raise exception 'El precio o la duración del plan no son válidos.';
  end if;
  if new.bank_name<>'LAFISE' or new.bank_account<>'133223229' then
    raise exception 'La cuenta receptora configurada no coincide.';
  end if;
  return new;
end;
$$;

create or replace function private.enforce_store_verification_documents()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_identity_status text;
  v_business_status text;
begin
  if new.is_verified and (not coalesce(old.is_verified,false) or new.verification_expires_at is distinct from old.verification_expires_at) then
    select d.status into v_identity_status from public.store_verification_documents d
    where d.store_id=new.id and d.document_type='identity' order by d.created_at desc,d.id desc limit 1;
    select d.status into v_business_status from public.store_verification_documents d
    where d.store_id=new.id and d.document_type='business_registration' order by d.created_at desc,d.id desc limit 1;
    if v_identity_status is distinct from 'approved' or v_business_status is distinct from 'approved' then
      raise exception 'La tienda requiere identificación y registro comercial aprobados antes de activar o renovar la insignia azul.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_store_verification_documents() from public,anon,authenticated;
drop trigger if exists stores_require_verification_documents on public.stores;
create trigger stores_require_verification_documents before update of is_verified on public.stores
for each row execute function private.enforce_store_verification_documents();
