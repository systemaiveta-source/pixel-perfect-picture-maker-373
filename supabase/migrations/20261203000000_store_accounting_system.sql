-- Per-store double-entry accounting foundation for WhatsShop.
create table if not exists public.accounting_settings (
  store_id text primary key references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  currency text not null default 'USD',
  fiscal_year_start_month smallint not null default 1 check (fiscal_year_start_month between 1 and 12),
  tax_name text not null default '',
  tax_rate numeric(7,4) not null default 0 check (tax_rate between 0 and 100),
  invoice_prefix text not null default 'FAC',
  next_invoice_number bigint not null default 1 check (next_invoice_number > 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.accounting_accounts (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  account_code text not null,
  name text not null,
  account_type text not null check (account_type in ('asset','liability','equity','income','cost_of_sales','expense')),
  normal_balance text not null check (normal_balance in ('debit','credit')),
  is_system boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(store_id, account_code),
  unique(id, store_id)
);

create table if not exists public.accounting_journals (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  journal_date date not null default current_date,
  description text not null,
  reference text not null default '',
  source_type text not null default 'manual' check (source_type in ('manual','expense','sale','purchase','invoice','payment','adjustment','reversal')),
  source_id text,
  status text not null default 'posted' check (status in ('draft','posted','reversed')),
  currency text not null default 'USD',
  total_debit numeric(16,2) not null default 0 check (total_debit >= 0),
  total_credit numeric(16,2) not null default 0 check (total_credit >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  posted_at timestamptz,
  unique(id, store_id)
);
create unique index if not exists accounting_journals_source_unique
  on public.accounting_journals(store_id, source_type, source_id)
  where source_id is not null;

create table if not exists public.accounting_journal_lines (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null,
  store_id text not null,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null,
  description text not null default '',
  debit numeric(16,2) not null default 0 check (debit >= 0),
  credit numeric(16,2) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  foreign key (journal_id, store_id) references public.accounting_journals(id, store_id) on delete cascade,
  foreign key (account_id, store_id) references public.accounting_accounts(id, store_id),
  check (not (debit > 0 and credit > 0)),
  check (debit > 0 or credit > 0)
);

create table if not exists public.accounting_contacts (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  contact_type text not null check (contact_type in ('customer','supplier','both')),
  name text not null,
  email text not null default '',
  phone text not null default '',
  tax_id text not null default '',
  address text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  unique(id, store_id)
);

create table if not exists public.accounting_documents (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  contact_id uuid,
  document_type text not null check (document_type in ('sales_invoice','purchase_bill','credit_note')),
  document_number text not null,
  issue_date date not null default current_date,
  due_date date,
  currency text not null default 'USD',
  subtotal numeric(16,2) not null default 0 check (subtotal >= 0),
  tax_total numeric(16,2) not null default 0 check (tax_total >= 0),
  total numeric(16,2) not null default 0 check (total >= 0),
  amount_paid numeric(16,2) not null default 0 check (amount_paid >= 0),
  status text not null default 'draft' check (status in ('draft','issued','partially_paid','paid','overdue','void')),
  notes text not null default '',
  journal_id uuid,
  created_at timestamptz not null default now(),
  foreign key (contact_id, store_id) references public.accounting_contacts(id, store_id),
  foreign key (journal_id, store_id) references public.accounting_journals(id, store_id),
  unique(store_id, document_type, document_number),
  unique(id, store_id)
);

create table if not exists public.accounting_document_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  store_id text not null,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  description text not null,
  quantity numeric(14,3) not null default 1 check (quantity > 0),
  unit_price numeric(16,2) not null default 0 check (unit_price >= 0),
  tax_rate numeric(7,4) not null default 0 check (tax_rate between 0 and 100),
  line_total numeric(16,2) not null default 0 check (line_total >= 0),
  foreign key (document_id, store_id) references public.accounting_documents(id, store_id) on delete cascade
);

create table if not exists public.accounting_payments (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  document_id uuid,
  payment_date date not null default current_date,
  payment_type text not null check (payment_type in ('collection','disbursement')),
  payment_method text not null default 'cash',
  cash_account_id uuid,
  amount numeric(16,2) not null check (amount > 0),
  currency text not null default 'USD',
  reference text not null default '',
  notes text not null default '',
  journal_id uuid,
  created_at timestamptz not null default now(),
  foreign key (document_id, store_id) references public.accounting_documents(id, store_id),
  foreign key (cash_account_id, store_id) references public.accounting_accounts(id, store_id),
  foreign key (journal_id, store_id) references public.accounting_journals(id, store_id)
);

create table if not exists public.accounting_expenses (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  expense_date date not null default current_date,
  vendor_name text not null default '',
  category_account_id uuid not null,
  payment_account_id uuid not null,
  description text not null,
  reference text not null default '',
  amount numeric(16,2) not null check (amount > 0),
  currency text not null default 'USD',
  payment_method text not null default 'cash',
  journal_id uuid,
  created_at timestamptz not null default now(),
  foreign key (category_account_id, store_id) references public.accounting_accounts(id, store_id),
  foreign key (payment_account_id, store_id) references public.accounting_accounts(id, store_id),
  foreign key (journal_id, store_id) references public.accounting_journals(id, store_id)
);

create index if not exists accounting_accounts_store_idx on public.accounting_accounts(store_id, account_code);
create index if not exists accounting_journals_store_date_idx on public.accounting_journals(store_id, journal_date desc);
create index if not exists accounting_lines_journal_idx on public.accounting_journal_lines(journal_id);
create index if not exists accounting_documents_store_date_idx on public.accounting_documents(store_id, issue_date desc);
create index if not exists accounting_payments_store_date_idx on public.accounting_payments(store_id, payment_date desc);
create index if not exists accounting_expenses_store_date_idx on public.accounting_expenses(store_id, expense_date desc);

do $$
declare t text;
begin
  foreach t in array array['accounting_settings','accounting_accounts','accounting_journals','accounting_journal_lines','accounting_contacts','accounting_documents','accounting_document_lines','accounting_payments','accounting_expenses']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (owner_uid = (select auth.uid()))', t || '_owner_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner_uid = (select auth.uid()) and private.owns_store(store_id))', t || '_owner_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner_uid = (select auth.uid()) and private.owns_store(store_id)) with check (owner_uid = (select auth.uid()) and private.owns_store(store_id))', t || '_owner_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner_uid = (select auth.uid()) and private.owns_store(store_id))', t || '_owner_delete', t);
  end loop;
