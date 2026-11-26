-- Allow one-year complimentary store verification requests.
create or replace function public.validate_subscription_payment_request()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.request_type = 'verification' then
    if new.plan <> 'free' then
      raise exception 'El plan de verificación no es válido.';
    end if;
    if new.duration_months = 12 and new.amount_usd = 0 then
      if new.bank_name <> '' or new.bank_account <> '' or new.receipt_image_url <> '' then
        raise exception 'La solicitud anual no debe incluir datos de pago.';
      end if;
    elsif not ((new.duration_months = 1 and new.amount_usd = 8) or (new.duration_months = 12 and new.amount_usd = 84)) then
      raise exception 'El precio o la duración de la verificación no son válidos.';
    end if;
  elsif not (
    (new.plan = 'free' and new.duration_months = 1 and new.amount_usd = 1)
    or (new.plan = 'pro' and new.duration_months = 3 and new.amount_usd = 5)
    or (new.plan = 'business' and new.duration_months = 6 and new.amount_usd = 10)
    or (new.plan = 'enterprise' and new.duration_months = 12 and new.amount_usd = 20)
  ) then
    raise exception 'El precio o la duración del plan no son válidos.';
  end if;
  if new.request_type <> 'verification' or new.amount_usd > 0 then
    if new.bank_name <> 'LAFISE' or new.bank_account <> '133223229' then
      raise exception 'La cuenta receptora configurada no coincide.';
    end if;
  end if;
  return new;
end;
$$;
