-- Promoter-created WhatsShop stores must carry a selected active plan and a payment request.
-- Existing admin approval remains the only action that activates/publishes the store and creates commission.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'promoter-store-payment-proofs',
  'promoter-store-payment-proofs',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists promoter_store_payment_proofs_upload on storage.objects;
create policy promoter_store_payment_proofs_upload
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'promoter-store-payment-proofs'
  and public.is_directory_promoter()
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists promoter_store_payment_proofs_read on storage.objects;
create policy promoter_store_payment_proofs_read
on storage.objects
for select to authenticated
using (
  bucket_id = 'promoter-store-payment-proofs'
  and (
    coalesce(private.is_platform_admin(), false)
    or (
      public.is_directory_promoter()
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )
  )
);

create or replace function public.validate_subscription_payment_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_config jsonb;
  v_expected_amount numeric;
begin
  if new.request_type = 'verification' then
    if new.plan <> 'free'
       or not ((new.duration_months = 1 and new.amount_usd = 8)
            or (new.duration_months = 12 and new.amount_usd = 84)) then
      raise exception 'El precio o la duración de la verificación no son válidos.';
    end if;
    if coalesce(new.payment_method_id, '') = '' or not exists (
      select 1
      from public.platform_settings ps
      cross join lateral jsonb_array_elements(ps.payment_methods) m(value)
      where ps.id = 'plans'
        and m.value->>'id' = new.payment_method_id
        and coalesce((m.value->>'enabled')::boolean, false)
        and coalesce((m.value->>'verification')::boolean, false)
    ) then
      raise exception 'El método de pago no está habilitado para verificación.';
    end if;
    return new;
  end if;

  if coalesce(new.subscription_plan_id, '') = '' then
    raise exception 'Selecciona un plan válido.';
  end if;

  select p.value into v_plan_config
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(ps.subscription_plans) = 'array' then ps.subscription_plans
      else '[]'::jsonb
    end
  ) p(value)
  where ps.id = 'plans'
    and p.value->>'id' = new.subscription_plan_id
    and coalesce((p.value->>'enabled')::boolean, false)
  limit 1;

  if v_plan_config is null then
    raise exception 'El plan seleccionado no está disponible.';
  end if;
  if v_plan_config->>'plan' is distinct from new.plan then
    raise exception 'El plan seleccionado no coincide.';
  end if;

  v_expected_amount := private.calculate_membership_payment_amount(
    new.store_id,
    new.subscription_plan_id,
    new.duration_months,
    new.promotion_applied
  );

  if new.amount_usd is null
     or abs(new.amount_usd - round(v_expected_amount, 2)) > 0.01 then
    raise exception 'El precio o la duración del plan no son válidos. Revisa tu selección de promoción.';
  end if;

  if new.payment_method_id = 'promoter-cash' then
    if coalesce(new.receipt_image_url, '') <> '' then
      raise exception 'El pago en efectivo no debe adjuntar un comprobante de transferencia.';
    end if;
    if not exists (
      select 1
      from public.stores s
      join public.sales_agents sa on sa.id = s.agent_id
      join public.user_roles ur on ur.user_id = sa.user_id and ur.role = 'sales_agent'
      where s.id = new.store_id
        and sa.user_id = (select auth.uid())
        and sa.status = 'active'
        and sa.directory_access_enabled = true
    ) then
      raise exception 'El efectivo solo puede ser registrado por el promotor asignado a esta tienda.';
    end if;
  else
    if coalesce(new.payment_method_id, '') = '' or not exists (
      select 1
      from public.platform_settings ps
      cross join lateral jsonb_array_elements(ps.payment_methods) m(value)
      where ps.id = 'plans'
        and m.value->>'id' = new.payment_method_id
        and coalesce((m.value->>'enabled')::boolean, false)
        and coalesce((m.value->>'subscriptions')::boolean, false)
    ) then
      raise exception 'El método de pago no está habilitado para suscripciones.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists payment_requests_validate_subscription on public.payment_requests;
create trigger payment_requests_validate_subscription
before insert or update of plan, subscription_plan_id, duration_months, amount_usd, payment_method_id
on public.payment_requests
for each row execute function public.validate_subscription_payment_request();

drop function if exists public.sales_agent_create_store_for_owner(
  text, text, text, text, text, text, text, text, text, text, double precision, double precision
);

