-- Fixed NIO commissions for promoter-attributed WhatsShop store subscriptions.
-- Directory registrations use a separate workflow and are intentionally excluded.

create table if not exists public.sales_agent_store_plan_commissions (
  subscription_plan_id text primary key
    check (subscription_plan_id in ('initial', 'gold', 'business', 'corporate')),
  plan_label text not null,
  commission_amount_nio numeric(12,2) not null
    check (commission_amount_nio >= 0 and commission_amount_nio <= 1000000),
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.sales_agent_store_plan_commissions enable row level security;
revoke all on public.sales_agent_store_plan_commissions from anon, authenticated;
grant select on public.sales_agent_store_plan_commissions to authenticated;

drop policy if exists "Platform admins read store plan commissions" on public.sales_agent_store_plan_commissions;
create policy "Platform admins read store plan commissions"
on public.sales_agent_store_plan_commissions
for select to authenticated
using (coalesce(private.is_platform_admin(), false));

insert into public.sales_agent_store_plan_commissions
  (subscription_plan_id, plan_label, commission_amount_nio)
values
  ('initial', 'Tienda', 15),
  ('gold', 'Tienda + POS', 20),
  ('business', 'Tienda + POS + contabilidad', 30),
  ('corporate', 'Empresarial completo', 50)
on conflict (subscription_plan_id) do nothing;

alter table public.sales_agent_commissions
  add column if not exists commission_amount_nio numeric(12,2) not null default 0,
  add column if not exists commission_package_id text,
  add column if not exists commission_package_label text;

do $realtime$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sales_agent_store_plan_commissions'
  ) then
    alter publication supabase_realtime add table public.sales_agent_store_plan_commissions;
  end if;
end;
$realtime$;

