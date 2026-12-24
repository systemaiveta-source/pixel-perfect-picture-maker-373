-- Link a promoter's directory listing to the existing WhatsShop owner account by email.
-- Directory membership remains independent from the store's own WhatsShop subscription.

alter table public.business_directory_entries
  add column if not exists owner_email text not null default '';

create index if not exists business_directory_owner_email_idx
  on public.business_directory_entries (lower(owner_email))
  where owner_email <> '';

-- Existing root stores receive a pending Directory affiliation. They remain hidden until the
-- separate Directory monthly payment is confirmed; their WhatsShop subscription is untouched.
insert into public.business_directory_entries (
  store_id, business_name, slug, category, description, logo_url, phone,
  whatsapp_number, owner_contact_name, owner_email, address, city, region,
  country_code, latitude, longitude, google_maps_url, registration_source,
  membership_status, membership_plan, membership_started_at, membership_expires_at,
  last_payment_amount_usd, last_payment_amount_nio, is_published, created_by,
  created_at, updated_at
)
select
  s.id,
  s.store_name,
  'store-' || substr(md5(s.id), 1, 16),
  coalesce(nullif(s.store_category, ''), 'tienda'),
  coalesce(s.tagline, ''),
  coalesce(s.logo_url, ''),
  coalesce(s.whatsapp_number, ''),
  coalesce(s.whatsapp_number, ''),
  coalesce(p.owner_name, ''),
  coalesce(lower(p.email), ''),
  coalesce(s.store_address, ''),
  coalesce(s.city, ''),
  coalesce(s.region, ''),
  coalesce(nullif(s.store_country_code, ''), nullif(s.country_code, ''), '+505'),
  s.latitude,
  s.longitude,
  '',
  'manual_address',
  'pending',
  'monthly',
  null,
  null,
  null,
  null,
  false,
  null,
  now(),
  now()
from public.stores s
left join public.profiles p on p.uid = s.owner_uid
where coalesce(s.is_business_branch, false) = false
  and not exists (
    select 1
    from public.business_directory_entries e
    where e.store_id = s.id
  );

-- Promoters may see all of their own directory records, including records already linked to a store.
drop policy if exists business_directory_promoter_select_own on public.business_directory_entries;
create policy business_directory_promoter_select_own
  on public.business_directory_entries
  for select to authenticated
  using (
    public.is_directory_promoter()
    and created_by = (select auth.uid())
  );

