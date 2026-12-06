create unique index if not exists products_branch_primary_mapping_unique on public.products(store_id,primary_product_id) where primary_product_id is not null;
create unique index if not exists categories_branch_primary_mapping_unique on public.categories(store_id,primary_category_id) where primary_category_id is not null;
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
        stock_quantity=case when bp.stock_quantity is null and new.stock_quantity is not null then 0 else bp.stock_quantity end,
        stock_status=case when coalesce(bp.stock_quantity,case when new.stock_quantity is null then null else 0 end) is null then new.stock_status
          when coalesce(bp.stock_quantity,0)>0 then 'in_stock' else 'out_of_stock' end,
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
