-- Independent national business directory membership.
-- Existing WhatsShop stores remain stores; directory-only businesses never need a store/catalog.
create table if not exists public.business_directory_entries (
  id uuid primary key default gen_random_uuid(),
  store_id text null references public.stores(id) on delete set null,
  business_name text not null default '',
  slug text not null unique,
  category text not null default 'otros',
  description text not null default '',
  logo_url text not null default '',
  phone text not null default '',
  whatsapp_number text not null default '',
  owner_contact_name text not null default '',
  address text not null default '',
  city text not null default '',
  region text not null default '',
  country_code text not null default '+505',
  latitude double precision,
  longitude double precision,
  google_maps_url text not null default '',
  registration_source text not null default 'admin_visit'
    check (registration_source in ('admin_visit','whatsapp_location','manual_address')),
  membership_status text not null default 'pending'
    check (membership_status in ('pending','active','expired','suspended')),
  membership_plan text not null default 'monthly'
    check (membership_plan in ('monthly','annual')),
  membership_started_at timestamptz,
  membership_expires_at timestamptz,
  last_payment_amount_usd numeric(10,2),
  is_published boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_directory_coordinates_pair check (
    (latitude is null and longitude is null) or
    (latitude between -90 and 90 and longitude between -180 and 180)
  )
);

create index if not exists business_directory_public_search_idx
  on public.business_directory_entries (country_code, region, city, category)
  where is_published = true and membership_status = 'active';
create index if not exists business_directory_store_id_idx
  on public.business_directory_entries (store_id) where store_id is not null;
create unique index if not exists business_directory_one_membership_per_store_idx
  on public.business_directory_entries (store_id) where store_id is not null;

create table if not exists public.business_directory_payment_requests (
  id uuid primary key default gen_random_uuid(),
  directory_entry_id uuid not null references public.business_directory_entries(id) on delete cascade,
  plan text not null check (plan in ('monthly','annual')),
  duration_months integer not null check (duration_months in (1,12)),
  amount_usd numeric(10,2) not null check (amount_usd in (5,42)),
  payment_method text not null default '',
  reference_number text not null default '',
  receipt_image_url text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.business_directory_entries enable row level security;
alter table public.business_directory_payment_requests enable row level security;

drop policy if exists business_directory_admin_all on public.business_directory_entries;
create policy business_directory_admin_all on public.business_directory_entries
  for all to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin());

drop policy if exists business_directory_payment_admin_all on public.business_directory_payment_requests;
create policy business_directory_payment_admin_all on public.business_directory_payment_requests
  for all to authenticated
  using (private.is_platform_admin())
  with check (private.is_platform_admin());

grant select, insert, update, delete on public.business_directory_entries to authenticated;
grant select, insert, update, delete on public.business_directory_payment_requests to authenticated;
grant all on public.business_directory_entries to service_role;
grant all on public.business_directory_payment_requests to service_role;

create or replace function public.set_business_directory_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists business_directory_updated_at on public.business_directory_entries;
create trigger business_directory_updated_at
before update on public.business_directory_entries
for each row execute function public.set_business_directory_updated_at();

-- Public logos are uploaded only by platform administrators.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('business-directory-logos', 'business-directory-logos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists business_directory_logos_admin_upload on storage.objects;
create policy business_directory_logos_admin_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'business-directory-logos' and private.is_platform_admin());

drop policy if exists business_directory_logos_public_read on storage.objects;
create policy business_directory_logos_public_read on storage.objects
  for select to public
  using (bucket_id = 'business-directory-logos');

drop policy if exists business_directory_logos_admin_update on storage.objects;
create policy business_directory_logos_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'business-directory-logos' and private.is_platform_admin())
  with check (bucket_id = 'business-directory-logos' and private.is_platform_admin());

drop policy if exists business_directory_logos_admin_delete on storage.objects;
create policy business_directory_logos_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'business-directory-logos' and private.is_platform_admin());

alter table public.business_directory_entries
  drop constraint if exists business_directory_entries_business_name_check;
alter table public.business_directory_entries
  add constraint business_directory_business_name_required_for_standalone
  check (store_id is not null or char_length(trim(business_name)) between 2 and 120);