-- Wrap the existing registration RPC so its authorization, payment and validation rules stay intact.
create or replace function public.sales_agent_register_directory_business_with_email(
  p_business_name text,
  p_slug text,
  p_category text,
  p_description text,
  p_logo_url text,
  p_phone text,
  p_whatsapp_number text,
  p_owner_contact_name text,
  p_address text,
  p_city text,
  p_region text,
  p_country_code text,
  p_google_maps_url text,
  p_registration_source text,
  p_latitude double precision,
  p_longitude double precision,
  p_payment_method_id text,
  p_receipt_path text default '',
  p_reference_number text default '',
  p_owner_email text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry_id uuid;
begin
  if v_email <> '' and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'El correo del propietario no tiene un formato válido.';
  end if;

  v_result := public.sales_agent_register_directory_business(
    p_business_name, p_slug, p_category, p_description, p_logo_url,
    p_phone, p_whatsapp_number, p_owner_contact_name, p_address, p_city,
    p_region, p_country_code, p_google_maps_url, p_registration_source,
    p_latitude, p_longitude, p_payment_method_id, p_receipt_path, p_reference_number
  );

  v_entry_id := (v_result->>'entry_id')::uuid;
  update public.business_directory_entries
     set owner_email = v_email
   where id = v_entry_id
     and created_by = auth.uid();

  if not found then
    raise exception 'No se pudo asociar el correo al registro del Directorio.';
  end if;

  return v_result;
end;
$function$;

revoke all on function public.sales_agent_register_directory_business_with_email(
  text,text,text,text,text,text,text,text,text,text,text,text,text,text,
  double precision,double precision,text,text,text,text
) from public;
grant execute on function public.sales_agent_register_directory_business_with_email(
  text,text,text,text,text,text,text,text,text,text,text,text,text,text,
  double precision,double precision,text,text,text,text
) to authenticated;

-- Securely look up a promoter-owned or administration-created Directory entry by email.
-- Do not expose the owner email or unrelated Directory records through table SELECT policies.
create or replace function public.sales_agent_lookup_directory_business_by_email(
  p_owner_email text
)
returns table(
  id uuid,
  store_id text,
  business_name text,
  category text,
  description text,
  logo_url text,
  phone text,
  whatsapp_number text,
  owner_contact_name text,
  address text,
  city text,
  region text,
  country_code text,
  google_maps_url text,
  latitude double precision,
  longitude double precision
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
begin
  if auth.uid() is null or not public.is_directory_promoter() then
    raise exception 'No tienes permiso para consultar el Directorio.' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe un correo válido.';
  end if;

  return query
  select e.id, e.store_id, e.business_name, e.category, e.description,
         e.logo_url, e.phone, e.whatsapp_number, e.owner_contact_name,
         e.address, e.city, e.region, e.country_code, e.google_maps_url,
         e.latitude, e.longitude
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null)
  order by e.created_at desc
  limit 2;
end;
$function$;

revoke all on function public.sales_agent_lookup_directory_business_by_email(text) from public;
grant execute on function public.sales_agent_lookup_directory_business_by_email(text) to authenticated;

-- Create the store using the directory record as the source of truth when one exists.
-- If the record is already linked, do not create a duplicate store.
create or replace function public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_logo_url text default '',
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505',
  p_store_whatsapp text default '',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_subscription_plan_id text default '',
  p_payment_method_id text default '',
  p_receipt_image_path text default '',
  p_reference_number text default ''
)
returns table(store_id text, store_slug text, payment_request_id uuid)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry public.business_directory_entries%rowtype;
  v_matches integer := 0;
  v_global_matches integer := 0;
  v_global_linked integer := 0;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_logo text := coalesce(p_logo_url, '');
  v_address text := btrim(coalesce(p_store_address, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_country_code text := coalesce(nullif(p_country_code, ''), '+505');
  v_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_latitude double precision := p_latitude;
  v_longitude double precision := p_longitude;
  v_description text := '';
  v_created record;
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;
  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe el correo de una cuenta propietaria válida.';
  end if;

  select count(*) into v_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null);

  select count(*) into v_global_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email;

  select count(*) into v_global_linked
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and e.store_id is not null;

  if v_global_linked > 0 then
    raise exception 'Este correo ya tiene una tienda WhatsShop vinculada al Directorio. No se creará una segunda tienda.';
  elsif v_matches > 1 then
    raise exception 'Este correo tiene más de un comercio en el Directorio. Debes identificar cuál comercio deseas convertir en tienda.';
  elsif v_matches = 0 and v_global_matches > 0 then
    raise exception 'Este comercio está registrado por otro promotor. Solicita que administración autorice o realice la vinculación para conservar la atribución correcta.';
  elsif v_global_matches > v_matches then
    raise exception 'Hay otro registro del Directorio con este correo. Administración debe revisar la duplicidad antes de crear la tienda.';
  elsif v_matches = 1 then
    select * into v_entry
    from public.business_directory_entries e
    where lower(e.owner_email) = v_email
      and (e.created_by = auth.uid() or e.created_by is null)
    for update;

    if v_entry.store_id is not null then
      raise exception 'Este comercio del Directorio ya tiene una tienda WhatsShop vinculada.';
    end if;

    v_name := btrim(v_entry.business_name);
    v_category := coalesce(nullif(v_entry.category, ''), 'tienda');
    v_logo := coalesce(v_entry.logo_url, '');
    v_address := btrim(v_entry.address);
    v_city := btrim(v_entry.city);
    v_region := coalesce(v_entry.region, '');
    v_country_code := coalesce(nullif(v_entry.country_code, ''), '+505');
    v_whatsapp := coalesce(nullif(btrim(v_entry.whatsapp_number), ''), v_whatsapp);
    v_latitude := v_entry.latitude;
    v_longitude := v_entry.longitude;
    v_description := coalesce(v_entry.description, '');
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'comercio'; end if;
    v_slug := left(v_slug, 48) || '-' || substr(gen_random_uuid()::text, 1, 8);
  end if;

  if exists (
    select 1
    from public.profiles p
    join public.stores s on s.owner_uid = p.uid
    where lower(p.email) = v_email
      and lower(s.store_name) = lower(v_name)
      and coalesce(s.is_business_branch, false) = false
  ) then
    raise exception 'Ya existe una tienda WhatsShop con ese nombre para este propietario. Solicita que administración la vincule en lugar de crear otra.';
  end if;

  select * into v_created
  from public.sales_agent_create_store_for_owner(
    v_email, v_name, v_slug, v_category, v_logo, v_address, v_city,
    v_region, v_country_code, v_whatsapp, v_latitude, v_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path,
    p_reference_number
  );

  if v_matches = 1 then
    update public.stores
       set tagline = left(v_description, 240)
     where id = v_created.store_id;

    update public.business_directory_entries
       set store_id = v_created.store_id
     where id = v_entry.id
       and store_id is null;
    if not found then
      raise exception 'No se pudo vincular la tienda al registro del Directorio.';
    end if;
  end if;

  return query select v_created.store_id, v_created.store_slug, v_created.payment_request_id;
end;
$function$;

revoke all on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) from public;
grant execute on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) to authenticated;

