alter table public.profiles
  add column if not exists trial_started_at timestamptz;

alter table public.stores
  add column if not exists is_trial boolean not null default false;

create or replace function public.enforce_single_free_trial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_trial_started_at timestamptz;
begin
  if new.is_trial then
    select p.trial_started_at
      into v_trial_started_at
    from public.profiles p
    where p.uid = new.owner_uid
    for update;

    if v_trial_started_at is not null then
      raise exception 'La prueba gratuita de 8 días ya fue utilizada en esta cuenta.';
    end if;

    new.subscription_expires_at := pg_catalog.now() + interval '8 days';

    update public.profiles
    set trial_started_at = pg_catalog.now(),
        subscription_expires_at = new.subscription_expires_at,
        plan = 'free',
        updated_at = pg_catalog.now()
    where uid = new.owner_uid;
  end if;
  return new;
end;
$$;

drop trigger if exists stores_enforce_single_free_trial on public.stores;
create trigger stores_enforce_single_free_trial
before insert on public.stores
for each row execute function public.enforce_single_free_trial();