create or replace function public.sales_agent_create_store_for_owner(
  p_owner_email text,
  p_store_name text,
  p_slug text,
  p_store_category text,
  p_subscription_plan_id text,
  p_payment_method_id text,
  p_receipt_image_path text default '',
  p_reference_number text default '',
  p_logo_url text default '',
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505',
  p_store_whatsapp text default '',
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns table(store_id text, store_slug text, payment_request_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_agent public.sales_agents%rowtype;
  v_profile public.profiles%rowtype;
  v_store_id text;
  v_payment_request_id uuid;
  v_name text := btrim(coalesce(p_store_name, ''));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_category text := lower(btrim(coalesce(p_store_category, '')));
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_store_whatsapp text := btrim(coalesce(p_store_whatsapp, ''));
  v_plan_config jsonb;
  v_payment_method jsonb;
  v_plan text;
  v_duration_months integer;
  v_amount_usd numeric;
  v_method_name text;
  v_bank_name text;
  v_bank_account text;
  v_receipt_value text := '';
begin
  if auth.uid() is null then
    raise exception 'Autenticación requerida.' using errcode = '42501';
  end if;

  select sa.* into v_agent
  from public.sales_agents sa
  join public.user_roles ur on ur.user_id = sa.user_id and ur.role = 'sales_agent'
  where sa.user_id = (select auth.uid())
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

  select p.value into v_plan_config
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(ps.subscription_plans) = 'array' then ps.subscription_plans
      else '[]'::jsonb
    end
  ) p(value)
  where ps.id = 'plans'
    and p.value->>'id' = p_subscription_plan_id
    and coalesce((p.value->>'enabled')::boolean, false)
  limit 1;

  if v_plan_config is null then
    raise exception 'El plan seleccionado no está activo. Actualiza la lista de planes.';
  end if;

  v_plan := v_plan_config->>'plan';
  v_duration_months := coalesce(nullif(v_plan_config->>'durationMonths', '')::integer, 1);
  if v_plan not in ('free', 'pro', 'business', 'enterprise')
     or v_duration_months not in (1, 3, 6, 12)
     or coalesce(nullif(v_plan_config->>'priceUsd', '')::numeric, 0) <= 0 then
    raise exception 'La configuración del plan seleccionado no es válida.';
  end if;

  if p_payment_method_id = 'promoter-cash' then
    if coalesce(p_receipt_image_path, '') <> '' then
      raise exception 'El pago en efectivo no admite comprobante de transferencia.';
    end if;
    v_method_name := 'Efectivo recibido por promotor';
    v_bank_name := 'Pago en efectivo';
    v_bank_account := 'Registrado por promotor; pendiente de validación administrativa';
  else
    select m.value into v_payment_method
    from public.platform_settings ps
    cross join lateral jsonb_array_elements(ps.payment_methods) m(value)
    where ps.id = 'plans'
      and m.value->>'id' = p_payment_method_id
      and m.value->>'type' = 'bank_transfer'
      and coalesce((m.value->>'enabled')::boolean, false)
      and coalesce((m.value->>'subscriptions')::boolean, false)
    limit 1;

    if v_payment_method is null then
      raise exception 'Selecciona una cuenta bancaria activa para recibir la transferencia.';
    end if;
    if btrim(coalesce(p_receipt_image_path, '')) = ''
       or (storage.foldername(p_receipt_image_path))[1] <> (select auth.uid())::text
       or not exists (
         select 1 from storage.objects o
         where o.bucket_id = 'promoter-store-payment-proofs'
           and o.name = p_receipt_image_path
       ) then
      raise exception 'Debes subir un comprobante válido en el almacenamiento privado del promotor.';
    end if;

    v_method_name := coalesce(v_payment_method->>'name', 'Transferencia bancaria');
    v_bank_name := v_method_name;
    v_bank_account := coalesce(v_payment_method->>'details', '');
    v_receipt_value := 'storage://promoter-store-payment-proofs/' || p_receipt_image_path;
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

  v_amount_usd := private.calculate_membership_payment_amount(
    v_store_id,
    p_subscription_plan_id,
    v_duration_months,
    false
  );
  if v_amount_usd is null or v_amount_usd <= 0 then
    raise exception 'No se pudo calcular el importe del plan seleccionado.';
  end if;

  insert into public.payment_requests (
    uid, owner_name, owner_email, whatsapp_number, store_id, store_name,
    plan, amount_usd, bank_name, bank_account, reference_number,
    receipt_image_url, status, duration_months, request_type,
    payment_method_id, payment_method_name, payment_checkout_url,
    subscription_plan_id, promotion_applied, promotion_snapshot,
    bonus_branches, purchased_branch_slots
  ) values (
    v_profile.uid, coalesce(v_profile.owner_name, v_profile.email), v_profile.email,
    v_store_whatsapp, v_store_id, v_name, v_plan, round(v_amount_usd, 2),
    coalesce(v_bank_name, ''), coalesce(v_bank_account, ''),
    left(btrim(coalesce(p_reference_number, '')), 120),
    v_receipt_value, 'pending', v_duration_months, 'subscription',
    p_payment_method_id, v_method_name,
    coalesce(v_payment_method->>'checkoutUrl', ''),
    p_subscription_plan_id, false, '{}'::jsonb, 0, 0
  )
  returning id into v_payment_request_id;

  return query select v_store_id, v_slug, v_payment_request_id;
end;
$$;

revoke all on function public.sales_agent_create_store_for_owner(
  text, text, text, text, text, text, text, text, text, text, text, text,
  text, text, double precision, double precision
) from public, anon;
grant execute on function public.sales_agent_create_store_for_owner(
  text, text, text, text, text, text, text, text, text, text, text, text,
  text, text, double precision, double precision
) to authenticated;