-- Expire only the Directory affiliation; never suspend or alter the separate store subscription.
create or replace function public.expire_business_directory_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer := 0;
begin
  update public.business_directory_entries
     set membership_status = 'expired',
         is_published = false,
         updated_at = now()
   where membership_status = 'active'
     and (membership_expires_at is null or membership_expires_at <= now());

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.expire_business_directory_memberships() from public;
grant execute on function public.expire_business_directory_memberships() to service_role;

do $schedule$
begin
  if not exists (
    select 1 from cron.job where jobname = 'expire_business_directory_memberships'
  ) then
    perform cron.schedule(
      'expire_business_directory_memberships',
      '* * * * *',
      'select public.expire_business_directory_memberships();'
    );
  end if;
end;
$schedule$;
 then
    raise exception 'Escribe un correo válido.';
  end if;

  return query
  select e.id, e.store_id, e.business_name, e.category, e.description,
         e.logo_url, e.phone, e.whatsapp_number, e.owner_contact_name,
         e.address, e.city, e.region, e.country_code, e.google_maps_url,
         e.latitude, e.longitude
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null)
  order by e.created_at desc
  limit 2;
end;
$function$;

revoke all on function public.sales_agent_lookup_directory_business_by_email(text) from public;
grant execute on function public.sales_agent_lookup_directory_business_by_email(text) to authenticated;

