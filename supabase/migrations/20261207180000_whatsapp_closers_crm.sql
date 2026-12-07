-- WhatsShop digital closers CRM and national commercial directory
create table if not exists public.whatsapp_closers (
  id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null, status text not null default 'active' check(status in ('active','paused','disabled')),
  categories text[] not null default '{}', departments text[] not null default '{}',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.whatsapp_directory_imports (
  id uuid primary key default gen_random_uuid(), source_name text not null, source_url text,
  permission_basis text not null, imported_by uuid not null references auth.users(id),
  row_count integer not null default 0, accepted_count integer not null default 0, rejected_count integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.whatsapp_business_leads (
  id uuid primary key default gen_random_uuid(), business_name text not null, category text, department text, municipality text,
  address text, phone text, whatsapp text, website_url text, catalog_url text, facebook_url text, instagram_url text,
  source_name text not null, source_url text, source_import_id uuid references public.whatsapp_directory_imports(id) on delete set null,
  contact_basis text not null default 'public_business_contact', assigned_closer_id uuid references public.whatsapp_closers(id) on delete set null,
  status text not null default 'new' check(status in ('new','pending','no_answer','contacted','interested','follow_up','converted','not_interested','do_not_contact')),
  next_follow_up_at timestamptz, last_contacted_at timestamptz, notes text, normalized_phone text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists whatsapp_business_leads_phone_name_uq on public.whatsapp_business_leads(normalized_phone,business_name);
create index if not exists whatsapp_business_leads_assignment_idx on public.whatsapp_business_leads(assigned_closer_id,status,department,category);
create table if not exists public.whatsapp_lead_interactions (
  id uuid primary key default gen_random_uuid(), lead_id uuid not null references public.whatsapp_business_leads(id) on delete cascade,
  closer_id uuid not null references public.whatsapp_closers(id) on delete cascade, outcome text not null, notes text,
  follow_up_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.whatsapp_sales_scripts (
  id uuid primary key default gen_random_uuid(), title text not null, category text, body text not null,
  is_active boolean not null default true, updated_by uuid references auth.users(id), updated_at timestamptz not null default now()
);
create or replace function public.is_whatsapp_closer() returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.whatsapp_closers c where c.user_id=auth.uid() and c.status='active'); $$;
alter table public.whatsapp_closers enable row level security;
alter table public.whatsapp_directory_imports enable row level security;
alter table public.whatsapp_business_leads enable row level security;
alter table public.whatsapp_lead_interactions enable row level security;
alter table public.whatsapp_sales_scripts enable row level security;
drop policy if exists whatsapp_closers_admin_all on public.whatsapp_closers;
create policy whatsapp_closers_admin_all on public.whatsapp_closers for all to authenticated using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists whatsapp_closers_self_read on public.whatsapp_closers;
create policy whatsapp_closers_self_read on public.whatsapp_closers for select to authenticated using(user_id=auth.uid());
drop policy if exists whatsapp_imports_admin_all on public.whatsapp_directory_imports;
create policy whatsapp_imports_admin_all on public.whatsapp_directory_imports for all to authenticated using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists whatsapp_leads_admin_all on public.whatsapp_business_leads;
create policy whatsapp_leads_admin_all on public.whatsapp_business_leads for all to authenticated using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists whatsapp_leads_closer_insert on public.whatsapp_business_leads;
create policy whatsapp_leads_closer_insert on public.whatsapp_business_leads for insert to authenticated with check(assigned_closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active'));
drop policy if exists whatsapp_leads_closer_read on public.whatsapp_business_leads;
create policy whatsapp_leads_closer_read on public.whatsapp_business_leads for select to authenticated using(assigned_closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active'));
drop policy if exists whatsapp_leads_closer_update on public.whatsapp_business_leads;
create policy whatsapp_leads_closer_update on public.whatsapp_business_leads for update to authenticated using(assigned_closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active')) with check(assigned_closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active') or (assigned_closer_id is null and status='do_not_contact'));
drop policy if exists whatsapp_interactions_admin_all on public.whatsapp_lead_interactions;
create policy whatsapp_interactions_admin_all on public.whatsapp_lead_interactions for all to authenticated using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists whatsapp_interactions_closer_all on public.whatsapp_lead_interactions;
create policy whatsapp_interactions_closer_all on public.whatsapp_lead_interactions for all to authenticated using(closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active')) with check(closer_id in(select id from public.whatsapp_closers where user_id=auth.uid() and status='active'));
drop policy if exists whatsapp_scripts_admin_all on public.whatsapp_sales_scripts;
create policy whatsapp_scripts_admin_all on public.whatsapp_sales_scripts for all to authenticated using(public.is_platform_admin()) with check(public.is_platform_admin());
drop policy if exists whatsapp_scripts_closer_read on public.whatsapp_sales_scripts;
create policy whatsapp_scripts_closer_read on public.whatsapp_sales_scripts for select to authenticated using(public.is_whatsapp_closer() and is_active);
grant select,insert,update,delete on public.whatsapp_closers,public.whatsapp_directory_imports,public.whatsapp_business_leads,public.whatsapp_lead_interactions,public.whatsapp_sales_scripts to authenticated;
grant execute on function public.is_whatsapp_closer() to authenticated;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='whatsapp_business_leads') then alter publication supabase_realtime add table public.whatsapp_business_leads; end if;
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='whatsapp_sales_scripts') then alter publication supabase_realtime add table public.whatsapp_sales_scripts; end if;
end $$;
insert into public.whatsapp_sales_scripts(title,body)
select 'Guion general WhatsShop','PRESENTACIÓN: Buenos días/tardes, ¿hablo con el propietario o encargado de [NEGOCIO]? Mi nombre es [CLOSER] y le contacto de parte de WhatsShop.

PERMISO: ¿Tiene un minuto? Quisiera explicarle una forma sencilla de mostrar sus productos y recibir pedidos por WhatsApp.

PROPUESTA: WhatsShop le permite tener un catálogo digital con fotos, precios y categorías, compartir un enlace y recibir pedidos directamente por WhatsApp. También puede administrar inventario y ventas desde su panel.

DESCUBRIMIENTO: ¿Actualmente comparte su catálogo por WhatsApp o redes? ¿Le gustaría organizar sus productos en un solo enlace?

CIERRE: Si le parece, puedo compartirle el enlace para conocer los planes vigentes y comenzar a crear su tienda. ¿Le gustaría recibirlo?

NO INTERESADO: Agradezca, registre el resultado y respete la solicitud de no recibir más llamadas.'
where not exists(select 1 from public.whatsapp_sales_scripts where title='Guion general WhatsShop');
