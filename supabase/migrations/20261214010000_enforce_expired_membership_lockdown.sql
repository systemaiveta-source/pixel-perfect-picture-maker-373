-- WhatsShop: enforce membership expiry across every store-owned write path.

-- Keep persisted membership plans aligned with the public defaults. Internal inventory
-- is not a plan entitlement; catalog image/storage limits remain independent.
update public.platform_settings ps
   set subscription_plans = (
     select pg_catalog.jsonb_agg(
       case plan_item->>'id'
         when 'trial-month' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '1'::jsonb),
               '{annualDiscountPercent}', '0'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           )
         when 'initial' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '5'::jsonb),
               '{annualDiscountPercent}', '20'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           )
         when 'gold' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '15'::jsonb),
               '{annualDiscountPercent}', '20'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           ) || pg_catalog.jsonb_build_object('label', 'Pro', 'enabled', true)
         when 'pro-plus' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '15'::jsonb),
               '{annualDiscountPercent}', '20'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           ) || pg_catalog.jsonb_build_object(
             'label', 'Plan US$15 (legado)',
             'description', 'Opción anterior desactivada para nuevas contrataciones.',
             'enabled', false
           )
         when 'business' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '25'::jsonb),
               '{annualDiscountPercent}', '20'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           )
         when 'corporate' then
           pg_catalog.jsonb_set(
             pg_catalog.jsonb_set(
               pg_catalog.jsonb_set(plan_item, '{priceUsd}', '35'::jsonb),
               '{annualDiscountPercent}', '20'::jsonb
             ),
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           )
         else
           pg_catalog.jsonb_set(
             plan_item,
             '{features}',
             coalesce((
               select pg_catalog.jsonb_agg(feature_item order by feature_ordinality)
                 from pg_catalog.jsonb_array_elements(plan_item->'features')
                      with ordinality as f(feature_item, feature_ordinality)
                where feature_item #>> '{}' <> 'Productos e inventario ilimitados'
             ), '[]'::jsonb)
           )
       end
       order by plan_ordinality
     )
       from pg_catalog.jsonb_array_elements(ps.subscription_plans)
            with ordinality as p(plan_item, plan_ordinality)
   ),
       updated_at = pg_catalog.now()
 where ps.id = 'plans'
   and pg_catalog.jsonb_typeof(ps.subscription_plans) = 'array';

-- Payment requests and verification documents remain writable so owners can submit renewal proofs.
-- POS and accounting are intentionally blocked after expiry, like all other store operations.

create or replace function public.expire_catalog_subscriptions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_ids text[];
  v_count integer := 0;
begin
  perform pg_catalog.set_config('whatsapp.expiry_job', 'true', true);

  select pg_catalog.array_agg(s.id)
    into v_store_ids
  from public.stores s
  where s.subscription_expires_at is not null
    and s.subscription_expires_at <= pg_catalog.now()
    and (s.status <> 'suspended' or s.membership_status is distinct from 'suspended');

  if v_store_ids is null then
    perform pg_catalog.set_config('whatsapp.expiry_job', 'false', true);
    return 0;
  end if;

  update public.stores
     set status = 'suspended',
         membership_status = 'suspended',
         membership_reason = 'subscription_expired',
         published = false,
         updated_at = pg_catalog.now()
   where id = any(v_store_ids);

  get diagnostics v_count = row_count;

  update public.store_settings
     set is_public = false, updated_at = pg_catalog.now()
   where store_id = any(v_store_ids);

  update public.categories
     set is_public = false, updated_at = pg_catalog.now()
   where store_id = any(v_store_ids);

  update public.products
     set is_public = false, updated_at = pg_catalog.now()
   where store_id = any(v_store_ids);

  update public.profiles p
     set plan = 'free', updated_at = pg_catalog.now()
   where p.subscription_expires_at is not null
     and p.subscription_expires_at <= pg_catalog.now();

  perform pg_catalog.set_config('whatsapp.expiry_job', 'false', true);
  return v_count;
end;
$$;

-- Keep storefront suspension close to the exact expiry time. The database write
-- guard below remains authoritative even between scheduled runs.
do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'expire_whatsapp_subscriptions'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'expire_whatsapp_subscriptions',
    '* * * * *',
    'select public.expire_catalog_subscriptions();'
  );
