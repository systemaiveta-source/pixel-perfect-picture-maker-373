create table if not exists public.advertising_campaigns (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  placement text not null check (placement in ('category','homepage')),
  category_id text,
  image_path text not null,
  target_url text not null default '',
  duration_unit text not null check (duration_unit in ('day','week','month')),
  duration_count integer not null default 1 check (duration_count between 1 and 12),
  price_usd numeric(10,2) not null check (price_usd >= 0),
  currency text not null default 'USD' check (currency in ('USD','NIO')),
  starts_at timestamptz,
  ends_at timestamptz,
  payment_status text not null default 'pending' check (payment_status in ('pending','verified','rejected')),
  approval_status text not null default 'pending' check (approval_status in ('pending','approved','rejected','paused')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint advertising_category_required check (placement <> 'category' or nullif(category_id,'') is not null)
);

create index if not exists advertising_campaigns_public_idx
  on public.advertising_campaigns (placement, category_id, approval_status, payment_status, starts_at, ends_at);
create index if not exists advertising_campaigns_owner_idx
  on public.advertising_campaigns (owner_uid, created_at desc);

alter table public.advertising_campaigns enable row level security;

drop policy if exists advertising_campaigns_public_active_read on public.advertising_campaigns;
create policy advertising_campaigns_public_active_read
on public.advertising_campaigns for select
using (
  approval_status = 'approved'
  and payment_status = 'verified'
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

drop policy if exists advertising_campaigns_owner_read on public.advertising_campaigns;
create policy advertising_campaigns_owner_read
on public.advertising_campaigns for select to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());

drop policy if exists advertising_campaigns_owner_insert on public.advertising_campaigns;
create policy advertising_campaigns_owner_insert
on public.advertising_campaigns for insert to authenticated
with check (
  owner_uid = auth.uid()
  and exists (
    select 1 from public.stores s
    where s.id = store_id and s.owner_uid = auth.uid()
  )
  and approval_status = 'pending'
  and payment_status = 'pending'
);

drop policy if exists advertising_campaigns_owner_update_pending on public.advertising_campaigns;
create policy advertising_campaigns_owner_update_pending
on public.advertising_campaigns for update to authenticated
using (owner_uid = auth.uid() and approval_status = 'pending')
with check (owner_uid = auth.uid() and approval_status = 'pending');

drop policy if exists advertising_campaigns_admin_all on public.advertising_campaigns;
create policy advertising_campaigns_admin_all
on public.advertising_campaigns for all to authenticated
using (private.is_platform_admin())
with check (private.is_platform_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('advertising-banners', 'advertising-banners', true, 8388608, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 8388608, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists advertising_banners_owner_upload on storage.objects;
create policy advertising_banners_owner_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'advertising-banners'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists advertising_banners_owner_update on storage.objects;
create policy advertising_banners_owner_update
on storage.objects for update to authenticated
using (bucket_id = 'advertising-banners' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'advertising-banners' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists advertising_banners_owner_delete on storage.objects;
create policy advertising_banners_owner_delete
on storage.objects for delete to authenticated
using (bucket_id = 'advertising-banners' and (storage.foldername(name))[1] = auth.uid()::text);