end $$;

create or replace function public.seed_store_accounting_accounts()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.accounting_accounts(store_id, owner_uid, account_code, name, account_type, normal_balance, is_system)
  values
    (new.store_id,new.owner_uid,'1000','Caja','asset','debit',true),
    (new.store_id,new.owner_uid,'1010','Bancos','asset','debit',true),
    (new.store_id,new.owner_uid,'1100','Cuentas por cobrar','asset','debit',true),
    (new.store_id,new.owner_uid,'1200','Inventario','asset','debit',true),
    (new.store_id,new.owner_uid,'2000','Cuentas por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'2100','Impuestos por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'3000','Capital del propietario','equity','credit',true),
    (new.store_id,new.owner_uid,'4000','Ventas','income','credit',true),
    (new.store_id,new.owner_uid,'4100','Otros ingresos','income','credit',true),
    (new.store_id,new.owner_uid,'5000','Costo de mercancía vendida','cost_of_sales','debit',true),
    (new.store_id,new.owner_uid,'6000','Alquiler','expense','debit',true),
    (new.store_id,new.owner_uid,'6010','Servicios básicos','expense','debit',true),
    (new.store_id,new.owner_uid,'6020','Sueldos y salarios','expense','debit',true),
    (new.store_id,new.owner_uid,'6030','Publicidad y marketing','expense','debit',true),
    (new.store_id,new.owner_uid,'6090','Otros gastos','expense','debit',true)
  on conflict (store_id, account_code) do nothing;
  return new;
end;
$$;

drop trigger if exists seed_store_accounting_accounts_after_settings on public.accounting_settings;
create trigger seed_store_accounting_accounts_after_settings
after insert on public.accounting_settings
for each row execute function public.seed_store_accounting_accounts();

