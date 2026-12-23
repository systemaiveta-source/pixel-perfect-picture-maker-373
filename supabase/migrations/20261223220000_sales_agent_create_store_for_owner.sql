-- Let an explicitly authorized directory promoter create a real store for an existing WhatsShop account.
-- The owner remains the store owner; new accounts are never created and the store is not auto-published.

create or replace function public.sales_agent_create_store_for_owner(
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
  p_longitude double precision default null
)
returns table(store_id text, store_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent public.sales_agents%rowtype;
  v_profile public.profiles%rowtype;
  v_store_id text;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_store_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;

  select sa.* into v_agent
  from public.sales_agents sa
  join public.user_roles ur on ur.user_id = sa.user_id and ur.role = 'sales_agent'
  where sa.user_id = auth.uid()
    and sa.status = 'active'
    and sa.directory_access_enabled = true
  for update of sa;

  if not found then
    raise exception 'No tienes habilitado el acceso para crear tiendas.' using errcode = '42501';
  end if;

  if v_email = '' or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Escribe el correo de una cuenta propietaria válida.';
  end if;
  select * into v_profile
  from public.profiles p
  where lower(p.email) = v_email
  limit 1;

  if not found then
    raise exception 'No existe una cuenta WhatsShop con ese correo. El propietario debe registrarse primero.';
  end if;
  if v_profile.status <> 'active' then
    raise exception 'La cuenta propietaria está suspendida o inactiva.';
  end if;
  if btrim(coalesce(v_profile.whatsapp_number, '')) = '' then
    raise exception 'El propietario debe registrar un número de WhatsApp en su cuenta antes de crear la tienda.';
  end if;
  if v_store_whatsapp = '' then
    v_store_whatsapp := v_profile.whatsapp_number;
  end if;

  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'El nombre de la tienda debe tener entre 2 y 80 caracteres.';
  end if;
  if v_slug is null or v_slug !~ '^[a-z0-9-]{3,60}$' then
    raise exception 'El enlace de la tienda no es válido.';
  end if;
  if v_category not in (
    'restaurante','supermercado','tienda','farmacia','ropa','tecnologia','belleza',
    'hogar','libreria','ferreteria','mascotas','automotriz','vehiculos','renta-autos',
    'servicios','panaderia','carniceria','frutas-verduras','bebidas','joyeria',
    'deportes','jugueteria','floreria','hoteles','viajes','transporte','educacion',
    'inmobiliaria','agropecuario','industrial','imprenta','fotografia','talleres',
    'construccion','clinicas','opticas','lavanderia','eventos','artesanias',
    'segunda-mano','mayorista','otros'
  ) then
    raise exception 'La categoría comercial seleccionada no es válida.';
  end if;
  if btrim(coalesce(p_store_address, '')) = '' or btrim(coalesce(p_city, '')) = '' then
    raise exception 'La dirección y la ciudad del comercio son obligatorias.';
  end if;
  if p_latitude is not null and (p_latitude < -90 or p_latitude > 90) then
    raise exception 'La latitud no es válida.';
  end if;
  if p_longitude is not null and (p_longitude < -180 or p_longitude > 180) then
    raise exception 'La longitud no es válida.';
  end if;
  if coalesce(p_country_code, '') !~ '^\+[0-9]{1,4}$' then
    raise exception 'El código telefónico del país no es válido.';
  end if;

  insert into public.stores (
    id, owner_uid, store_name, slug, country_code, whatsapp_number,
    tagline, logo_url, published, status, plan, store_category,
    products_count, orders_count, agent_id, store_address, city, region,
    latitude, longitude, store_country_code
  ) values (
    v_slug, v_profile.uid, v_name, v_slug, coalesce(v_profile.country_code, '+505'),
    v_store_whatsapp, '', coalesce(p_logo_url, ''), false, 'active',
    'free', v_category, 0, 0, v_agent.id, btrim(p_store_address),
    btrim(p_city), btrim(coalesce(p_region, '')), p_latitude, p_longitude,
    coalesce(p_country_code, '+505')
  )
  returning id into v_store_id;

  insert into public.store_settings (
    store_id, owner_uid, is_public, location_line, hero_image_url
  ) values (
    v_store_id, v_profile.uid, false,
    concat_ws(', ', nullif(btrim(p_store_address), ''), nullif(btrim(p_city), ''), nullif(btrim(coalesce(p_region, '')), '')),
    coalesce(p_logo_url, '')
  );

  insert into public.sales_agent_referrals (
    agent_id, store_id, owner_uid, referral_code
  ) values (
    v_agent.id, v_store_id, v_profile.uid, v_agent.referral_code
  );

  return query select v_store_id, v_slug;
end;
$$;

revoke all on function public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision) from public;
grant execute on function public.sales_agent_create_store_for_owner(text,text,text,text,text,text,text,text,text,text,double precision,double precision) to authenticated;
