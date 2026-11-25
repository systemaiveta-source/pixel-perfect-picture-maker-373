-- Catálogo Studio WhatsApp: base segura para Supabase
-- Aplicar en Supabase SQL Editor después de crear el proyecto.
-- Esta migración crea el esquema y las políticas; no importa datos de Firebase.

create extension if not exists pgcrypto;

create schema if not exists private;

create table if not exists public.profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  owner_name text not null check (char_length(owner_name) between 2 and 100),
  country_code text not null default '+505' check (country_code ~ '^\+[0-9]{1,4}$'),
  whatsapp_number text not null check (char_length(whatsapp_number) between 7 and 25),
  whatsapp_verified boolean not null default false,
  plan text not null default 'free' check (plan in ('free','pro','business')),
  status text not null default 'active' check (status in ('active','suspended')),
  storage_used_bytes bigint not null default 0 check (storage_used_bytes >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('admin')),
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

create or replace function private.is_platform_admin()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = 'admin'
  );
$$;

grant usage on schema private to anon, authenticated;
revoke all on function private.is_platform_admin() from public;
grant execute on function private.is_platform_admin() to anon, authenticated;

create table if not exists public.stores (
  id text primary key check (id ~ '^[a-z0-9-]{3,60}$'),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  store_name text not null check (char_length(store_name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,60}$'),
  country_code text not null default '+505',
  whatsapp_number text not null check (char_length(whatsapp_number) between 7 and 25),
  tagline text not null default '' check (char_length(tagline) <= 240),
  logo_url text not null default '',
  published boolean not null default false,
  status text not null default 'active' check (status in ('active','pending_approval','suspended')),
  plan text not null default 'free' check (plan in ('free','pro','business')),
  products_count integer not null default 0 check (products_count >= 0),
  orders_count integer not null default 0 check (orders_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stores_id_matches_slug check (id = slug)
);

create or replace function private.owns_store(p_store_id text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.stores
    where id = p_store_id and owner_uid = auth.uid()
  );
$$;

create or replace function private.store_is_public(p_store_id text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.stores
    where id = p_store_id and status = 'active' and published = true
  );
$$;

revoke all on function private.owns_store(text) from public;
grant execute on function private.owns_store(text) to anon, authenticated;
revoke all on function private.store_is_public(text) from public;
grant execute on function private.store_is_public(text) to anon, authenticated;

create table if not exists public.store_settings (
  store_id text primary key references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  is_public boolean not null default true,
  story_title text not null default '',
  story_body text not null default '',
  location_line text not null default '',
  hours_line text not null default '',
  currency text not null default 'NIO' check (currency in ('NIO','USD')),
  show_prices boolean not null default true,
  show_out_of_stock boolean not null default false,
  show_sku boolean not null default false,
  delivery_note text not null default '',
  order_greeting text not null default '',
  hero_image_url text not null default '',
  hero_cta_label text not null default 'Ver catálogo',
  theme_preset text not null default 'ivory-botanical',
  custom_accent text not null default '',
  font_pairing text not null default 'modern-sans',
  hero_layout text not null default 'split',
  grid_columns smallint not null default 2 check (grid_columns between 1 and 4),
  image_ratio text not null default '1:1' check (image_ratio in ('4:3','1:1')),
  card_radius text not null default 'rounded',
  announcement_text text not null default '',
  show_announcement boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.categories (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  is_public boolean not null default true,
  name text not null check (char_length(name) between 1 and 100),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, id)
);

create table if not exists public.products (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  is_public boolean not null default true,
  name text not null check (char_length(name) between 1 and 160),
  category text not null default '',
  price numeric(12,2) not null default 0 check (price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= 0),
  description text not null default '',
  image_url text not null default '',
  gallery_urls jsonb not null default '[]'::jsonb check (jsonb_typeof(gallery_urls) = 'array'),
  variants jsonb not null default '[]'::jsonb check (jsonb_typeof(variants) = 'array'),
  sku text not null default '',
  stock_status text not null default 'in_stock',
  featured boolean not null default false,
  consultations_count integer not null default 0 check (consultations_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, id)
);

create table if not exists public.orders (
  id text primary key,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_phone text not null check (char_length(customer_phone) between 5 and 30),
  customer_address text not null default '',
  payment_method text not null default '',
  notes text not null default '',
  shipping_note text not null default '',
  total_amount numeric(12,2) not null default 0 check (total_amount >= 0),
  currency text not null default 'NIO' check (currency in ('NIO','USD')),
  items_count integer not null default 0 check (items_count >= 0),
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id text primary key,
  order_id text not null references public.orders(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  product_id text not null default '',
  product_name text not null,
  product_image_url text not null default '',
  variant text not null default '',
  quantity integer not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.order_tracking (
  id uuid primary key default gen_random_uuid(),
  tracking_code uuid not null unique default gen_random_uuid(),
  order_id text not null references public.orders(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  store_name text not null,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  shipping_note text not null default '',
  items_summary text not null default '',
  cover_image_url text not null default '',
  total_amount numeric(12,2) not null default 0,
  currency text not null default 'NIO',
  items_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_uid uuid references auth.users(id) on delete set null,
  actor_email text not null default '',
  action text not null check (char_length(action) <= 80),
  target_type text not null default '' check (char_length(target_type) <= 40),
  target_id text not null default '' check (char_length(target_id) <= 128),
  details text not null default '' check (char_length(details) <= 400),
  created_at timestamptz not null default now()
);

create table if not exists public.platform_settings (
  id text primary key default 'default' check (id = 'default'),
  free_max_products integer not null default 20,
  free_max_storage_mb integer not null default 100,
  pro_max_products integer not null default 200,
  pro_max_storage_mb integer not null default 1024,
  business_max_products integer not null default 1000,
  business_max_storage_mb integer not null default 5120,
  updated_at timestamptz not null default now()
);

create table if not exists public.consultations (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  product_id text not null default '',
  product_name text not null default '',
  source text not null default 'storefront',
  created_at timestamptz not null default now()
);

create table if not exists public.payment_requests (
  id uuid primary key default gen_random_uuid(),
  uid uuid not null references auth.users(id) on delete cascade,
  owner_name text not null,
  owner_email text not null,
  whatsapp_number text not null,
  store_id text not null references public.stores(id) on delete cascade,
  store_name text not null,
  plan text not null check (plan in ('pro','business')),
  amount_usd numeric(12,2) not null check (amount_usd >= 0),
  bank_name text not null default '',
  bank_account text not null default '',
  reference_number text not null default '',
  receipt_image_url text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stores_owner_uid_idx on public.stores(owner_uid);
create index if not exists stores_public_idx on public.stores(status, published);
create index if not exists products_store_public_idx on public.products(store_id, is_public);
create index if not exists categories_store_idx on public.categories(store_id, sort_order);
create index if not exists orders_owner_created_idx on public.orders(owner_uid, created_at desc);
create index if not exists order_items_order_idx on public.order_items(order_id);
create index if not exists order_tracking_code_idx on public.order_tracking(tracking_code);
create index if not exists consultations_store_created_idx on public.consultations(store_id, created_at desc);
create index if not exists payment_requests_uid_idx on public.payment_requests(uid, created_at desc);

create or replace function public.set_updated_at()
returns trigger language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.protect_profile_and_store_fields()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_platform_admin() then
    if tg_table_name = 'profiles' then
      if new.uid is distinct from old.uid
        or new.plan is distinct from old.plan
        or new.status is distinct from old.status
        or new.storage_used_bytes is distinct from old.storage_used_bytes then
        raise exception 'No tienes permiso para modificar campos protegidos del perfil';
      end if;
    elsif tg_table_name = 'stores' then
      if new.owner_uid is distinct from old.owner_uid
        or new.plan is distinct from old.plan
        or new.status is distinct from old.status then
        raise exception 'No tienes permiso para modificar campos protegidos de la tienda';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_fields before update on public.profiles
for each row execute function public.protect_profile_and_store_fields();
create trigger stores_protect_fields before update on public.stores
for each row execute function public.protect_profile_and_store_fields();

do $$
declare t text;
begin
  foreach t in array array['profiles','stores','store_settings','categories','products','orders','order_tracking','platform_settings','payment_requests']
  loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.stores enable row level security;
alter table public.store_settings enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_tracking enable row level security;
alter table public.activity_logs enable row level security;
alter table public.platform_settings enable row level security;
alter table public.consultations enable row level security;
alter table public.payment_requests enable row level security;

create policy profiles_read_self_or_admin on public.profiles for select to authenticated
using (uid = auth.uid() or private.is_platform_admin());
create policy profiles_insert_self_free on public.profiles for insert to authenticated
with check (uid = auth.uid() and plan = 'free' and status = 'active');
create policy profiles_update_self on public.profiles for update to authenticated
using (uid = auth.uid() or private.is_platform_admin())
with check (uid = auth.uid() or private.is_platform_admin());

create policy user_roles_read_self_or_admin on public.user_roles for select to authenticated
using (user_id = auth.uid() or private.is_platform_admin());
-- No client INSERT/UPDATE/DELETE policy for user_roles. Grant admin role only in SQL Editor.

create policy stores_read_public_or_owner on public.stores for select
using ((status = 'active' and published = true) or owner_uid = auth.uid() or private.is_platform_admin());
create policy stores_insert_own_free on public.stores for insert to authenticated
with check (owner_uid = auth.uid() and plan = 'free' and status in ('active','pending_approval'));
create policy stores_update_owner_or_admin on public.stores for update to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin())
with check (owner_uid = auth.uid() or private.is_platform_admin());
create policy stores_delete_owner_or_admin on public.stores for delete to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());

create policy store_settings_read_public_or_owner on public.store_settings for select
using ((is_public and private.store_is_public(store_id)) or owner_uid = auth.uid() or private.is_platform_admin());
create policy store_settings_insert_owner on public.store_settings for insert to authenticated
with check (owner_uid = auth.uid() and private.owns_store(store_id));
create policy store_settings_update_owner on public.store_settings for update to authenticated
using (owner_uid = auth.uid() and private.owns_store(store_id) or private.is_platform_admin())
with check (owner_uid = auth.uid() and private.owns_store(store_id) or private.is_platform_admin());
create policy store_settings_delete_owner on public.store_settings for delete to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin());

create policy categories_read_public_or_owner on public.categories for select
using ((is_public and private.store_is_public(store_id)) or owner_uid = auth.uid() or private.is_platform_admin());
create policy categories_insert_owner on public.categories for insert to authenticated
with check (owner_uid = auth.uid() and private.owns_store(store_id));
create policy categories_update_owner on public.categories for update to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin())
with check ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin());
create policy categories_delete_owner on public.categories for delete to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin());

