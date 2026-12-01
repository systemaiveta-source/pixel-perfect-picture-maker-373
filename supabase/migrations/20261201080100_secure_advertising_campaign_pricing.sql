drop policy if exists advertising_campaigns_owner_update_pending on public.advertising_campaigns;

create or replace function public.set_advertising_campaign_price()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_category text;
  v_pricing jsonb;
  v_unit_price numeric;
begin
  select s.store_category into v_store_category
  from public.stores s
  where s.id = new.store_id and s.owner_uid = new.owner_uid;

  if not found then
    raise exception 'La tienda no pertenece a esta cuenta.';
  end if;

  if new.placement = 'category' then
    if coalesce(new.category_id, '') = '' or new.category_id <> v_store_category then
      raise exception 'El anuncio debe pertenecer a la categoría actual de la tienda.';
    end if;
  else
    new.category_id := null;
  end if;

  select ps.advertising_pricing into v_pricing
  from public.platform_settings ps
  where ps.id = 'plans';

  v_unit_price := nullif(v_pricing -> new.placement ->> new.duration_unit, '')::numeric;
  if v_unit_price is null or v_unit_price <= 0 then
    raise exception 'No existe una tarifa válida para este espacio y duración.';
  end if;

  new.price_usd := v_unit_price * new.duration_count;
  new.currency := 'USD';
  new.approval_status := 'pending';
  new.payment_status := 'pending';
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists advertising_campaigns_price_guard on public.advertising_campaigns;
create trigger advertising_campaigns_price_guard
before insert on public.advertising_campaigns
for each row execute function public.set_advertising_campaign_price();

revoke all on function public.set_advertising_campaign_price() from public;
