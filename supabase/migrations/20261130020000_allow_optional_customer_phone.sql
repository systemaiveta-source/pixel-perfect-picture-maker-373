alter table public.orders
  drop constraint if exists orders_customer_phone_check;

alter table public.orders
  add constraint orders_customer_phone_check
  check (char_length(customer_phone) between 0 and 30);

comment on constraint orders_customer_phone_check on public.orders
  is 'Customer phone is optional; when supplied, it must fit within 30 characters.';