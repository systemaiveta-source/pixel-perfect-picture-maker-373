-- Admin-managed store membership lifecycle and merchant-visible reasons.
alter table public.stores
  add column if not exists membership_status text not null default 'active'
    check (membership_status in ('active','removed','blocked','suspended')),
  add column if not exists membership_reason text,
  add column if not exists membership_assigned_at timestamptz,
  add column if not exists membership_source text not null default 'purchase';

update public.stores
set membership_status = case
  when status = 'suspended' then 'suspended'
  when subscription_expires_at is null then 'removed'
  else 'active'
end
where membership_assigned_at is null;

create index if not exists stores_membership_status_idx
  on public.stores (membership_status, subscription_expires_at);