create policy products_read_public_or_owner on public.products for select
using ((is_public and private.store_is_public(store_id)) or owner_uid = auth.uid() or private.is_platform_admin());
create policy products_insert_owner on public.products for insert to authenticated
with check (owner_uid = auth.uid() and private.owns_store(store_id));
create policy products_update_owner on public.products for update to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin())
with check ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin());
create policy products_delete_owner on public.products for delete to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin());

create policy orders_read_owner_or_admin on public.orders for select to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());
create policy orders_insert_owner on public.orders for insert to authenticated
with check (owner_uid = auth.uid() and private.owns_store(store_id));
create policy orders_update_owner_nonterminal on public.orders for update to authenticated
using ((owner_uid = auth.uid() and status not in ('completed','cancelled')) or private.is_platform_admin())
with check (owner_uid = auth.uid() or private.is_platform_admin());
create policy orders_delete_admin_only on public.orders for delete to authenticated
using (private.is_platform_admin());

create policy order_items_read_owner_or_admin on public.order_items for select to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());
create policy order_items_insert_owner on public.order_items for insert to authenticated
with check (owner_uid = auth.uid() and exists (
  select 1 from public.orders o where o.id = order_id and o.owner_uid = auth.uid() and o.store_id = order_items.store_id
));
create policy order_items_update_owner on public.order_items for update to authenticated
using ((owner_uid = auth.uid() and exists (
  select 1 from public.orders o where o.id = order_id and o.owner_uid = auth.uid() and o.status not in ('completed','cancelled')
)) or private.is_platform_admin())
with check (owner_uid = auth.uid() or private.is_platform_admin());
create policy order_items_delete_owner on public.order_items for delete to authenticated
using ((owner_uid = auth.uid() and exists (
  select 1 from public.orders o where o.id = order_id and o.owner_uid = auth.uid() and o.status not in ('completed','cancelled')
)) or private.is_platform_admin());

