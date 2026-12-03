-- Keep onboarding payment validation aligned with the plan and payment
-- configuration managed by Super Admin. The previous trigger hard-coded only
-- four legacy price/duration combinations and the LAFISE bank account, so
-- configurable monthly/annual plans were rejected.

alter table public.payment_requests
  add column if not exists subscription_plan_id text;

alter table public.payment_requests
  drop constraint if exists payment_requests_plan_check;

alter table public.payment_requests
  add constraint payment_requests_plan_check
  check (plan = any (array['free'::text, 'pro'::text, 'business'::text, 'enterprise'::text]));

create or replace function public.validate_subscription_payment_request()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_plan_config jsonb;
  v_price numeric;
  v_discount numeric;
  v_expected_amount numeric;
begin
  if coalesce(new.subscription_plan_id, '') = '' then
    raise exception 'Selecciona un plan de suscripción válido.';
  end if;

  select plan_item
    into v_plan_config
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(
    case
      when jsonb_typeof(ps.subscription_plans) = 'array' then ps.subscription_plans
      else '[]'::jsonb
    end
  ) as plans(plan_item)
  where ps.id = 'plans'
    and plan_item ->> 'id' = new.subscription_plan_id
    and coalesce((plan_item ->> 'enabled')::boolean, false)
  limit 1;

  if v_plan_config is null then
    raise exception 'El plan seleccionado no está disponible. Actualiza la página y vuelve a intentarlo.';
  end if;

  if v_plan_config ->> 'plan' is distinct from new.plan then
    raise exception 'El plan seleccionado no coincide con la membresía solicitada.';
  end if;

  v_price := nullif(v_plan_config ->> 'priceUsd', '')::numeric;
  v_discount := greatest(0, least(100, coalesce(nullif(v_plan_config ->> 'annualDiscountPercent', '')::numeric, 20)));

  if v_price is null or v_price <= 0 then
    raise exception 'El precio configurado para este plan no es válido.';
  end if;

  if new.duration_months = 1 then
    v_expected_amount := v_price;
  elsif new.duration_months = 12 then
    v_expected_amount := v_price * 12 * (1 - v_discount / 100);
  else
    raise exception 'La duración debe ser mensual o anual.';
  end if;

  if new.amount_usd is null
     or abs(new.amount_usd - round(v_expected_amount, 2)) > 0.01 then
    raise exception 'El precio o la duración del plan no son válidos.';
  end if;

  -- Payment methods are also editable by Super Admin. Do not bind checkout
  -- validation to one historic bank account or provider name.
  if coalesce(new.payment_method_id, '') = '' or not exists (
    select 1
    from public.platform_settings ps
    cross join lateral jsonb_array_elements(
      case
        when jsonb_typeof(ps.payment_methods) = 'array' then ps.payment_methods
        else '[]'::jsonb
      end
    ) as methods(method_item)
    where ps.id = 'plans'
      and method_item ->> 'id' = new.payment_method_id
      and coalesce((method_item ->> 'enabled')::boolean, false)
      and coalesce((method_item ->> 'subscriptions')::boolean, false)
  ) then
    raise exception 'El método de pago seleccionado no está disponible para suscripciones.';
  end if;

  return new;
end;
$$;

drop trigger if exists payment_requests_validate_subscription on public.payment_requests;
create trigger payment_requests_validate_subscription
before insert or update of plan, subscription_plan_id, duration_months, amount_usd, payment_method_id
on public.payment_requests
for each row execute function public.validate_subscription_payment_request();
