
alter table public.products add column if not exists primary_product_id text;
alter table public.categories add column if not exists primary_category_id text;
create index if not exists products_primary_product_id_idx on public.products(primary_product_id) where primary_product_id is not null;
create index if not exists categories_primary_category_id_idx on public.categories(primary_category_id) where primary_category_id is not null;

create or replace function public.create_business_branch(
  p_primary_store_id text,
  p_branch_name text,
  p_branch_slug text,
  p_whatsapp_number text,
  p_store_address text default '',
  p_city text default '',
  p_region text default '',
  p_country_code text default '+505'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_main public.stores%rowtype;
  v_group_id uuid;
  v_branch_id uuid;
  v_branch_store_id text;
  v_plan_id text;
  v_rule public.branch_plan_pricing%rowtype;
  v_count integer;
  v_monthly_price numeric(10,2);
  v_status text;
  v_new_store public.stores%rowtype;
  v_settings public.store_settings%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode='42501'; end if;
  select * into v_main from public.stores
   where id=p_primary_store_id and parent_store_id is null and coalesce(is_business_branch,false)=false
   for update;
  if not found then raise exception 'Tienda principal no encontrada.'; end if;
  if v_main.owner_uid<>v_uid and not coalesce(private.is_platform_admin(),false) then
    raise exception 'No tienes permiso para administrar esta empresa.' using errcode='42501';
  end if;
  if v_main.subscription_expires_at is not null and v_main.subscription_expires_at<=now() then
    raise exception 'La membresía de la tienda principal está vencida.';
  end if;
  if length(trim(coalesce(p_branch_name,'')))<2 or length(trim(p_branch_name))>80 then
    raise exception 'El nombre de la sucursal debe tener entre 2 y 80 caracteres.';
  end if;
  if p_branch_slug !~ '^[a-z0-9-]{3,60}$' then raise exception 'El enlace de sucursal no es válido.'; end if;
  if exists(select 1 from public.stores where id=p_branch_slug or slug=p_branch_slug) then
    raise exception 'Ese enlace ya está ocupado. Elige otro.';
  end if;
  if length(regexp_replace(coalesce(p_whatsapp_number,''),'[^0-9]','','g'))<7 then
    raise exception 'Agrega un número de WhatsApp válido para esta sucursal.';
  end if;

  v_plan_id := coalesce(v_main.membership_plan_id,
    case when v_main.plan='free' then 'initial' when v_main.plan='pro' then 'gold'
         when v_main.plan='business' then 'business' when v_main.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled=true;
  if not found then raise exception 'El plan actual no tiene una configuración de sucursales activa.'; end if;

  v_group_id := v_main.business_group_id;
  if v_group_id is null then
    v_group_id := gen_random_uuid();
    insert into public.business_branch_groups(id,owner_uid,primary_store_id)
    values(v_group_id,v_main.owner_uid,v_main.id);
    update public.stores set business_group_id=v_group_id, membership_plan_id=v_plan_id where id=v_main.id;
    insert into public.business_branches(
      group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,
      store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary
    ) values (
      v_group_id,v_main.owner_uid,v_main.id,v_main.id,v_main.store_name,v_main.whatsapp_number,
      v_main.store_address,v_main.city,v_main.region,v_main.store_country_code,v_plan_id,0,'active',true
    );
  end if;

  select count(*) into v_count from public.business_branches
    where group_id=v_group_id and status in ('active','pending_payment');
  v_monthly_price := case when v_count < v_rule.included_branches then 0 else v_rule.additional_branch_price_usd end;
  v_status := case when v_monthly_price=0 then 'active' else 'pending_payment' end;
  v_branch_store_id := p_branch_slug;
  v_branch_id := gen_random_uuid();

  insert into public.stores
  select (jsonb_populate_record(
    null::public.stores,
    to_jsonb(v_main) || jsonb_build_object(
      'id',v_branch_store_id,'slug',p_branch_slug,'store_name',trim(p_branch_name),
      'whatsapp_number',trim(p_whatsapp_number),'store_address',coalesce(trim(p_store_address),''),
      'city',coalesce(trim(p_city),''),'region',coalesce(trim(p_region),''),
      'store_country_code',coalesce(nullif(trim(p_country_code),''),v_main.store_country_code),
      'country_code',coalesce(nullif(trim(p_country_code),''),v_main.country_code),
      'published',v_status='active',
      'status',case when v_status='active' then 'active' else 'pending_approval' end,
      'business_group_id',v_group_id,'is_business_branch',true,'primary_store_id',v_main.id,
      'membership_plan_id',v_plan_id,'parent_store_id',null,'agent_id',null,
      'products_count',v_main.products_count,'orders_count',0,
      'created_at',now(),'updated_at',now()
    )
  )).*;

  insert into public.store_settings
  select (jsonb_populate_record(
    null::public.store_settings,
    to_jsonb(ss) || jsonb_build_object('store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'is_public',v_status='active')
  )).* from public.store_settings ss where ss.store_id=v_main.id;

  insert into public.categories
  select (jsonb_populate_record(
    null::public.categories,
    to_jsonb(c) || jsonb_build_object('id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'primary_category_id',c.id,'created_at',now(),'updated_at',now())
  )).* from public.categories c where c.store_id=v_main.id;

  insert into public.products
  select (jsonb_populate_record(
    null::public.products,
    to_jsonb(p) || jsonb_build_object(
      'id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'primary_product_id',p.id,
      'stock_quantity',case when p.stock_quantity is null then null else 0 end,
      'stock_status',case when p.stock_quantity is null then p.stock_status else 'out_of_stock' end,
      'created_at',now(),'updated_at',now()
    )
  )).* from public.products p where p.store_id=v_main.id;

  insert into public.business_branches(
    id,group_id,owner_uid,primary_store_id,branch_store_id,branch_name,whatsapp_number,
    store_address,city,region,country_code,plan_id,monthly_price_usd,status,is_primary
  ) values (
    v_branch_id,v_group_id,v_main.owner_uid,v_main.id,v_branch_store_id,trim(p_branch_name),
    trim(p_whatsapp_number),coalesce(trim(p_store_address),''),coalesce(trim(p_city),''),
    coalesce(trim(p_region),''),coalesce(nullif(trim(p_country_code),''),v_main.store_country_code),
    v_plan_id,v_monthly_price,v_status,false
  );

  return jsonb_build_object(
    'branch_id',v_branch_id,'store_id',v_branch_store_id,'slug',p_branch_slug,
    'branch_name',trim(p_branch_name),'monthly_price_usd',v_monthly_price,
    'status',v_status,'included_branches',v_rule.included_branches,
    'branch_count',v_count+1,'plan_id',v_plan_id
  );
end;
$function$;



create or replace function public.sync_primary_product_to_business_branches()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_is_branch boolean;
  v_branch record;
begin
  if tg_op='DELETE' then
    select coalesce(is_business_branch,false) into v_is_branch from public.stores where id=old.store_id;
  else
    select coalesce(is_business_branch,false) into v_is_branch from public.stores where id=new.store_id;
  end if;
  if coalesce(v_is_branch,true) then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;

  for v_branch in
    select b.branch_store_id,b.status
    from public.business_branches b
    where b.primary_store_id=case when tg_op='DELETE' then old.store_id else new.store_id end
      and not b.is_primary and b.status in ('active','pending_payment')
  loop
    if tg_op='INSERT' then
      insert into public.products
      select (jsonb_populate_record(
        null::public.products,
        to_jsonb(new) || jsonb_build_object(
          'id',gen_random_uuid()::text,'store_id',v_branch.branch_store_id,
          'owner_uid',new.owner_uid,'primary_product_id',new.id,
          'stock_quantity',case when new.stock_quantity is null then null else 0 end,
          'stock_status',case when new.stock_quantity is null then new.stock_status else 'out_of_stock' end,
          'is_public',v_branch.status='active' and new.is_public,
          'created_at',now(),'updated_at',now()
        )
      )).*;
    elsif tg_op='UPDATE' then
      update public.products bp set
        is_public=(v_branch.status='active' and new.is_public),
        name=new.name,category=new.category,price=new.price,compare_at_price=new.compare_at_price,
        description=new.description,image_url=new.image_url,gallery_urls=new.gallery_urls,
        variants=new.variants,sku=new.sku,featured=new.featured,
        consultations_count=new.consultations_count,category_data=new.category_data,
        restaurant_extras=new.restaurant_extras,
        stock_status=case when bp.stock_quantity is null then new.stock_status
          when bp.stock_quantity>0 then 'in_stock' else 'out_of_stock' end,
        updated_at=now()
      where bp.store_id=v_branch.branch_store_id and bp.primary_product_id=new.id;
    elsif tg_op='DELETE' then
      update public.products set is_public=false,stock_status='out_of_stock',updated_at=now()
      where store_id=v_branch.branch_store_id and primary_product_id=old.id;
    end if;
  end loop;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;

drop trigger if exists sync_primary_product_to_business_branches_trigger on public.products;
create trigger sync_primary_product_to_business_branches_trigger
after insert or update or delete on public.products
for each row execute function public.sync_primary_product_to_business_branches();

create or replace function public.sync_primary_category_to_business_branches()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_is_branch boolean;
  v_branch record;
begin
  if tg_op='DELETE' then
    select coalesce(is_business_branch,false) into v_is_branch from public.stores where id=old.store_id;
  else
    select coalesce(is_business_branch,false) into v_is_branch from public.stores where id=new.store_id;
  end if;
  if coalesce(v_is_branch,true) then
    if tg_op='DELETE' then return old; else return new; end if;
  end if;
  for v_branch in
    select b.branch_store_id,b.status
    from public.business_branches b
    where b.primary_store_id=case when tg_op='DELETE' then old.store_id else new.store_id end
      and not b.is_primary and b.status in ('active','pending_payment')
  loop
    if tg_op='INSERT' then
      insert into public.categories
      select (jsonb_populate_record(
        null::public.categories,
        to_jsonb(new) || jsonb_build_object(
          'id',gen_random_uuid()::text,'store_id',v_branch.branch_store_id,
          'owner_uid',new.owner_uid,'primary_category_id',new.id,
          'is_public',v_branch.status='active' and new.is_public,
          'created_at',now(),'updated_at',now()
        )
      )).*;
    elsif tg_op='UPDATE' then
      update public.categories bc set
        name=new.name,sort_order=new.sort_order,
        is_public=(v_branch.status='active' and new.is_public),
        updated_at=now()
      where bc.store_id=v_branch.branch_store_id and bc.primary_category_id=new.id;
    elsif tg_op='DELETE' then
      update public.categories set is_public=false,updated_at=now()
      where store_id=v_branch.branch_store_id and primary_category_id=old.id;
    end if;
  end loop;
  if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;

drop trigger if exists sync_primary_category_to_business_branches_trigger on public.categories;
create trigger sync_primary_category_to_business_branches_trigger
after insert or update or delete on public.categories
for each row execute function public.sync_primary_category_to_business_branches();

revoke all on function public.sync_primary_product_to_business_branches() from public,anon,authenticated;
revoke all on function public.sync_primary_category_to_business_branches() from public,anon,authenticated;
