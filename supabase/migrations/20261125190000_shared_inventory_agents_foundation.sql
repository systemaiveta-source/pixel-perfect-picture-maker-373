-- WhatsShop: agentes vinculados e base de inventario compartido.
-- Seguro para datos existentes: stock_quantity queda NULL hasta que el dueño registre
-- la cantidad real. Esta migración agrega los límites del plan Corporativo y la tabla de agentes.

alter table public.platform_settings
  add column if not exists enterprise_max_products integer not null default 5000
  check (enterprise_max_products > 0),
  add column if not exists enterprise_max_storage_mb integer not null default 2048
  check (enterprise_max_storage_mb > 0);

alter table public.products
  add column if not exists stock_quantity integer null
  check (stock_quantity is null or stock_quantity >= 0);

alter table public.stores
  add column if not exists parent_store_id text null references public.stores(id) on delete cascade,
  add column if not exists agent_id uuid null;

alter table public.orders
  add column if not exists agent_id uuid null;

create table if not exists public.store_agents (
  id uuid primary key default gen_random_uuid(),
  owner_uid uuid not null references auth.users(id) on delete cascade,
  owner_store_id text not null references public.stores(id) on delete cascade,
  agent_store_id text not null unique references public.stores(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 100),
  whatsapp_number text not null check (char_length(whatsapp_number) between 7 and 25),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_store_id, whatsapp_number),
  unique (agent_store_id, id)
);

alter table public.stores
  add constraint stores_agent_id_fk
  foreign key (agent_id) references public.store_agents(id) on delete set null;

alter table public.orders
  add constraint orders_agent_id_fk
  foreign key (agent_id) references public.store_agents(id) on delete set null;

create index if not exists store_agents_owner_store_idx
  on public.store_agents(owner_store_id, active);
create index if not exists orders_agent_created_idx
  on public.orders(agent_id, created_at desc);
create index if not exists products_stock_idx
  on public.products(store_id, stock_quantity);

alter table public.store_agents enable row level security;

drop policy if exists store_agents_owner_read on public.store_agents;
create policy store_agents_owner_read on public.store_agents
  for select to authenticated
  using (owner_uid = (select auth.uid()) or private.is_platform_admin());

drop policy if exists store_agents_owner_insert on public.store_agents;
create policy store_agents_owner_insert on public.store_agents
  for insert to authenticated
  with check (
    owner_uid = (select auth.uid())
    and private.owns_store(owner_store_id)
    and exists (
      select 1 from public.stores s
      where s.id = owner_store_id
        and s.owner_uid = (select auth.uid())
        and s.parent_store_id is null
    )
  );

drop policy if exists store_agents_owner_update on public.store_agents;
create policy store_agents_owner_update on public.store_agents
  for update to authenticated
  using (owner_uid = (select auth.uid()) or private.is_platform_admin())
  with check (owner_uid = (select auth.uid()) or private.is_platform_admin());

drop policy if exists store_agents_owner_delete on public.store_agents;
create policy store_agents_owner_delete on public.store_agents
  for delete to authenticated
  using (owner_uid = (select auth.uid()) or private.is_platform_admin());


-- Mantiene el estado visible sincronizado con la cantidad registrada.
-- NULL significa que el propietario aún no configuró control numérico.
create or replace function public.sync_product_stock_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.stock_quantity is not null then
    new.stock_status := case
      when new.stock_quantity = 0 then 'out_of_stock'
      else 'in_stock'
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists products_sync_stock_status on public.products;
create trigger products_sync_stock_status
  before insert or update of stock_quantity on public.products
  for each row execute function public.sync_product_stock_status();

-- El catálogo público no revela productos marcados como agotados.
-- Los propietarios y administradores conservan acceso a todo su inventario.
drop policy if exists products_public_read on public.products;
drop policy if exists products_read_public_or_owner on public.products;
create policy products_read_public_or_owner on public.products
  for select
  using (
    (
      is_public
      and stock_status <> 'out_of_stock'
      and (stock_quantity is null or stock_quantity > 0)
      and private.store_is_public(store_id)
    )
    or owner_uid = (select auth.uid())
    or private.is_platform_admin()
  );

drop trigger if exists store_agents_set_updated_at on public.store_agents;
create trigger store_agents_set_updated_at
  before update on public.store_agents
  for each row execute function public.set_updated_at();

-- La app debe crear la tienda del agente, copiar su configuración visual,
-- resolver productos desde owner_store_id y asignar agent_id al pedido.
-- El descuento de stock se implementará mediante una RPC transaccional antes
-- de habilitar pedidos con inventario cuantificado.

-- Habilita el nuevo nivel de suscripcion sin cambiar planes existentes.
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check
  check (plan in ('free','pro','business','enterprise'));

alter table public.stores drop constraint if exists stores_plan_check;
alter table public.stores add constraint stores_plan_check
  check (plan in ('free','pro','business','enterprise'));

alter table public.payment_requests drop constraint if exists payment_requests_plan_check;
alter table public.payment_requests add constraint payment_requests_plan_check
  check (plan in ('pro','business','enterprise'));

-- La app consulta los agentes autenticada; las escrituras quedan en las RPC.
revoke all on table public.store_agents from public, anon;
grant select on table public.store_agents to authenticated;
