-- Crear tiendas de agentes con catálogo central compartido (sin duplicar productos).
create or replace function public.create_store_agent(
  p_owner_store_id text,
  p_display_name text,
  p_whatsapp_number text,
  p_slug text
)
returns table(agent_id uuid, agent_store_id text, agent_slug text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_owner public.stores%rowtype;
  v_plan text;
  v_limit integer;
  v_count integer;
  v_store_id text;
  v_agent_id uuid;
  v_phone text;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión'; end if;
  if length(btrim(p_display_name)) not between 2 and 100 then raise exception 'Nombre de agente no válido'; end if;
  v_phone := regexp_replace(coalesce(p_whatsapp_number,''), '[^0-9+]', '', 'g');
  if length(regexp_replace(v_phone,'[^0-9]','','g')) not between 7 and 15 then
    raise exception 'Número de WhatsApp no válido';
  end if;
  if p_slug !~ '^[a-z0-9-]{3,60}$' then raise exception 'Enlace de tienda no válido'; end if;

  select * into v_owner from public.stores
  where id = p_owner_store_id and owner_uid = v_uid and parent_store_id is null
  for update;
  if not found then raise exception 'No se encontró tu tienda principal'; end if;

  select plan into v_plan from public.profiles where uid = v_uid for update;
  v_limit := case v_plan when 'pro' then 2 when 'business' then 5 when 'enterprise' then 10 else 0 end;
  if v_owner.subscription_expires_at is not null and v_owner.subscription_expires_at <= now() then
    raise exception 'Tu suscripción está vencida';
  end if;
  select count(*) into v_count from public.store_agents
    where owner_store_id = v_owner.id and active = true;
  if v_count >= v_limit then raise exception 'Tu plan permite hasta % agentes', v_limit; end if;

  if exists(select 1 from public.stores where slug = p_slug) then
    raise exception 'Ese enlace de tienda ya está ocupado';
  end if;
  if exists(select 1 from public.store_agents where owner_store_id = v_owner.id and whatsapp_number = v_phone) then
    raise exception 'Ese WhatsApp ya está registrado como agente';
  end if;

  v_store_id := p_slug;
  insert into public.stores (
    id, owner_uid, store_name, slug, country_code, whatsapp_number, tagline,
    logo_url, published, status, plan, products_count, orders_count,
    subscription_expires_at, is_trial, parent_store_id
  ) values (
    v_store_id, v_uid, left(v_owner.store_name || ' - ' || btrim(p_display_name),80),
    p_slug, v_owner.country_code, v_phone, v_owner.tagline, v_owner.logo_url,
    v_owner.published, v_owner.status, v_owner.plan, v_owner.products_count, 0,
    v_owner.subscription_expires_at, v_owner.is_trial, v_owner.id
  );

  insert into public.store_settings (
    store_id, owner_uid, is_public, story_title, story_body, location_line,
    hours_line, currency, show_prices, show_out_of_stock, show_sku, delivery_note,
    order_greeting, hero_image_url, hero_cta_label, theme_preset, custom_accent,
    font_pairing, hero_layout, grid_columns, image_ratio, card_radius,
    announcement_text, show_announcement
  )
  select v_store_id, owner_uid, is_public, story_title, story_body, location_line,
    hours_line, currency, show_prices, show_out_of_stock, show_sku, delivery_note,
    order_greeting, hero_image_url, hero_cta_label, theme_preset, custom_accent,
    font_pairing, hero_layout, grid_columns, image_ratio, card_radius,
    announcement_text, show_announcement
  from public.store_settings where store_id = v_owner.id and owner_uid = v_uid;

  if not found then raise exception 'No se pudo copiar la configuración de la tienda'; end if;

  insert into public.store_agents (
    owner_uid, owner_store_id, agent_store_id, display_name, whatsapp_number
  ) values (v_uid, v_owner.id, v_store_id, btrim(p_display_name), v_phone)
  returning id into v_agent_id;

  update public.stores set agent_id = v_agent_id where id = v_store_id;
  return query select v_agent_id, v_store_id, p_slug;
end;
$$;

revoke all on function public.create_store_agent(text,text,text,text) from public;
grant execute on function public.create_store_agent(text,text,text,text) to authenticated;