create or replace function public.create_accounting_expense(
  p_store_id text,
  p_expense_date date,
  p_vendor_name text,
  p_category_account_id uuid,
  p_payment_account_id uuid,
  p_description text,
  p_reference text,
  p_amount numeric,
  p_currency text,
  p_payment_method text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_journal_id uuid;
  v_expense_id uuid;
  v_currency text := upper(coalesce(nullif(p_currency,''),'USD'));
begin
  if v_uid is null or not private.owns_store(p_store_id) then
    raise exception 'No tienes permiso para registrar movimientos en esta tienda.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'El importe debe ser mayor que cero.'; end if;
  if length(trim(coalesce(p_description,''))) = 0 then raise exception 'La descripción es obligatoria.'; end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
  values(p_store_id,v_uid,coalesce(p_expense_date,current_date),trim(p_description),coalesce(p_reference,''),'expense','posted',v_currency,p_amount,p_amount,v_uid,now())
  returning id into v_journal_id;

  insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
  values
    (v_journal_id,p_store_id,v_uid,p_category_account_id,trim(p_description),p_amount,0),
    (v_journal_id,p_store_id,v_uid,p_payment_account_id,trim(p_description),0,p_amount);

  insert into public.accounting_expenses(store_id,owner_uid,expense_date,vendor_name,category_account_id,payment_account_id,description,reference,amount,currency,payment_method,journal_id)
  values(p_store_id,v_uid,coalesce(p_expense_date,current_date),coalesce(p_vendor_name,''),p_category_account_id,p_payment_account_id,trim(p_description),coalesce(p_reference,''),p_amount,v_currency,coalesce(p_payment_method,'cash'),v_journal_id)
  returning id into v_expense_id;

  return v_expense_id;
end;
$$;
grant execute on function public.create_accounting_expense(text,date,text,uuid,uuid,text,text,numeric,text,text) to authenticated;

create or replace function public.post_completed_store_sale_to_ledger()
returns trigger
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_cash_account uuid;
  v_sales_account uuid;
  v_paid boolean;
begin
  v_paid := (coalesce(new.payment_status,'not_required') = 'verified') or (new.status = 'completed' and coalesce(new.payment_status,'not_required') = 'not_required');
  if not v_paid or new.status = 'cancelled' or new.total_amount <= 0 then return new; end if;
  if not exists (select 1 from public.stores s where s.id = new.store_id and s.owner_uid = new.owner_uid) then return new; end if;

  insert into public.accounting_settings(store_id,owner_uid,currency)
  values(new.store_id,new.owner_uid,coalesce(nullif(new.currency,''),'USD'))
  on conflict (store_id) do nothing;

  select id into v_cash_account from public.accounting_accounts where store_id=new.store_id and account_code='1000';
  select id into v_sales_account from public.accounting_accounts where store_id=new.store_id and account_code='4000';
  if v_cash_account is null or v_sales_account is null then return new; end if;

  insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
  values(new.store_id,new.owner_uid,(new.created_at at time zone 'UTC')::date,'Venta WhatsShop #'||right(new.id,8),new.id,'sale',new.id,'posted',coalesce(nullif(new.currency,''),'USD'),new.total_amount,new.total_amount,new.owner_uid,now())
  on conflict (store_id,source_type,source_id) where source_id is not null do nothing;

  if found then
    select id into v_cash_account from public.accounting_accounts where store_id=new.store_id and account_code='1000';
    select id into v_sales_account from public.accounting_accounts where store_id=new.store_id and account_code='4000';
    insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
    select j.id,new.store_id,new.owner_uid,v_cash_account,'Cobro de venta '||new.id,new.total_amount,0
    from public.accounting_journals j where j.store_id=new.store_id and j.source_type='sale' and j.source_id=new.id
    union all
    select j.id,new.store_id,new.owner_uid,v_sales_account,'Ingreso por venta '||new.id,0,new.total_amount
    from public.accounting_journals j where j.store_id=new.store_id and j.source_type='sale' and j.source_id=new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.post_completed_store_sale_to_ledger() from public, anon, authenticated;
drop trigger if exists orders_accounting_sale_post on public.orders;
create trigger orders_accounting_sale_post
after insert or update of payment_status, status on public.orders
for each row execute function public.post_completed_store_sale_to_ledger();


-- Bring already-paid historical orders into the ledger exactly once.
insert into public.accounting_settings(store_id,owner_uid,currency)
select distinct s.id,s.owner_uid,coalesce(nullif(o.currency,''),'USD')
from public.stores s
join public.orders o on o.store_id=s.id and o.owner_uid=s.owner_uid
where o.total_amount > 0 and o.status <> 'cancelled'
  and (o.payment_status='verified' or (o.status='completed' and coalesce(o.payment_status,'not_required')='not_required'))
on conflict (store_id) do nothing;

insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
select o.store_id,o.owner_uid,(o.created_at at time zone 'UTC')::date,'Venta WhatsShop #'||right(o.id,8),o.id,'sale',o.id,'posted',coalesce(nullif(o.currency,''),'USD'),o.total_amount,o.total_amount,o.owner_uid,now()
from public.orders o
where o.total_amount > 0 and o.status <> 'cancelled'
  and (o.payment_status='verified' or (o.status='completed' and coalesce(o.payment_status,'not_required')='not_required'))
on conflict (store_id,source_type,source_id) where source_id is not null do nothing;

insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
select j.id,j.store_id,j.owner_uid,a.id,'Cobro de venta '||j.source_id,j.total_debit,0
from public.accounting_journals j
join public.accounting_accounts a on a.store_id=j.store_id and a.account_code='1000'
where j.source_type='sale' and not exists (select 1 from public.accounting_journal_lines l where l.journal_id=j.id)
union all
select j.id,j.store_id,j.owner_uid,a.id,'Ingreso por venta '||j.source_id,0,j.total_credit
from public.accounting_journals j
join public.accounting_accounts a on a.store_id=j.store_id and a.account_code='4000'
where j.source_type='sale' and not exists (select 1 from public.accounting_journal_lines l where l.journal_id=j.id);

grant select, insert, update, delete on public.accounting_settings, public.accounting_accounts, public.accounting_journals, public.accounting_journal_lines, public.accounting_contacts, public.accounting_documents, public.accounting_document_lines, public.accounting_payments, public.accounting_expenses to authenticated;
