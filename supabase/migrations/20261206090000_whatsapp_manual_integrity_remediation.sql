-- WhatsShop integrity audit remediation
-- Preserve the existing manual WhatsApp handoff. No WhatsApp API integration is introduced.

-- Remove permissive duplicate payment-request policies. Keep the owner+store ownership
-- policy (payment_requests_insert_own) and the owner/admin read policy.
drop policy if exists payment_requests_owner_create on public.payment_requests;
drop policy if exists payment_requests_owner_read on public.payment_requests;
drop policy if exists payment_requests_read_owner_or_admin on public.payment_requests;
drop policy if exists payment_requests_update_admin_only on public.payment_requests;

-- Remove broad order policies that bypass terminal-state protections and allow delegated
-- deletes. Admin deletion remains controlled by orders_delete_admin_only.
drop policy if exists orders_owner_manage on public.orders;
drop policy if exists delegated_orders_delete on public.orders;

-- Delegated sales staff may update only non-terminal orders; platform admins retain
-- their separate administrative policy.
drop policy if exists delegated_orders_update on public.orders;
drop policy if exists orders_update_owner_nonterminal on public.orders;
create policy orders_update_owner_nonterminal on public.orders
for update to authenticated
using (
  (owner_uid = (select auth.uid()) and status not in ('completed','cancelled','delivered'))
  or private.is_platform_admin()
)
with check (
  owner_uid = (select auth.uid()) or private.is_platform_admin()
);

create policy delegated_orders_update on public.orders
for update to authenticated
using (
  private.has_store_permission(store_id, 'sales', 'edit')
  and status not in ('completed','cancelled','delivered')
)
with check (
  private.has_store_permission(store_id, 'sales', 'edit')
  and status not in ('completed','cancelled','delivered')
);

-- Public tracking lookup must use the unguessable tracking UUID, never the sequential/
-- internal order identifier. Keep the existing return contract for current clients.
create or replace function public.get_public_order_tracking_by_id(
  p_order_id text,
  p_store_slug text
)
returns table(
  id text,
  tracking_code uuid,
  store_name text,
  status text,
  shipping_note text,
  items_summary text,
  cover_image_url text,
  total_amount numeric,
  currency text,
  items_count integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    t.order_id,
    t.tracking_code,
    t.store_name,
    t.status,
    t.shipping_note,
    t.items_summary,
    t.cover_image_url,
    t.total_amount,
    t.currency,
    t.items_count,
    t.created_at,
    t.updated_at
  from public.order_tracking t
  join public.stores s on s.id = t.store_id
  where t.tracking_code::text = trim(p_order_id)
    and trim(p_order_id) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    and s.slug = lower(trim(p_store_slug))
    and s.status = 'active'
    and s.published = true
  limit 1;
$function$;

-- Repair the installed POS RPC without changing its JSON contract. Allow a delegated
-- user with explicit POS create permission, and validate stock against the total quantity
-- per product (including repeated cart lines). Product ownership is derived from store_id.
do $$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  select pg_get_functiondef(
    'public.create_pos_sale(text,jsonb,text,text,text,numeric,text)'::regprocedure
  ) into v_def;

  v_old := 'if not found or v_store.owner_uid <> v_uid then raise exception ''No tienes permiso para vender en esta tienda.''; end if;';
  v_new := 'if not found or (v_store.owner_uid <> v_uid and not private.has_store_permission(p_store_id, ''sales'', ''create'')) then raise exception ''No tienes permiso para vender en esta tienda.''; end if;';
  if position(v_old in v_def) = 0 then
    raise exception 'POS remediation aborted: owner authorization clause did not match installed function.';
  end if;
  v_def := replace(v_def, v_old, v_new);

  v_old := 'where id = v_item->>''product_id'' and store_id = p_store_id and owner_uid = v_uid';
  v_new := 'where id = v_item->>''product_id'' and store_id = p_store_id';
  if position(v_old in v_def) = 0 then
    raise exception 'POS remediation aborted: product lookup clause did not match installed function.';
  end if;
  v_def := replace(v_def, v_old, v_new);

  v_old := 'where id=v_item->>''product_id'' and store_id=p_store_id and owner_uid=v_uid for update';
  v_new := 'where id=v_item->>''product_id'' and store_id=p_store_id for update';
  if position(v_old in v_def) = 0 then
    raise exception 'POS remediation aborted: POS item insert lookup clause did not match installed function.';
  end if;
  v_def := replace(v_def, v_old, v_new);

  v_old := 'for v_item in select value from jsonb_array_elements(p_items) loop';
  v_new := 'for v_item in select jsonb_build_object(''product_id'', value->>''product_id'', ''quantity'', sum(greatest(coalesce((value->>''quantity'')::integer,0),0))) from jsonb_array_elements(p_items) group by value->>''product_id'' loop';
  if position(v_old in v_def) = 0 then
    raise exception 'POS remediation aborted: POS stock validation loop did not match installed function.';
  end if;
  v_def := regexp_replace(v_def, 'set status = ''suspended'',', 'set status = ''suspended'', membership_status = ''suspended'', membership_reason = ''subscription_expired'',');

  execute v_def;
end;
$$;

-- Mark expired memberships explicitly as expired while preserving the current suspension
-- and publication behavior. The existing scheduled/manual expiry job remains in use.
do $$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  select pg_get_functiondef('public.expire_catalog_subscriptions()'::regprocedure) into v_def;
  v_old := 'set status = ''suspended'',';
  v_new := 'set status = ''suspended'', membership_status = ''expired'', membership_reason = ''subscription_expired'',';
  if position(v_old in v_def) = 0 then
    raise exception 'Membership remediation aborted: expiry update clause did not match installed function.';
  end if;
  v_def := replace(v_def, v_old, v_new, 1);
  execute v_def;
end;
$$;

-- Ensure old pending orders with missing reservation expiry receive a finite expiry
-- window so the existing reservation cleanup can process them deterministically.
update public.orders
set reservation_expires_at = created_at + interval '30 minutes',
    updated_at = now()
where status = 'pending'
  and reservation_expires_at is null;
