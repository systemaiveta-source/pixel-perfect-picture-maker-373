-- WhatsShop business branches: independent store records reuse the existing order, POS and accounting ledgers.
alter table public.stores
  add column if not exists business_group_id uuid,
  add column if not exists is_business_branch boolean not null default false,
  add column if not exists primary_store_id text,
  add column if not exists membership_plan_id text;

create table if not exists public.business_branch_groups (
  id uuid primary key default gen_random_uuid(),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  primary_store_id text not null unique references public.stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.business_branches (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.business_branch_groups(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  primary_store_id text not null references public.stores(id) on delete cascade,
  branch_store_id text not null unique references public.stores(id) on delete cascade,
  branch_name text not null,
  whatsapp_number text not null default '',
  store_address text not null default '',
  city text not null default '',
  region text not null default '',
  country_code text not null default '+505',
  plan_id text not null,
  monthly_price_usd numeric(10,2) not null default 0 check (monthly_price_usd >= 0),
  status text not null default 'active' check (status in ('active','pending_payment','suspended','cancelled')),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists business_branches_one_primary_idx on public.business_branches(group_id) where is_primary=true;
create index if not exists business_branches_group_idx on public.business_branches(group_id, status);
create index if not exists business_branches_owner_idx on public.business_branches(owner_uid, primary_store_id);

create table if not exists public.branch_plan_pricing (
  plan_id text primary key,
  plan_label text not null,
  plan_price_usd numeric(10,2) not null check (plan_price_usd > 0),
  included_branches integer not null check (included_branches >= 1 and included_branches <= 100),
  additional_branch_price_usd numeric(10,2) not null check (additional_branch_price_usd >= 0),
  annual_discount_percent numeric(5,2) not null default 20 check (annual_discount_percent between 0 and 90),
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.branch_plan_pricing(plan_id,plan_label,plan_price_usd,included_branches,additional_branch_price_usd,annual_discount_percent)
values
 ('initial','Inicial',5,2,5,20),
 ('gold','Pro',10,3,10,20),
 ('pro-plus','Plan US$15',15,5,15,20),
 ('business','Empresarial',20,8,20,20),
 ('corporate','Corporativo',30,10,30,20)
on conflict(plan_id) do update set
 plan_label=excluded.plan_label,
 plan_price_usd=excluded.plan_price_usd,
 included_branches=excluded.included_branches,
 additional_branch_price_usd=excluded.additional_branch_price_usd,
 annual_discount_percent=excluded.annual_discount_percent,
 updated_at=now();

create table if not exists public.branch_promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  applies_to text not null check (applies_to in ('membership','branches','both')),
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  annual_only boolean not null default false,
  minimum_branches integer not null default 1 check (minimum_branches >= 1),
  minimum_memberships integer not null default 1 check (minimum_memberships >= 1),
  plan_ids text[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

alter table public.business_branch_groups enable row level security;
alter table public.business_branches enable row level security;
alter table public.branch_plan_pricing enable row level security;
alter table public.branch_promotions enable row level security;

drop policy if exists "branch_groups_owner_or_admin_read" on public.business_branch_groups;
create policy "branch_groups_owner_or_admin_read" on public.business_branch_groups
for select to authenticated
using (owner_uid=(select auth.uid()) or (select private.is_platform_admin()));

drop policy if exists "business_branches_owner_or_admin_read" on public.business_branches;
create policy "business_branches_owner_or_admin_read" on public.business_branches
for select to authenticated
using (owner_uid=(select auth.uid()) or (select private.is_platform_admin()));

drop policy if exists "branch_plan_pricing_authenticated_read" on public.branch_plan_pricing;
create policy "branch_plan_pricing_authenticated_read" on public.branch_plan_pricing
for select to authenticated using (enabled or (select private.is_platform_admin()));

drop policy if exists "branch_plan_pricing_admin_write" on public.branch_plan_pricing;
create policy "branch_plan_pricing_admin_write" on public.branch_plan_pricing
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

drop policy if exists "branch_promotions_admin_only" on public.branch_promotions;
create policy "branch_promotions_admin_only" on public.branch_promotions
for all to authenticated
using ((select private.is_platform_admin()))
with check ((select private.is_platform_admin()));

grant select on public.business_branch_groups, public.business_branches, public.branch_plan_pricing, public.branch_promotions to authenticated;
grant insert, update, delete on public.branch_plan_pricing, public.branch_promotions to authenticated;

-- Backfill the exact configured membership option for existing stores.
update public.stores
set membership_plan_id = case
  when coalesce(is_trial,false) then 'trial-month'
  when plan='free' then 'initial'
  when plan='pro' then 'gold'
  when plan='business' then 'business'
  when plan='enterprise' then 'corporate'
  else 'initial'
end
where membership_plan_id is null;

-- Keep the $15 option distinct from the existing $10 Pro tier while retaining
-- the same access class until a dedicated feature tier is configured.
update public.platform_settings ps
set subscription_plans = (
  select jsonb_agg(item order by ord)
  from (
    select plans.value as item, plans.ord::numeric as ord
    from jsonb_array_elements(ps.subscription_plans) with ordinality as plans(value, ord)
    where plans.value->>'id' <> 'pro-plus'
    union all
    select jsonb_build_object(
      'id','pro-plus','plan','pro','label','Plan US$15','enabled',true,
      'priceUsd',15,'durationMonths',1,'annualDiscountPercent',20,
      'description','Plan de US$15 con hasta 5 sucursales incluidas.',
      'features',coalesce((select value->'features' from jsonb_array_elements(ps.subscription_plans) as plans(value) where plans.value->>'id'='gold' limit 1),'[]'::jsonb)
    ), 3.5::numeric
  ) ordered
)
where ps.id='plans'
and not exists (select 1 from jsonb_array_elements(ps.subscription_plans) p where p->>'id'='pro-plus');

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
    to_jsonb(c) || jsonb_build_object('id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,'created_at',now(),'updated_at',now())
  )).* from public.categories c where c.store_id=v_main.id;

  insert into public.products
  select (jsonb_populate_record(
    null::public.products,
    to_jsonb(p) || jsonb_build_object(
      'id',gen_random_uuid()::text,'store_id',v_branch_store_id,'owner_uid',v_main.owner_uid,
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

create or replace function public.admin_set_business_branch_status(p_branch_id uuid,p_status text)
returns void
language plpgsql
security definer
set search_path=''
as $function$
declare v_branch public.business_branches%rowtype;
begin
  if not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  if p_status not in ('active','suspended','cancelled') then raise exception 'Estado no válido.'; end if;
  select * into v_branch from public.business_branches where id=p_branch_id for update;
  if not found or v_branch.is_primary then raise exception 'Sucursal no encontrada o no modificable.'; end if;
  update public.business_branches set status=p_status,updated_at=now() where id=p_branch_id;
  update public.stores set
    status=case when p_status='active' then 'active' when p_status='suspended' then 'suspended' else 'pending_approval' end,
    published=p_status='active',
    updated_at=now()
  where id=v_branch.branch_store_id;
  update public.store_settings set is_public=p_status='active',updated_at=now() where store_id=v_branch.branch_store_id;
  update public.categories set is_public=p_status='active',updated_at=now() where store_id=v_branch.branch_store_id;
  update public.products set is_public=p_status='active',updated_at=now() where store_id=v_branch.branch_store_id;
end;
$function$;

create or replace function public.get_business_branch_quote(p_primary_store_id text,p_branch_count integer default 1,p_annual boolean default false,p_membership_quantity integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_store public.stores%rowtype;
  v_rule public.branch_plan_pricing%rowtype;
  v_plan_id text;
  v_existing integer;
  v_additional integer;
  v_base numeric(12,2);
  v_branches numeric(12,2);
  v_discount numeric(12,2):=0;
  v_total numeric(12,2);
  v_promo public.branch_promotions%rowtype;
begin
  select * into v_store from public.stores where id=p_primary_store_id;
  if not found then raise exception 'Tienda no encontrada.'; end if;
  if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then raise exception 'No autorizado' using errcode='42501'; end if;
  v_plan_id:=coalesce(v_store.membership_plan_id,case when v_store.plan='free' then 'initial' when v_store.plan='pro' then 'gold' when v_store.plan='business' then 'business' when v_store.plan='enterprise' then 'corporate' else 'initial' end);
  select * into v_rule from public.branch_plan_pricing where plan_id=v_plan_id and enabled;
  if not found then raise exception 'No hay precios activos para este plan.'; end if;
  select count(*) into v_existing from public.business_branches where primary_store_id=p_primary_store_id and status in ('active','pending_payment');
  v_existing:=greatest(v_existing,1);
  v_additional:=greatest(coalesce(p_branch_count,1)-v_rule.included_branches,0);
  v_base:=v_rule.plan_price_usd * greatest(coalesce(p_membership_quantity,1),1);
  v_branches:=v_additional*v_rule.additional_branch_price_usd;
  for v_promo in
    select * from public.branch_promotions
    where active
      and (starts_at is null or starts_at<=now())
      and (ends_at is null or ends_at>now())
      and (cardinality(plan_ids)=0 or v_plan_id=any(plan_ids))
      and (not annual_only or p_annual)
      and p_branch_count>=minimum_branches
      and p_membership_quantity>=minimum_memberships
      and applies_to in ('both','membership','branches')
    order by created_at desc
  loop
    if v_promo.applies_to in ('membership','both') then
      if v_promo.discount_type='percent' then v_discount:=v_discount+v_base*v_promo.discount_value/100;
      else v_discount:=v_discount+least(v_base,v_promo.discount_value); end if;
    end if;
    if v_promo.applies_to in ('branches','both') then
      if v_promo.discount_type='percent' then v_discount:=v_discount+v_branches*v_promo.discount_value/100;
      else v_discount:=v_discount+least(v_branches,v_promo.discount_value); end if;
    end if;
  end loop;
  v_discount:=least(v_discount,v_base+v_branches);
  if p_annual then
    v_total:=greatest(v_base+v_branches-v_discount,0)*12*(1-v_rule.annual_discount_percent/100);
  else
    v_total:=greatest(v_base+v_branches-v_discount,0);
  end if;
  return jsonb_build_object(
    'plan_id',v_plan_id,'plan_label',v_rule.plan_label,'plan_price_usd',v_rule.plan_price_usd,
    'included_branches',v_rule.included_branches,'branch_count',p_branch_count,
    'additional_branches',v_additional,'additional_branch_price_usd',v_rule.additional_branch_price_usd,
    'membership_quantity',greatest(coalesce(p_membership_quantity,1),1),
    'membership_subtotal_usd',v_base,'branches_subtotal_usd',v_branches,
    'promotion_discount_usd',round(v_discount,2),'annual',p_annual,
    'annual_discount_percent',v_rule.annual_discount_percent,'total_usd',round(v_total,2)
  );
end;
$function$;

revoke all on function public.create_business_branch(text,text,text,text,text,text,text,text) from public, anon;
grant execute on function public.create_business_branch(text,text,text,text,text,text,text,text) to authenticated;
revoke all on function public.admin_set_business_branch_status(uuid,text) from public, anon;
grant execute on function public.admin_set_business_branch_status(uuid,text) to authenticated;
revoke all on function public.get_business_branch_quote(text,integer,boolean,integer) from public, anon;
grant execute on function public.get_business_branch_quote(text,integer,boolean,integer) to authenticated;
