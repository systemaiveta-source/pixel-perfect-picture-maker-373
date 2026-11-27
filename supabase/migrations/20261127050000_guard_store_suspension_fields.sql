-- Prevent store owners from changing their own suspension status or reason.
-- Owners retain full catalog editing access while a store is suspended.
create or replace function private.guard_store_suspension_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and auth.uid() = old.owner_uid
     and not private.is_platform_admin() then
    if new.status is distinct from old.status then
      raise exception using
        errcode = '42501',
        message = 'Solo el administrador puede cambiar el estado de suspensión de la tienda.';
    end if;

    if new.suspension_message is distinct from old.suspension_message then
      raise exception using
        errcode = '42501',
        message = 'Solo el administrador puede modificar el motivo de suspensión.';
    end if;
  end if;

  -- A store that is not active must never be publicly published.
  if new.status <> 'active' then
    new.published := false;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_store_suspension_fields on public.stores;
create trigger guard_store_suspension_fields
before update on public.stores
for each row
execute function private.guard_store_suspension_fields();