-- Create the store using the directory record as the source of truth when one exists.
-- If the record is already linked, do not create a duplicate store.
create or replace function public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_logo_url text default '',
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505',
  p_store_whatsapp text default '',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_subscription_plan_id text default '',
  p_payment_method_id text default '',
  p_receipt_image_path text default '',
  p_reference_number text default ''
)
returns table(store_id text, store_slug text, payment_request_id uuid)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry public.business_directory_entries%rowtype;
  v_matches integer := 0;
  v_global_matches integer := 0;
  v_global_linked integer := 0;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_logo text := coalesce(p_logo_url, '');
  v_address text := btrim(coalesce(p_store_address, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_country_code text := coalesce(nullif(p_country_code, ''), '+505');
  v_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_latitude double precision := p_latitude;
  v_longitude double precision := p_longitude;
  v_description text := '';
  v_created record;
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;
  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe el correo de una cuenta propietaria válida.';
  end if;

  select count(*) into v_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null);

  select count(*) into v_global_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email;

  select count(*) into v_global_linked
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and e.store_id is not null;

  if v_matches = 0 and v_global_linked > 0 then
    raise exception 'Este correo ya tiene una tienda WhatsShop vinculada al Directorio. No se creará una segunda tienda.';
  elsif v_matches = 0 and v_global_matches > 0 then
    raise exception 'Este comercio está registrado en el Directorio por otro promotor o por administración. Solicita que administración vincule la tienda para conservar la atribución correcta.';
  elsif v_matches > 1 then
    raise exception 'Este correo tiene más de un comercio en el Directorio. Debes identificar cuál comercio deseas convertir en tienda.';
  elsif v_matches = 1 then
    select * into v_entry
    from public.business_directory_entries e
    where lower(e.owner_email) = v_email
      and (e.created_by = auth.uid() or e.created_by is null)
    for update;

    if v_entry.store_id is not null then
      raise exception 'Este comercio del Directorio ya tiene una tienda WhatsShop vinculada.';
    end if;

    v_name := btrim(v_entry.business_name);
    v_category := coalesce(nullif(v_entry.category, ''), 'tienda');
    v_logo := coalesce(v_entry.logo_url, '');
    v_address := btrim(v_entry.address);
    v_city := btrim(v_entry.city);
    v_region := coalesce(v_entry.region, '');
    v_country_code := coalesce(nullif(v_entry.country_code, ''), '+505');
    v_whatsapp := coalesce(nullif(btrim(v_entry.whatsapp_number), ''), v_whatsapp);
    v_latitude := v_entry.latitude;
    v_longitude := v_entry.longitude;
    v_description := coalesce(v_entry.description, '');
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'comercio'; end if;
    v_slug := left(v_slug, 48) || '-' || substr(gen_random_uuid()::text, 1, 8);
  end if;

  if exists (
    select 1
    from public.profiles p
    join public.stores s on s.owner_uid = p.uid
    where lower(p.email) = v_email
      and lower(s.store_name) = lower(v_name)
      and coalesce(s.is_business_branch, false) = false
  ) then
    raise exception 'Ya existe una tienda WhatsShop con ese nombre para este propietario. Solicita que administración la vincule en lugar de crear otra.';
  end if;

  select * into v_created
  from public.sales_agent_create_store_for_owner(
    v_email, v_name, v_slug, v_category, v_logo, v_address, v_city,
    v_region, v_country_code, v_whatsapp, v_latitude, v_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path,
    p_reference_number
  );

  if v_matches = 1 then
    update public.stores
       set tagline = left(v_description, 240)
     where id = v_created.store_id;

    update public.business_directory_entries
       set store_id = v_created.store_id
     where id = v_entry.id
       and store_id is null;
    if not found then
      raise exception 'No se pudo vincular la tienda al registro del Directorio.';
    end if;
  end if;

  return query select v_created.store_id, v_created.store_slug, v_created.payment_request_id;
end;
$function$;

revoke all on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) from public;
grant execute on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) to authenticated;

-- Expire only the Directory affiliation; never suspend or alter the separate store subscription.
create or replace function public.expire_business_directory_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer := 0;
begin
  update public.business_directory_entries
     set membership_status = 'expired',
         is_published = false,
         updated_at = now()
   where membership_status = 'active'
     and (membership_expires_at is null or membership_expires_at <= now());

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.expire_business_directory_memberships() from public;
grant execute on function public.expire_business_directory_memberships() to service_role;

