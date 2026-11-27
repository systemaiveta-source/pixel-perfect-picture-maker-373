alter table public.profiles
  alter column whatsapp_number drop not null;

create or replace function private.handle_new_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
begin
  profile_name := coalesce(
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 100), ''),
    nullif(left(trim(coalesce(new.raw_user_meta_data ->> 'name', '')), 100), ''),
    nullif(left(split_part(coalesce(new.email, ''), '@', 1), 100), ''),
    'Usuario'
  );
  if char_length(profile_name) < 2 then
    profile_name := 'Usuario';
  end if;

  insert into public.profiles (
    uid, email, owner_name, country_code, whatsapp_number,
    whatsapp_verified, plan, status, storage_used_bytes,
    created_at, updated_at
  ) values (
    new.id, coalesce(new.email, ''), profile_name, '+505', null,
    false, 'free', 'active', 0,
    coalesce(new.created_at, now()), now()
  )
  on conflict (uid) do update
    set email = excluded.email,
        updated_at = now();

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function private.handle_new_auth_user_profile();

insert into public.profiles (
  uid, email, owner_name, country_code, whatsapp_number,
  whatsapp_verified, plan, status, storage_used_bytes,
  created_at, updated_at
)
select
  u.id,
  coalesce(u.email, ''),
  case
    when char_length(coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Usuario')) < 2
      then 'Usuario'
    else left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Usuario'), 100)
  end,
  '+505', null, false, 'free', 'active', 0,
  coalesce(u.created_at, now()), now()
from auth.users u
left join public.profiles p on p.uid = u.id
where p.uid is null;
