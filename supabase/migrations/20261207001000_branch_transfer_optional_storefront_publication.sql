
alter table public.business_branch_inventory_transfers
  add column if not exists publish_to_storefront boolean not null default false,
  add column if not exists storefront_category text;

CREATE OR REPLACE FUNCTION public.request_business_branch_inventory_transfers(p_source_branch_id uuid, p_destination_branch_id uuid, p_items jsonb, p_notes text, p_publish_to_storefront boolean, p_storefront_category text)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_source public.business_branches%rowtype;
  v_destination public.business_branches%rowtype;
  v_item record;
  v_source_product public.products%rowtype;
  v_destination_product public.products%rowtype;
  v_ids uuid[]:=array[]::uuid[];
  v_transfer_id uuid;
  v_count integer;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  if coalesce(p_publish_to_storefront,false) and nullif(trim(coalesce(p_storefront_category,'')),'') is null then raise exception 'Selecciona la categoría para mostrar los artículos en la tienda virtual.'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then
    raise exception 'Selecciona al menos un artículo para transferir.';
  end if;
  if jsonb_array_length(p_items)>500 then raise exception 'Puedes transferir hasta 500 artículos por solicitud.'; end if;
  select count(*) into v_count from jsonb_to_recordset(p_items) as item(primary_product_id text, quantity integer)
   where coalesce(trim(primary_product_id),'')='' or quantity is null or quantity<=0;
  if v_count>0 then raise exception 'Cada artículo debe tener un identificador y una cantidad mayor que cero.'; end if;
  if exists(
    select 1 from jsonb_to_recordset(p_items) as item(primary_product_id text, quantity integer)
    group by primary_product_id having count(*)>1
  ) then raise exception 'No repitas el mismo artículo en una solicitud.'; end if;

  select * into v_source from public.business_branches where id=p_source_branch_id for update;
  select * into v_destination from public.business_branches where id=p_destination_branch_id for update;
  if v_source.id is null or v_destination.id is null then raise exception 'Sucursal de origen o destino no encontrada.'; end if;
  if v_source.group_id<>v_destination.group_id or v_source.owner_uid<>v_destination.owner_uid then
    raise exception 'Las sucursales no pertenecen a la misma empresa.';
  end if;
  if v_source.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false) then
    raise exception 'No tienes permiso para esta empresa.' using errcode='42501';
  end if;
  if v_source.status<>'active' or v_destination.status<>'active' then raise exception 'Ambas sucursales deben estar activas.'; end if;
  if v_source.id=v_destination.id then raise exception 'Selecciona dos sucursales diferentes.'; end if;

  for v_item in
    select primary_product_id,quantity
    from jsonb_to_recordset(p_items) as item(primary_product_id text,quantity integer)
    order by primary_product_id
  loop
    if v_source.is_primary then
      select * into v_source_product from public.products
       where store_id=v_source.branch_store_id and id=v_item.primary_product_id for update;
    else
      select * into v_source_product from public.products
       where store_id=v_source.branch_store_id and primary_product_id=v_item.primary_product_id for update;
    end if;
    if v_destination.is_primary then
      select * into v_destination_product from public.products
       where store_id=v_destination.branch_store_id and id=v_item.primary_product_id for update;
    else
      select * into v_destination_product from public.products
       where store_id=v_destination.branch_store_id and primary_product_id=v_item.primary_product_id for update;
    end if;
    if v_source_product.id is null or v_destination_product.id is null then
      raise exception 'El artículo % no está disponible en ambas sucursales.',v_item.primary_product_id;
    end if;
    if v_source_product.stock_quantity is null or v_destination_product.stock_quantity is null then
      raise exception 'El artículo % no tiene control de existencias en ambas sucursales.',v_item.primary_product_id;
    end if;
    if v_source_product.stock_quantity<v_item.quantity then
      raise exception 'Existencias insuficientes para el artículo %: disponibles %.',v_source_product.name,v_source_product.stock_quantity;
    end if;
    if exists(
      select 1 from public.business_branch_inventory_transfers
      where group_id=v_source.group_id and status='pending'
        and source_branch_id=v_source.id and primary_product_id=v_item.primary_product_id
    ) then
      raise exception 'Ya existe una transferencia pendiente del artículo % desde esta sucursal.',v_source_product.name;
    end if;
    insert into public.business_branch_inventory_transfers(
      group_id,owner_uid,source_branch_id,destination_branch_id,primary_product_id,
      quantity,status,notes,requested_by,publish_to_storefront,storefront_category
    ) values (
      v_source.group_id,v_source.owner_uid,v_source.id,v_destination.id,v_item.primary_product_id,
      v_item.quantity,'pending',left(coalesce(trim(p_notes),''),500),v_uid,coalesce(p_publish_to_storefront,false),case when coalesce(p_publish_to_storefront,false) then nullif(left(trim(coalesce(p_storefront_category,'')),120),'') else null end
    ) returning id into v_transfer_id;
    v_ids:=array_append(v_ids,v_transfer_id);
  end loop;
  return v_ids;