do $schedule$
begin
  if not exists (
    select 1 from cron.job where jobname = 'expire_business_directory_memberships'
  ) then
    perform cron.schedule(
      'expire_business_directory_memberships',
      '* * * * *',
      'select public.expire_business_directory_memberships();'
    );
  end if;
end;
$schedule$;
 then
    raise exception 'Escribe un correo válido.';
  end if;

  return query
  select e.id, e.store_id, e.business_name, e.category, e.description,
         e.logo_url, e.phone, e.whatsapp_number, e.owner_contact_name,
         e.address, e.city, e.region, e.country_code, e.google_maps_url,
         e.latitude, e.longitude
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null)
  order by e.created_at desc
  limit 2;
end;
$function$;

revoke all on function public.sales_agent_lookup_directory_business_by_email(text) from public;
grant execute on function public.sales_agent_lookup_directory_business_by_email(text) to authenticated;

-- Create the store using the directory record as the source of truth when one exists.
-- If the record is already linked, do not create a duplicate store.
create or replace function public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_logo_url text default '',
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505',
  p_store_whatsapp text default '',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_subscription_plan_id text default '',
  p_payment_method_id text default '',
  p_receipt_image_path text default '',
  p_reference_number text default ''
)
returns table(store_id text, store_slug text, payment_request_id uuid)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry public.business_directory_entries%rowtype;
  v_matches integer := 0;
  v_global_matches integer := 0;
  v_global_linked integer := 0;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_logo text := coalesce(p_logo_url, '');
  v_address text := btrim(coalesce(p_store_address, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_country_code text := coalesce(nullif(p_country_code, ''), '+505');
  v_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_latitude double precision := p_latitude;
  v_longitude double precision := p_longitude;
  v_description text := '';
  v_created record;
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;
  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe el correo de una cuenta propietaria válida.';
  end if;

  select count(*) into v_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null);

  select count(*) into v_global_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email;

  select count(*) into v_global_linked
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and e.store_id is not null;

  if v_global_linked > 0 then
    raise exception 'Este correo ya tiene una tienda WhatsShop vinculada al Directorio. No se creará una segunda tienda.';
  elsif v_matches > 1 then
    raise exception 'Este correo tiene más de un comercio en el Directorio. Debes identificar cuál comercio deseas convertir en tienda.';
  elsif v_matches = 0 and v_global_matches > 0 then
    raise exception 'Este comercio está registrado por otro promotor. Solicita que administración autorice o realice la vinculación para conservar la atribución correcta.';
  elsif v_global_matches > v_matches then
    raise exception 'Hay otro registro del Directorio con este correo. Administración debe revisar la duplicidad antes de crear la tienda.';
  elsif v_matches = 1 then
    select * into v_entry
    from public.business_directory_entries e
    where lower(e.owner_email) = v_email
      and (e.created_by = auth.uid() or e.created_by is null)
    for update;

    if v_entry.store_id is not null then
      raise exception 'Este comercio del Directorio ya tiene una tienda WhatsShop vinculada.';
    end if;

    v_name := btrim(v_entry.business_name);
    v_category := coalesce(nullif(v_entry.category, ''), 'tienda');
    v_logo := coalesce(v_entry.logo_url, '');
    v_address := btrim(v_entry.address);
    v_city := btrim(v_entry.city);
    v_region := coalesce(v_entry.region, '');
    v_country_code := coalesce(nullif(v_entry.country_code, ''), '+505');
    v_whatsapp := coalesce(nullif(btrim(v_entry.whatsapp_number), ''), v_whatsapp);
    v_latitude := v_entry.latitude;
    v_longitude := v_entry.longitude;
    v_description := coalesce(v_entry.description, '');
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'comercio'; end if;
    v_slug := left(v_slug, 48) || '-' || substr(gen_random_uuid()::text, 1, 8);
  end if;

  if exists (
    select 1
    from public.profiles p
    join public.stores s on s.owner_uid = p.uid
    where lower(p.email) = v_email
      and lower(s.store_name) = lower(v_name)
      and coalesce(s.is_business_branch, false) = false
  ) then
    raise exception 'Ya existe una tienda WhatsShop con ese nombre para este propietario. Solicita que administración la vincule en lugar de crear otra.';
  end if;

  select * into v_created
  from public.sales_agent_create_store_for_owner(
    v_email, v_name, v_slug, v_category, v_logo, v_address, v_city,
    v_region, v_country_code, v_whatsapp, v_latitude, v_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path,
    p_reference_number
  );

  if v_matches = 1 then
    update public.stores
       set tagline = left(v_description, 240)
     where id = v_created.store_id;

    update public.business_directory_entries
       set store_id = v_created.store_id
     where id = v_entry.id
       and store_id is null;
    if not found then
      raise exception 'No se pudo vincular la tienda al registro del Directorio.';
    end if;
  end if;

  return query select v_created.store_id, v_created.store_slug, v_created.payment_request_id;
end;
$function$;

revoke all on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) from public;
grant execute on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) to authenticated;