create policy order_tracking_read_owner_or_admin on public.order_tracking for select to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());
create policy order_tracking_insert_owner on public.order_tracking for insert to authenticated
with check (owner_uid = auth.uid() and private.owns_store(store_id));
create policy order_tracking_update_owner on public.order_tracking for update to authenticated
using ((owner_uid = auth.uid() and private.owns_store(store_id)) or private.is_platform_admin())
with check (owner_uid = auth.uid() or private.is_platform_admin());

create policy activity_logs_read_admin on public.activity_logs for select to authenticated
using (private.is_platform_admin());
create policy activity_logs_insert_self on public.activity_logs for insert to authenticated
with check (actor_uid = auth.uid() or private.is_platform_admin());
-- Audit records cannot be updated or deleted by application clients.

create policy platform_settings_read_all on public.platform_settings for select
using (true);
create policy platform_settings_write_admin on public.platform_settings for all to authenticated
using (private.is_platform_admin())
with check (private.is_platform_admin());

create policy consultations_insert_public_store on public.consultations for insert
with check (private.store_is_public(store_id) and exists (
  select 1 from public.stores s where s.id = store_id and s.owner_uid = owner_uid
));
create policy consultations_read_owner_or_admin on public.consultations for select to authenticated
using (owner_uid = auth.uid() or private.is_platform_admin());