end;
$function$;

revoke all on function public.request_business_branch_inventory_transfers(uuid,uuid,jsonb,text,boolean,text) from public,anon;
grant execute on function public.request_business_branch_inventory_transfers(uuid,uuid,jsonb,text,boolean,text) to authenticated;


create or replace function public.apply_branch_transfer_storefront_visibility()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_destination public.business_branches%rowtype;
  v_store public.stores%rowtype;
  v_destination_product public.products%rowtype;
  v_limit integer:=0;
  v_public_count integer:=0;
  v_category text;
  v_category_id text;
  v_feature text;
  v_match text[];
begin
  if old.status is distinct from new.status and new.status='approved' then
    select * into v_destination from public.business_branches where id=new.destination_branch_id;
    if not found then raise exception 'No se encontró la tienda de destino.'; end if;
    select * into v_store from public.stores where id=v_destination.branch_store_id for update;
    if not found then raise exception 'No se encontró la configuración de la tienda destino.'; end if;

    if v_destination.is_primary then
      select * into v_destination_product from public.products
      where store_id=v_destination.branch_store_id and id=new.primary_product_id for update;
    else
      select * into v_destination_product from public.products
      where store_id=v_destination.branch_store_id and primary_product_id=new.primary_product_id for update;
    end if;
    if not found then raise exception 'No se encontró el artículo en el inventario de destino.'; end if;

    v_category:=case when new.publish_to_storefront then nullif(trim(new.storefront_category),'') else null end;
    if new.publish_to_storefront and v_category is not null then
      select coalesce(max(nullif(replace((regexp_match(feature.value,'Hasta[[:space:]]+([0-9,]+)[[:space:]]+productos','i'))[1],',',''),'')::integer),0)
        into v_limit
      from public.platform_settings ps
      cross join lateral jsonb_array_elements(ps.subscription_plans) plan(value)
      cross join lateral jsonb_array_elements_text(plan.value->'features') feature(value)
      where ps.id='plans'
        and ((v_store.membership_plan_id is not null and plan.value->>'id'=v_store.membership_plan_id)
          or (v_store.membership_plan_id is null and plan.value->>'plan'=coalesce(v_store.plan,'free')));

      if coalesce(v_limit,0)=0 then
        select case lower(coalesce(v_store.plan,'free'))
          when 'pro' then pro_max_products
          when 'business' then business_max_products
          when 'enterprise' then enterprise_max_products
          else free_max_products
        end into v_limit
        from public.platform_settings where id='plans';
      end if;

      select count(*)::integer into v_public_count
      from public.products
      where store_id=v_destination.branch_store_id and is_public=true and id<>v_destination_product.id;

      if v_public_count<coalesce(v_limit,0) then
        select id into v_category_id from public.categories
        where store_id=v_destination.branch_store_id and lower(name)=lower(v_category)
        order by created_at limit 1;
        if v_category_id is null then
          v_category_id:='cat-'||gen_random_uuid()::text;
          insert into public.categories(id,store_id,owner_uid,is_public,name,sort_order,primary_category_id)
          values(v_category_id,v_destination.branch_store_id,v_store.owner_uid,true,v_category,0,null);
        else
          update public.categories set is_public=true,updated_at=now() where id=v_category_id;
        end if;
        update public.products set
          category=v_category,
          category_data=jsonb_set(coalesce(category_data,'{}'::jsonb),'{menuSection}',to_jsonb(v_category),true),
          is_public=true,
          updated_at=now()
        where id=v_destination_product.id;
      else
        update public.products set is_public=false,updated_at=now() where id=v_destination_product.id;
      end if;
    else
      -- Transferencia solo para inventario: nunca debe publicarse por herencia del producto de origen.
      update public.products set is_public=false,updated_at=now() where id=v_destination_product.id;
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_branch_transfer_storefront_visibility on public.business_branch_inventory_transfers;
create trigger trg_branch_transfer_storefront_visibility
after update of status on public.business_branch_inventory_transfers
for each row execute function public.apply_branch_transfer_storefront_visibility();

revoke all on function public.apply_branch_transfer_storefront_visibility() from public,anon,authenticated;