-- Expire only the Directory affiliation; never suspend or alter the separate store subscription.
create or replace function public.expire_business_directory_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer := 0;
begin
  update public.business_directory_entries
     set membership_status = 'expired',
         is_published = false,
         updated_at = now()
   where membership_status = 'active'
     and (membership_expires_at is null or membership_expires_at <= now());

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.expire_business_directory_memberships() from public;
grant execute on function public.expire_business_directory_memberships() to service_role;

do $schedule$
begin
  if not exists (
    select 1 from cron.job where jobname = 'expire_business_directory_memberships'
  ) then
    perform cron.schedule(
      'expire_business_directory_memberships',
      '* * * * *',
      'select public.expire_business_directory_memberships();'
    );
  end if;
end;
$schedule$;
 then
    raise exception 'Escribe un correo válido.';
  end if;

  return query
  select e.id, e.store_id, e.business_name, e.category, e.description,
         e.logo_url, e.phone, e.whatsapp_number, e.owner_contact_name,
         e.address, e.city, e.region, e.country_code, e.google_maps_url,
         e.latitude, e.longitude
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null)
  order by e.created_at desc
  limit 2;
end;
$function$;

revoke all on function public.sales_agent_lookup_directory_business_by_email(text) from public;
grant execute on function public.sales_agent_lookup_directory_business_by_email(text) to authenticated;