-- Payment requests can contain bank account details and receipts. Only admins can read them.
create policy payment_requests_read_admin_only on public.payment_requests for select to authenticated
using (private.is_platform_admin());
create policy payment_requests_insert_own on public.payment_requests for insert to authenticated
with check (uid = auth.uid() and private.owns_store(store_id));
create policy payment_requests_update_admin_only on public.payment_requests for update to authenticated
using (private.is_platform_admin())
with check (private.is_platform_admin());

-- Public tracking is served through a token-checked RPC, never direct table access.
create or replace function public.get_public_order_tracking(p_tracking_code uuid)
returns table (
  store_name text,
  status text,
  shipping_note text,
  items_summary text,
  cover_image_url text,
  total_amount numeric,
  currency text,
  items_count integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql stable security definer
set search_path = ''
as $$
  select t.store_name, t.status, t.shipping_note, t.items_summary,
         t.cover_image_url, t.total_amount, t.currency, t.items_count,
         t.created_at, t.updated_at
  from public.order_tracking t
  join public.stores s on s.id = t.store_id
  where t.tracking_code = p_tracking_code and s.status = 'active' and s.published = true
  limit 1;
$$;

revoke all on function public.get_public_order_tracking(uuid) from public;
grant execute on function public.get_public_order_tracking(uuid) to anon, authenticated;

-- Storage bucket: public product/store images; uploads are isolated by user UID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog-media', 'catalog-media', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy catalog_media_public_read on storage.objects for select
using (bucket_id = 'catalog-media');

create policy catalog_media_owner_upload on storage.objects for insert to authenticated
with check (bucket_id = 'catalog-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy catalog_media_owner_update on storage.objects for update to authenticated
using (bucket_id = 'catalog-media' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'catalog-media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy catalog_media_owner_delete on storage.objects for delete to authenticated
using (bucket_id = 'catalog-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- IMPORTANTE: crea el primer administrador manualmente desde SQL Editor después
-- de que ese usuario se haya registrado en Supabase Auth:
-- insert into public.user_roles (user_id, role)
-- values ('UUID-DEL-USUARIO', 'admin');


-- Explicit Data API grants (RLS remains the row-level security boundary).
grant select on public.stores, public.store_settings, public.categories, public.products, public.platform_settings to anon;
grant insert on public.consultations to anon;
grant select, insert, update, delete on public.profiles, public.stores, public.store_settings, public.categories, public.products, public.orders, public.order_items, public.order_tracking, public.activity_logs, public.platform_settings, public.consultations, public.payment_requests to authenticated;
grant select on public.user_roles to authenticated;
revoke all on public.order_tracking from anon;
