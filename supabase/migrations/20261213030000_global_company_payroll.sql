-- Global payroll foundation: every company configures its own jurisdiction,
-- pay cycle, earning/deduction rules and effective-dated statutory parameters.
create table if not exists public.payroll_settings (
  store_id text primary key references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  country_code text not null default '',
  subdivision_code text not null default '',
  currency text not null default 'USD',
  timezone text not null default 'UTC',
  pay_frequency text not null default 'monthly'
    check (pay_frequency in ('weekly','biweekly','semimonthly','monthly','custom')),
  custom_period_days integer check (custom_period_days is null or custom_period_days between 1 and 366),
  standard_hours numeric(8,2) not null default 0 check (standard_hours>=0),
  rounding_decimals smallint not null default 2 check (rounding_decimals between 0 and 4),
  employer_registration text not null default '',
  tax_configuration jsonb not null default '{}'::jsonb,
  social_security_configuration jsonb not null default '{}'::jsonb,
  other_statutory_configuration jsonb not null default '{}'::jsonb,
  configuration_effective_from date,
  updated_at timestamptz not null default now()
);

create table if not exists public.payroll_employees (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  employee_number text not null,
  first_name text not null,
  last_name text not null,
  email text not null default '',
  phone text not null default '',
  national_id text not null default '',
  tax_identifier text not null default '',
  employment_type text not null default 'employee',
  department text not null default '',
  job_title text not null default '',
  hire_date date not null,
  termination_date date,
  pay_frequency text not null default 'monthly'
    check (pay_frequency in ('weekly','biweekly','semimonthly','monthly','custom')),
  currency text not null default 'USD',
  base_salary numeric(16,4) not null default 0 check (base_salary>=0),
  salary_basis text not null default 'monthly'
    check (salary_basis in ('hourly','daily','weekly','biweekly','semimonthly','monthly','annual')),
  bank_details jsonb not null default '{}'::jsonb,
  tax_profile jsonb not null default '{}'::jsonb,
  social_security_profile jsonb not null default '{}'::jsonb,
  other_profile jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active','on_leave','terminated')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id,employee_number),
  unique(id,store_id)
);

create table if not exists public.payroll_components (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  code text not null,
  name text not null,
  component_type text not null check (component_type in ('earning','deduction','employer_contribution','reimbursement')),
  calculation_type text not null default 'manual'
    check (calculation_type in ('manual','fixed','percentage','hours_times_rate','formula')),
  default_amount numeric(16,4) not null default 0 check (default_amount>=0),
  percentage numeric(9,5) not null default 0 check (percentage between 0 and 100),
  formula jsonb not null default '{}'::jsonb,
  taxable boolean not null default false,
  subject_to_social_security boolean not null default false,
  affects_net_pay boolean not null default true,
  is_recurring boolean not null default false,
  is_active boolean not null default true,
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(store_id,code),
  unique(id,store_id)
);

create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  run_number text not null,
  period_start date not null,
  period_end date not null,
  payment_date date not null,
  currency text not null,
  status text not null default 'draft' check (status in ('draft','calculated','approved','paid','void')),
  employee_count integer not null default 0 check (employee_count>=0),
  gross_total numeric(16,2) not null default 0,
  employee_deductions_total numeric(16,2) not null default 0,
  employer_contributions_total numeric(16,2) not null default 0,
  net_total numeric(16,2) not null default 0,
  configuration_snapshot jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique(store_id,run_number),
  unique(id,store_id),
  check(period_end>=period_start)
);

create table if not exists public.payroll_run_items (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  store_id text not null,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  employee_id uuid not null,
  employee_name text not null,
  employee_number text not null,
  currency text not null,
  base_pay numeric(16,2) not null default 0,
  gross_pay numeric(16,2) not null default 0,
  employee_deductions numeric(16,2) not null default 0,
  employer_contributions numeric(16,2) not null default 0,
  net_pay numeric(16,2) not null default 0,
  hours_worked numeric(10,2) not null default 0,
  days_worked numeric(10,2) not null default 0,
  tax_base numeric(16,2) not null default 0,
  social_security_base numeric(16,2) not null default 0,
  notes text not null default '',
  created_at timestamptz not null default now(),
  foreign key(run_id,store_id) references public.payroll_runs(id,store_id) on delete cascade,
  foreign key(employee_id,store_id) references public.payroll_employees(id,store_id),
  unique(id,store_id),
  unique(run_id,employee_id)
);

create table if not exists public.payroll_run_item_lines (
  id uuid primary key default gen_random_uuid(),
  run_item_id uuid not null,
  store_id text not null,
  component_id uuid,
  component_code text not null,
  component_name text not null,
  component_type text not null check(component_type in ('earning','deduction','employer_contribution','reimbursement')),
  quantity numeric(16,4) not null default 1,
  rate numeric(16,4) not null default 0,
  amount numeric(16,2) not null default 0,
  taxable boolean not null default false,
  subject_to_social_security boolean not null default false,
  calculation_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key(run_item_id,store_id) references public.payroll_run_items(id,store_id) on delete cascade,
  foreign key(component_id,store_id) references public.payroll_components(id,store_id)
);

create index if not exists payroll_employees_store_status_idx on public.payroll_employees(store_id,status);
create index if not exists payroll_runs_store_period_idx on public.payroll_runs(store_id,period_start desc);
create index if not exists payroll_run_items_store_run_idx on public.payroll_run_items(store_id,run_id);

alter table public.payroll_settings enable row level security;
alter table public.payroll_employees enable row level security;
alter table public.payroll_components enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payroll_run_items enable row level security;
alter table public.payroll_run_item_lines enable row level security;

drop policy if exists payroll_settings_select on public.payroll_settings;
create policy payroll_settings_select on public.payroll_settings for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_settings_write on public.payroll_settings;
create policy payroll_settings_write on public.payroll_settings for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

drop policy if exists payroll_employees_select on public.payroll_employees;
create policy payroll_employees_select on public.payroll_employees for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_employees_write on public.payroll_employees;
create policy payroll_employees_write on public.payroll_employees for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

drop policy if exists payroll_components_select on public.payroll_components;
create policy payroll_components_select on public.payroll_components for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_components_write on public.payroll_components;
create policy payroll_components_write on public.payroll_components for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

drop policy if exists payroll_runs_select on public.payroll_runs;
create policy payroll_runs_select on public.payroll_runs for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_runs_write on public.payroll_runs;
create policy payroll_runs_write on public.payroll_runs for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

drop policy if exists payroll_run_items_select on public.payroll_run_items;
create policy payroll_run_items_select on public.payroll_run_items for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_run_items_write on public.payroll_run_items;
create policy payroll_run_items_write on public.payroll_run_items for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

drop policy if exists payroll_run_item_lines_select on public.payroll_run_item_lines;
create policy payroll_run_item_lines_select on public.payroll_run_item_lines for select to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','view'));
drop policy if exists payroll_run_item_lines_write on public.payroll_run_item_lines;
create policy payroll_run_item_lines_write on public.payroll_run_item_lines for all to authenticated
using(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'))
with check(private.owns_store(store_id) or private.has_store_permission(store_id,'payroll','edit'));

grant select,insert,update,delete on public.payroll_settings,public.payroll_employees,public.payroll_components,public.payroll_runs,public.payroll_run_items,public.payroll_run_item_lines to authenticated;
