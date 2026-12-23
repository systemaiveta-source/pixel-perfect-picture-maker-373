-- Independent public business directory for WhatsShop.
-- This schema is intentionally separate from stores and the legacy Ober-linked directory.
create table if not exists public.local_business_listings (
  id uuid primary key default gen_random_uuid(),
  business_name text not null check (char_length(trim(business_name)) between 2 and 120),
  slug text not null unique,
  category text not null default 'otros',
  description text not null default '',
  logo_url text not null default '',
  phone text not null default '',
  whatsapp_number text not null default '',
  address text not null,
  city text not null,
  region text not null default '',
  country_code text not null default '+505',
  latitude double precision,
  longitude double precision,
  google_maps_url text not null default '',
  membership_status text not null default 'active' check (membership_status in ('active','expired','suspended')),
  membership_started_at timestamptz not null default now(),
  membership_expires_at timestamptz not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint local_business_coordinates_pair check (
    (latitude is null and longitude is null) or
    (latitude between -90 and 90 and longitude between -180 and 180)
  )
);
create index if not exists local_business_public_search_idx on public.local_business_listings (city, region, category, business_name) where membership_status = 'active';
create table if not exists public.local_business_directory_payments (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.local_business_listings(id) on delete restrict,
  sales_agent_id uuid not null references public.sales_agents(id) on delete restrict,
  amount_nio numeric(10,2) not null check (amount_nio = 100),
  payment_method text not null default 'cash' check (payment_method = 'cash'),
  received_at timestamptz not null default now(),
  membership_starts_at timestamptz not null,
  membership_expires_at timestamptz not null,
  recorded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists local_business_payments_listing_idx on public.local_business_directory_payments (listing_id, created_at desc);
create index if not exists local_business_payments_agent_idx on public.local_business_directory_payments (sales_agent_id, created_at desc);
alter table public.local_business_listings enable row level security;
alter table public.local_business_directory_payments enable row level security;
drop policy if exists local_business_public_active_read on public.local_business_listings;
create policy local_business_public_active_read on public.local_business_listings for select to anon, authenticated using (membership_status = 'active' and membership_expires_at > now());
drop policy if exists local_business_agent_read_own on public.local_business_listings;
create policy local_business_agent_read_own on public.local_business_listings for select to authenticated using (created_by = (select auth.uid()) or private.is_platform_admin());
drop policy if exists local_business_admin_manage on public.local_business_listings;
create policy local_business_admin_manage on public.local_business_listings for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
drop policy if exists local_business_payments_agent_read_own on public.local_business_directory_payments;
create policy local_business_payments_agent_read_own on public.local_business_directory_payments for select to authenticated using (recorded_by = (select auth.uid()) or private.is_platform_admin());
drop policy if exists local_business_payments_admin_manage on public.local_business_directory_payments;
create policy local_business_payments_admin_manage on public.local_business_directory_payments for all to authenticated using (private.is_platform_admin()) with check (private.is_platform_admin());
grant select on public.local_business_listings to anon, authenticated;
grant select, insert, update, delete on public.local_business_listings to authenticated;
grant select on public.local_business_directory_payments to authenticated;
grant all on public.local_business_listings to service_role;
grant all on public.local_business_directory_payments to service_role;
create or replace function public.register_local_business_directory_listing(
  p_business_name text, p_category text, p_description text, p_logo_url text,
  p_phone text, p_whatsapp_number text, p_address text, p_city text, p_region text,
  p_latitude double precision, p_longitude double precision, p_google_maps_url text,
  p_amount_nio numeric default 100
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid(); v_agent_id uuid; v_listing_id uuid; v_slug text; v_base text;
  v_start timestamptz := now(); v_expiry timestamptz := now() + interval '1 year';
begin
  if v_uid is null or not coalesce(public.is_sales_agent(), false) then
    raise exception 'Solo los ejecutivos activos pueden registrar comercios.' using errcode = '42501';
  end if;
  if p_amount_nio is distinct from 100 then raise exception 'El pago de afiliación debe ser exactamente C$100 en efectivo.'; end if;
  if char_length(trim(coalesce(p_business_name,''))) not between 2 and 120 or char_length(trim(coalesce(p_address,''))) < 3 or char_length(trim(coalesce(p_city,''))) < 2 then
    raise exception 'Nombre, dirección exacta y ciudad son obligatorios.';
  end if;
  if (p_latitude is null) <> (p_longitude is null) or (p_latitude is not null and (p_latitude < -90 or p_latitude > 90)) or (p_longitude is not null and (p_longitude < -180 or p_longitude > 180)) then
    raise exception 'Las coordenadas GPS no son válidas.';
  end if;
  select id into v_agent_id from public.sales_agents where user_id = v_uid and status = 'active' limit 1;
  if v_agent_id is null then raise exception 'No se encontró un perfil de ejecutivo activo.' using errcode = '42501'; end if;
  v_base := trim(both '-' from regexp_replace(lower(trim(p_business_name)), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'comercio'; end if;
  v_slug := left(v_base, 70) || '-' || substr(gen_random_uuid()::text, 1, 8);
  insert into public.local_business_listings (business_name,slug,category,description,logo_url,phone,whatsapp_number,address,city,region,latitude,longitude,google_maps_url,membership_status,membership_started_at,membership_expires_at,created_by)
  values (trim(p_business_name),v_slug,coalesce(nullif(trim(p_category),''),'otros'),coalesce(p_description,''),coalesce(p_logo_url,''),coalesce(p_phone,''),coalesce(p_whatsapp_number,''),trim(p_address),trim(p_city),coalesce(p_region,''),p_latitude,p_longitude,coalesce(p_google_maps_url,''),'active',v_start,v_expiry,v_uid)
  returning id into v_listing_id;
  insert into public.local_business_directory_payments (listing_id,sales_agent_id,amount_nio,payment_method,received_at,membership_starts_at,membership_expires_at,recorded_by)
  values (v_listing_id,v_agent_id,100,'cash',v_start,v_start,v_expiry,v_uid);
  return jsonb_build_object('listing_id',v_listing_id,'slug',v_slug,'membership_started_at',v_start,'membership_expires_at',v_expiry,'amount_nio',100,'payment_method','cash');
end;
$$;
revoke all on function public.register_local_business_directory_listing(text,text,text,text,text,text,text,text,text,double precision,double precision,text,numeric) from public, anon;
grant execute on function public.register_local_business_directory_listing(text,text,text,text,text,text,text,text,text,double precision,double precision,text,numeric) to authenticated;
