alter table public.order_items
  add column if not exists status text not null default 'pending'
  check (status in ('pending','confirmed','preparing','shipped','completed','cancelled'));

alter table public.order_items
  add column if not exists status_note text not null default '';

alter table public.order_items
  add column if not exists status_updated_at timestamptz not null default now();

update public.order_items oi
set status = coalesce(o.status, 'pending'),
    status_updated_at = coalesce(o.updated_at, oi.created_at, now())
from public.orders o
where o.id = oi.order_id
  and oi.status = 'pending'
  and o.status <> 'pending';
