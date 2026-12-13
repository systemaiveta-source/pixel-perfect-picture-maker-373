-- WhatsShop: product inventory and published catalog quantity are unlimited.
-- Plan entitlements continue to govern image counts, storage, agents and other benefits.
create or replace function public.apply_branch_transfer_storefront_visibility()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_destination public.business_branches%rowtype;
  v_store public.stores%rowtype;
  v_destination_product public.products%rowtype;
  v_category text;
  v_category_id text;
begin
  if old.status is distinct from new.status and new.status = 'approved' then
    select * into v_destination from public.business_branches where id = new.destination_branch_id;
    if not found then raise exception 'No se encontró la tienda de destino.'; end if;
    select * into v_store from public.stores where id = v_destination.branch_store_id for update;
    if not found then raise exception 'No se encontró la configuración de la tienda destino.'; end if;
    if v_destination.is_primary then
      select * into v_destination_product from public.products
      where store_id = v_destination.branch_store_id and id = new.primary_product_id for update;
    else
      select * into v_destination_product from public.products
      where store_id = v_destination.branch_store_id and primary_product_id = new.primary_product_id for update;
    end if;
    if not found then raise exception 'No se encontró el artículo en el inventario de destino.'; end if;
    v_category := case when new.publish_to_storefront then nullif(trim(new.storefront_category), '') else null end;
    if new.publish_to_storefront and v_category is not null then
      select id into v_category_id from public.categories
      where store_id = v_destination.branch_store_id and lower(name) = lower(v_category)
      order by created_at limit 1;
      if v_category_id is null then
        v_category_id := 'cat-' || gen_random_uuid()::text;
        insert into public.categories(id, store_id, owner_uid, is_public, name, sort_order, primary_category_id)
        values(v_category_id, v_destination.branch_store_id, v_store.owner_uid, true, v_category, 0, null);
      else
        update public.categories set is_public = true, updated_at = now() where id = v_category_id;
      end if;
      update public.products
      set category = v_category,
          category_data = jsonb_set(coalesce(category_data, '{}'::jsonb), '{menuSection}', to_jsonb(v_category), true),
          is_public = true,
          updated_at = now()
      where id = v_destination_product.id;
    else
      update public.products set is_public = false, updated_at = now()
      where id = v_destination_product.id;
    end if;
  end if;
  return new;
end;
$function$;

update public.platform_settings
set free_max_products = 2147483647,
    pro_max_products = 2147483647,
    business_max_products = 2147483647,
    enterprise_max_products = 2147483647,
    subscription_plans = (
      select jsonb_agg(jsonb_set(plan.value, '{features}', coalesce((
        select jsonb_agg(case
          when feature.value ~* '^Hasta [0-9,]+ productos$'
            then to_jsonb('Productos e inventario ilimitados'::text)
          else to_jsonb(feature.value)
        end)
        from jsonb_array_elements_text(plan.value->'features') as feature(value)
      ), '[]'::jsonb)))
      from jsonb_array_elements(subscription_plans) as plan(value)
    ),
    updated_at = now()
where id = 'plans';
