alter table public.stores
  add column if not exists opening_time time without time zone,
  add column if not exists closing_time time without time zone,
  add column if not exists store_timezone text not null default 'America/Managua';

alter table public.stores
  drop constraint if exists stores_opening_hours_pair_check;

alter table public.stores
  add constraint stores_opening_hours_pair_check
  check (
    (opening_time is null and closing_time is null)
    or (opening_time is not null and closing_time is not null)
  );

comment on column public.stores.opening_time is 'Local daily opening time for automatic storefront status';
comment on column public.stores.closing_time is 'Local daily closing time for automatic storefront status';
comment on column public.stores.store_timezone is 'IANA timezone used to calculate automatic storefront open/closed status';
