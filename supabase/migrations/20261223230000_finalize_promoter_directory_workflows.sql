-- Finalize promoter workflows without mixing store plans with Directory affiliation.
-- Restore the original store-creation RPC; the merchant manages their own WhatsShop plan separately.
DROP FUNCTION IF EXISTS public.sales_agent_create_store_for_owner(
  text,text,text,text,text,text,text,text,text,text,text,text,text,text,double precision,double precision
);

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


-- Preserve legacy USD amounts while allowing the agreed C$100 / US$2.70 monthly Directory fee.
ALTER TABLE public.business_directory_payment_requests
  ADD COLUMN IF NOT EXISTS amount_nio numeric(10,2),
  ADD COLUMN IF NOT EXISTS exchange_rate_nio_per_usd numeric(10,4);

ALTER TABLE public.business_directory_payment_requests
  DROP CONSTRAINT IF EXISTS business_directory_payment_requests_amount_usd_check;

ALTER TABLE public.business_directory_payment_requests
  ADD CONSTRAINT business_directory_payment_requests_amount_usd_check
  CHECK (amount_usd IN (2.70, 5, 42));

CREATE OR REPLACE FUNCTION public.admin_record_business_directory_payment(p_entry_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_entry public.business_directory_entries%rowtype;
  v_started_at timestamptz;
  v_expires_at timestamptz;
  v_payment_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT coalesce(private.is_platform_admin(), false) THEN
    RAISE EXCEPTION 'Solo el administrador puede registrar pagos del Directorio.'
      USING errcode = '42501';
  END IF;
  IF p_entry_id IS NULL THEN
    RAISE EXCEPTION 'El comercio es obligatorio.';
  END IF;
  SELECT * INTO v_entry
  FROM public.business_directory_entries
  WHERE id = p_entry_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el comercio del Directorio.';
  END IF;
  v_started_at := coalesce(v_entry.membership_started_at, now());
  v_expires_at := greatest(coalesce(v_entry.membership_expires_at, now()), now()) + interval '1 month';
  INSERT INTO public.business_directory_payment_requests (
    directory_entry_id, plan, duration_months, amount_usd, amount_nio,
    exchange_rate_nio_per_usd, payment_method, reference_number,
    receipt_image_url, status, admin_note, reviewed_by, reviewed_at
  ) VALUES (
    p_entry_id, 'monthly', 1, 2.70, 100, 37, 'admin_confirmed', '', '',
    'approved', 'Pago mensual de C$100 confirmado por administración. Tasa aplicada: C$37 por US$1.',
    auth.uid(), now()
  ) RETURNING id INTO v_payment_id;
  UPDATE public.business_directory_entries
  SET membership_plan = 'monthly',
      membership_status = 'active',
      membership_started_at = v_started_at,
      membership_expires_at = v_expires_at,
      last_payment_amount_usd = 2.70,
      last_payment_amount_nio = 100,
      is_published = true,
      updated_at = now()
  WHERE id = p_entry_id;
  RETURN jsonb_build_object(
    'entry_id', p_entry_id,
    'payment_request_id', v_payment_id,
    'amount_usd', 2.70,
    'amount_nio', 100,
    'exchange_rate_nio_per_usd', 37,
    'membership_started_at', v_started_at,
    'membership_expires_at', v_expires_at,
    'membership_status', 'active'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_business_directory_payment(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_record_business_directory_payment(uuid) TO authenticated;