end;
$$;

-- Existing guard function checks subscription_expires_at and raises 42501 for
-- every non-admin write after expiry. The scheduled expiry routine uses a transaction-local
-- flag so it can safely suspend storefront visibility without weakening user write checks.
create or replace function public.enforce_store_membership_write_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_store_id text;
  v_expires_at timestamptz;
  v_admin boolean := coalesce(private.is_platform_admin(), false);
begin
  if v_admin
     or coalesce(auth.role(), '') = 'service_role'
     or coalesce(pg_catalog.current_setting('whatsapp.expiry_job', true), 'false') = 'true' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_table_name = 'stores' then
    v_store_id := case when tg_op = 'DELETE' then old.id else new.id end;
  else
    v_store_id := coalesce(
      case when tg_op <> 'INSERT' then to_jsonb(old)->>'store_id' end,
      case when tg_op <> 'DELETE' then to_jsonb(new)->>'store_id' end
    );
  end if;

  if v_store_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  select s.subscription_expires_at
    into v_expires_at
    from public.stores s
   where s.id = v_store_id;

  if v_expires_at is not null and v_expires_at <= pg_catalog.now() then
    raise exception 'La membresía de esta tienda venció. Solo puedes consultar y enviar el comprobante de renovación; todas las operaciones están suspendidas hasta la aprobación del pago.'
      using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

-- Attach the guard to all store-owned tables,
-- including POS and accounting tables. Renewal payment/document submission is
-- excluded so the suspended owner can pay and request reactivation.
do $$
declare
  v_table record;
begin
  for v_table in
    select distinct c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and c.column_name = 'store_id'
       and t.table_type = 'BASE TABLE'
       and c.table_name not in ('payment_requests', 'store_verification_documents')
  loop
    execute format(
      'drop trigger if exists enforce_membership_write_all on public.%I',
      v_table.table_name
    );
    execute format(
      'create trigger enforce_membership_write_all
         before insert or update or delete on public.%I
         for each row execute function public.enforce_store_membership_write_access()',
      v_table.table_name
    );
  end loop;
end;
$$;

-- Older migrations attached a differently named guard to
-- store_verification_documents. Remove that legacy trigger so expired owners
-- can still submit renewal documents. Keep renewal payment requests writable too.
do $membership$
declare
  v_table text;
begin
  foreach v_table in array array['payment_requests', 'store_verification_documents'] loop
    if pg_catalog.to_regclass(pg_catalog.format('public.%I', v_table)) is not null then
      execute pg_catalog.format(
        'drop trigger if exists enforce_membership_write_%I on public.%I',
        v_table, v_table
      );
      execute pg_catalog.format(
        'drop trigger if exists enforce_membership_write_all on public.%I',
        v_table, v_table
      );
    end if;
  end loop;
end;
$membership$;


-- Prevent catalog image uploads/changes once the owner's store memberships have
-- all expired. Renewal documents use their separate bucket and remain available.
drop policy if exists "catalog_media_owner_upload" on storage.objects;
create policy "catalog_media_owner_upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'catalog-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      (storage.foldername(name))[2] = 'subscription-receipts'
      or exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
      )
    )
  );

drop policy if exists "catalog_media_owner_update" on storage.objects;
create policy "catalog_media_owner_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'catalog-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  )
  with check (
    bucket_id = 'catalog-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  );

drop policy if exists "catalog_media_owner_delete" on storage.objects;
create policy "catalog_media_owner_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'catalog-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  );


-- Advertising assets and paid-ad receipts are also store-owner operations.
drop policy if exists "advertising_banners_owner_upload" on storage.objects;
create policy "advertising_banners_owner_upload"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'advertising-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  );

drop policy if exists "advertising_banners_owner_update" on storage.objects;
create policy "advertising_banners_owner_update"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'advertising-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  )
  with check (
    bucket_id = 'advertising-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  );

drop policy if exists "advertising_banners_owner_delete" on storage.objects;
create policy "advertising_banners_owner_delete"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'advertising-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.stores s
       where s.owner_uid = auth.uid()
         and s.status = 'active'
         and (s.subscription_expires_at is null or s.subscription_expires_at > pg_catalog.now())
    )
  );