create or replace function public.admin_save_sales_agent_store_plan_commissions(p_commissions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item jsonb;
  v_plan_id text;
  v_amount numeric(12,2);
  v_label text;
  v_active boolean;
  v_saved integer := 0;
  v_seen text[] := array[]::text[];
begin
  if auth.uid() is null or not coalesce(private.is_platform_admin(), false) then
    raise exception 'Solo el administrador general puede modificar las comisiones de tiendas.'
      using errcode = '42501';
  end if;
  if jsonb_typeof(p_commissions) is distinct from 'array' then
    raise exception 'Debes enviar la configuración de los cuatro paquetes de tienda.';
  end if;
  if jsonb_array_length(p_commissions) <> 4 then
    raise exception 'Debes enviar exactamente cuatro paquetes de tienda.';
  end if;

  for v_item in select value from jsonb_array_elements(p_commissions)
  loop
    v_plan_id := v_item->>'subscription_plan_id';
    if v_plan_id is null or v_plan_id not in ('initial', 'gold', 'business', 'corporate') then
      raise exception 'El paquete de tienda indicado no es válido.';
    end if;
    if v_plan_id = any(v_seen) then
      raise exception 'No puedes repetir un paquete de tienda.';
    end if;
    v_seen := array_append(v_seen, v_plan_id);

    begin
      v_amount := (v_item->>'commission_amount_nio')::numeric;
    exception when others then
      raise exception 'El monto de comisión del paquete % no es válido.', v_plan_id;
    end;
    if v_amount < 0 or v_amount > 1000000 then
      raise exception 'El monto de comisión debe estar entre C$0 y C$1,000,000.';
    end if;

    select plan_label into v_label
    from public.sales_agent_store_plan_commissions
    where subscription_plan_id = v_plan_id;
    if not found then
      raise exception 'No existe la configuración del paquete %.', v_plan_id;
    end if;
    v_active := coalesce((v_item->>'is_active')::boolean, true);

    update public.sales_agent_store_plan_commissions
    set commission_amount_nio = v_amount,
        is_active = v_active,
        updated_at = now(),
        updated_by = auth.uid()
    where subscription_plan_id = v_plan_id;
    v_saved := v_saved + 1;
  end loop;

  if v_saved <> 4 then
    raise exception 'No se guardaron los cuatro paquetes de tienda.';
  end if;
  return jsonb_build_object('saved', v_saved);
end;
$function$;

revoke all on function public.admin_save_sales_agent_store_plan_commissions(jsonb) from public, anon;
grant execute on function public.admin_save_sales_agent_store_plan_commissions(jsonb) to authenticated;

-- Keep the existing payment approval workflow atomic. A fixed commission is
-- recorded only for an approved store subscription linked to a sales agent.
-- The commission is snapshotted in NIO; its USD equivalent (at C$37/USD)
-- preserves compatibility with the existing withdrawal ledger.
do $patch$
declare
  v_def text;
  v_old_declaration text := $old$
 v_agent_id uuid; v_percent numeric(5,2); v_store public.stores%rowtype;
$old$;
  v_new_declaration text := $new$
 v_agent_id uuid; v_percent numeric(5,2); v_store public.stores%rowtype;
 v_commission_nio numeric(12,2); v_commission_label text;
$new$;
  v_old_block text := $old$
 select r.agent_id into v_agent_id from public.sales_agent_referrals r where r.store_id=v_req.store_id;
 if v_agent_id is not null then
  select c.commission_percent into v_percent from public.sales_agent_default_commissions c where lower(c.plan)=lower(v_req.plan);
  if not found then select c.commission_percent into v_percent from public.sales_agent_plan_commissions c where c.agent_id=v_agent_id and lower(c.plan)=lower(v_req.plan); end if;
  if coalesce(v_percent,0)>0 then
   insert into public.sales_agent_commissions(agent_id,payment_request_id,store_id,amount_usd,commission_percent,commission_amount_usd,status)
   values(v_agent_id,p_request_id,v_req.store_id,v_req.amount_usd,v_percent,round(v_req.amount_usd*v_percent/100,2),'available')
   on conflict(payment_request_id) do nothing;
  end if;
 end if;
$old$;
  v_new_block text := $new$
 select r.agent_id into v_agent_id
 from public.sales_agent_referrals r
 where r.store_id = v_req.store_id;

 if v_agent_id is not null
    and v_req.request_type = 'subscription'
    and coalesce(v_req.subscription_plan_id, '') <> '' then
  select c.commission_amount_nio, c.plan_label
    into v_commission_nio, v_commission_label
  from public.sales_agent_store_plan_commissions c
  where c.subscription_plan_id = v_req.subscription_plan_id
    and c.is_active = true;

  if found and coalesce(v_commission_nio, 0) > 0 then
   insert into public.sales_agent_commissions(
     agent_id, payment_request_id, store_id, amount_usd,
     commission_percent, commission_amount_usd, commission_amount_nio,
     commission_package_id, commission_package_label, status
   )
   values(
     v_agent_id, p_request_id, v_req.store_id, v_req.amount_usd,
     0, round(v_commission_nio / 37.0, 2), v_commission_nio,
     v_req.subscription_plan_id, v_commission_label, 'available'
   )
   on conflict(payment_request_id) do nothing;
  end if;
 end if;
$new$;
begin
  v_def := pg_get_functiondef('public.admin_approve_payment_request(uuid)'::regprocedure);
  if position(v_old_declaration in v_def) > 0 then
    v_def := replace(v_def, v_old_declaration, v_new_declaration);
  elsif position('v_commission_nio numeric(12,2)' in v_def) = 0 then
    raise exception 'No se encontró la declaración esperada en admin_approve_payment_request.';
  end if;

  if position(v_old_block in v_def) > 0 then
    v_def := replace(v_def, v_old_block, v_new_block);
  elsif position('sales_agent_store_plan_commissions' in v_def) = 0 then
    raise exception 'No se encontró el bloque esperado de cálculo de comisión de promotor.';
  end if;

  execute v_def;
end;
$patch$;
