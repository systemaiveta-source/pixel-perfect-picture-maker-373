alter table public.payment_requests
  add column if not exists duration_months integer not null default 1;

alter table public.payment_requests
  drop constraint if exists payment_requests_plan_check;

alter table public.payment_requests
  add constraint payment_requests_plan_check
  check (plan = any (array['free'::text, 'pro'::text, 'business'::text]));

alter table public.payment_requests
  drop constraint if exists payment_requests_duration_months_check;

alter table public.payment_requests
  add constraint payment_requests_duration_months_check
  check (duration_months in (1, 3, 6, 12));

alter table public.profiles
  add column if not exists subscription_expires_at timestamptz;

alter table public.stores
  add column if not exists subscription_expires_at timestamptz;

create or replace function public.validate_subscription_payment_request()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not (
    (new.plan = 'free' and new.duration_months = 1 and new.amount_usd = 1)
    or (new.plan = 'pro' and new.duration_months = 3 and new.amount_usd = 5)
    or (new.plan = 'business' and new.duration_months = 6 and new.amount_usd = 10)
    or (new.plan = 'business' and new.duration_months = 12 and new.amount_usd = 20)
  ) then
    raise exception 'El precio o la duración del plan no son válidos.';
  end if;
  if new.bank_name <> 'LAFISE' or new.bank_account <> '133223229' then
    raise exception 'La cuenta receptora configurada no coincide.';
  end if;
  return new;
end;
$$;

drop trigger if exists payment_requests_validate_subscription on public.payment_requests;
create trigger payment_requests_validate_subscription
before insert or update of plan, duration_months, amount_usd, bank_name, bank_account
on public.payment_requests
for each row execute function public.validate_subscription_payment_request();

create or replace function public.admin_approve_payment_request(p_request_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_req public.payment_requests%rowtype;
  v_base_expiry timestamptz;
  v_expires_at timestamptz;
begin
  if not coalesce(private.is_platform_admin(), false) then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  select * into v_req
  from public.payment_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Solicitud no encontrada' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'La solicitud ya fue procesada' using errcode = 'P0001';
  end if;

  select greatest(coalesce(p.subscription_expires_at, pg_catalog.now()), pg_catalog.now())
    into v_base_expiry
  from public.profiles p
  where p.uid = v_req.uid;

  v_expires_at := coalesce(v_base_expiry, pg_catalog.now())
    + pg_catalog.make_interval(months => v_req.duration_months);

  update public.payment_requests
  set status = 'approved',
      admin_note = 'Depósito verificado y suscripción activada',
      updated_at = pg_catalog.now()
  where id = p_request_id;

  update public.stores
  set status = 'active',
      published = true,
      plan = v_req.plan,
      subscription_expires_at = v_expires_at,
      updated_at = pg_catalog.now()
  where id = v_req.store_id;

  update public.store_settings
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  update public.profiles
  set plan = v_req.plan,
      subscription_expires_at = v_expires_at,
      updated_at = pg_catalog.now()
  where uid = v_req.uid;

  update public.categories
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  update public.products
  set is_public = true, updated_at = pg_catalog.now()
  where store_id = v_req.store_id;

  insert into public.activity_logs (actor_uid, actor_email, action, target_type, target_id, details)
  values (
    auth.uid(),
    coalesce(auth.jwt() ->> 'email', ''),
    'APPROVE_PAYMENT',
    'payment_request',
    p_request_id::text,
    pg_catalog.format(
      'Comprobante aprobado ($%s USD · %s meses · %s) y tienda /tienda/%s activada hasta %s',
      v_req.amount_usd, v_req.duration_months, v_req.plan, v_req.store_id, v_expires_at
    )
  );
end;
$function$;
