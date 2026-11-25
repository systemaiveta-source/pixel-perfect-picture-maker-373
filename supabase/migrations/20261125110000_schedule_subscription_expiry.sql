create extension if not exists pg_cron with schema pg_catalog;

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
  select pg_catalog.array_agg(s.id)
    into v_store_ids
  from public.stores s
  where s.subscription_expires_at is not null
    and s.subscription_expires_at <= pg_catalog.now()
    and s.status = 'active';

  if v_store_ids is null then
    return 0;
  end if;

  update public.stores
  set status = 'suspended',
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

  update public.profiles
  set plan = 'free', updated_at = pg_catalog.now()
  where subscription_expires_at is not null
    and subscription_expires_at <= pg_catalog.now();

  return v_count;
end;
$$;

revoke all on function public.expire_catalog_subscriptions() from public;
revoke all on function public.expire_catalog_subscriptions() from anon;
revoke all on function public.expire_catalog_subscriptions() from authenticated;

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
    '0 * * * *',
    'select public.expire_catalog_subscriptions();'
  );
end;
$$;
