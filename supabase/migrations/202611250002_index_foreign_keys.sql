-- Add indexes for foreign keys reported by the Supabase performance advisor.
-- Safe to re-run: all indexes use IF NOT EXISTS.
create index if not exists activity_logs_actor_uid_fk_idx on public.activity_logs(actor_uid);
create index if not exists categories_owner_uid_fk_idx on public.categories(owner_uid);
create index if not exists consultations_owner_uid_fk_idx on public.consultations(owner_uid);
create index if not exists order_items_owner_uid_fk_idx on public.order_items(owner_uid);
create index if not exists order_items_store_id_fk_idx on public.order_items(store_id);
create index if not exists order_tracking_order_id_fk_idx on public.order_tracking(order_id);
create index if not exists order_tracking_owner_uid_fk_idx on public.order_tracking(owner_uid);
create index if not exists order_tracking_store_id_fk_idx on public.order_tracking(store_id);
create index if not exists orders_store_id_fk_idx on public.orders(store_id);
create index if not exists payment_requests_store_id_fk_idx on public.payment_requests(store_id);
create index if not exists products_owner_uid_fk_idx on public.products(owner_uid);
create index if not exists store_settings_owner_uid_fk_idx on public.store_settings(owner_uid);