-- Create the store using the directory record as the source of truth when one exists.
-- If the record is already linked, do not create a duplicate store.
create or replace function public.sales_agent_create_store_for_owner_from_directory(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_logo_url text default '',
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505',
  p_store_whatsapp text default '',
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_subscription_plan_id text default '',
  p_payment_method_id text default '',
  p_receipt_image_path text default '',
  p_reference_number text default ''
)
returns table(store_id text, store_slug text, payment_request_id uuid)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_entry public.business_directory_entries%rowtype;
  v_matches integer := 0;
  v_global_matches integer := 0;
  v_global_linked integer := 0;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_logo text := coalesce(p_logo_url, '');
  v_address text := btrim(coalesce(p_store_address, ''));
  v_city text := btrim(coalesce(p_city, ''));
  v_region text := btrim(coalesce(p_region, ''));
  v_country_code text := coalesce(nullif(p_country_code, ''), '+505');
  v_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_latitude double precision := p_latitude;
  v_longitude double precision := p_longitude;
  v_description text := '';
  v_created record;
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;
  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe el correo de una cuenta propietaria válida.';
  end if;

  select count(*) into v_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and (e.created_by = auth.uid() or e.created_by is null);

  select count(*) into v_global_matches
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email;

  select count(*) into v_global_linked
  from public.business_directory_entries e
  where lower(e.owner_email) = v_email
    and e.store_id is not null;

  if v_matches = 0 and v_global_linked > 0 then
    raise exception 'Este correo ya tiene una tienda WhatsShop vinculada al Directorio. No se creará una segunda tienda.';
  elsif v_matches = 0 and v_global_matches > 0 then
    raise exception 'Este comercio está registrado en el Directorio por otro promotor o por administración. Solicita que administración vincule la tienda para conservar la atribución correcta.';
  elsif v_matches > 1 then
    raise exception 'Este correo tiene más de un comercio en el Directorio. Debes identificar cuál comercio deseas convertir en tienda.';
  elsif v_matches = 1 then
    select * into v_entry
    from public.business_directory_entries e
    where lower(e.owner_email) = v_email
      and (e.created_by = auth.uid() or e.created_by is null)
    for update;

    if v_entry.store_id is not null then
      raise exception 'Este comercio del Directorio ya tiene una tienda WhatsShop vinculada.';
    end if;

    v_name := btrim(v_entry.business_name);
    v_category := coalesce(nullif(v_entry.category, ''), 'tienda');
    v_logo := coalesce(v_entry.logo_url, '');
    v_address := btrim(v_entry.address);
    v_city := btrim(v_entry.city);
    v_region := coalesce(v_entry.region, '');
    v_country_code := coalesce(nullif(v_entry.country_code, ''), '+505');
    v_whatsapp := coalesce(nullif(btrim(v_entry.whatsapp_number), ''), v_whatsapp);
    v_latitude := v_entry.latitude;
    v_longitude := v_entry.longitude;
    v_description := coalesce(v_entry.description, '');
    v_slug := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'comercio'; end if;
    v_slug := left(v_slug, 48) || '-' || substr(gen_random_uuid()::text, 1, 8);
  end if;

  if exists (
    select 1
    from public.profiles p
    join public.stores s on s.owner_uid = p.uid
    where lower(p.email) = v_email
      and lower(s.store_name) = lower(v_name)
      and coalesce(s.is_business_branch, false) = false
  ) then
    raise exception 'Ya existe una tienda WhatsShop con ese nombre para este propietario. Solicita que administración la vincule en lugar de crear otra.';
  end if;

  select * into v_created
  from public.sales_agent_create_store_for_owner(
    v_email, v_name, v_slug, v_category, v_logo, v_address, v_city,
    v_region, v_country_code, v_whatsapp, v_latitude, v_longitude,
    p_subscription_plan_id, p_payment_method_id, p_receipt_image_path,
    p_reference_number
  );

  if v_matches = 1 then
    update public.stores
       set tagline = left(v_description, 240)
     where id = v_created.store_id;

    update public.business_directory_entries
       set store_id = v_created.store_id
     where id = v_entry.id
       and store_id is null;
    if not found then
      raise exception 'No se pudo vincular la tienda al registro del Directorio.';
    end if;
  end if;

  return query select v_created.store_id, v_created.store_slug, v_created.payment_request_id;
end;
$function$;

revoke all on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) from public;
grant execute on function public.sales_agent_create_store_for_owner_from_directory(
  text,text,text,text,text,text,text,text,text,text,double precision,double precision,
  text,text,text,text
) to authenticated;

-- Expire only the Directory affiliation; never suspend or alter the separate store subscription.
create or replace function public.expire_business_directory_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer := 0;
begin
  update public.business_directory_entries
     set membership_status = 'expired',
         is_published = false,
         updated_at = now()
   where membership_status = 'active'
     and (membership_expires_at is null or membership_expires_at <= now());

  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.expire_business_directory_memberships() from public;
grant execute on function public.expire_business_directory_memberships() to service_role;

do $schedule$
begin
  if not exists (
    select 1 from cron.job where jobname = 'expire_business_directory_memberships'
  ) then
    perform cron.schedule(
      'expire_business_directory_memberships',
      '* * * * *',
      'select public.expire_business_directory_memberships();'
    );
  end if;
end;
$schedule$;
