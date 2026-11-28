-- Secure owner-only WhatsApp order controls.
create table if not exists public.order_owner_action_tokens (
  id uuid primary key default gen_random_uuid(),
  order_id text not null references public.orders(id) on delete cascade,
  store_id text not null references public.stores(id) on delete cascade,
  owner_uid uuid not null references auth.users(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists order_owner_action_tokens_lookup_idx
  on public.order_owner_action_tokens(order_id, token_hash) where revoked_at is null;
alter table public.order_owner_action_tokens enable row level security;
revoke all on public.order_owner_action_tokens from anon, authenticated;

create or replace function public.issue_owner_order_action_token(p_order_id text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare v_order public.orders%rowtype; v_token text;
begin
  if auth.uid() is null then raise exception 'Debes iniciar sesión como propietario.'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found or v_order.owner_uid <> auth.uid()
     or not exists (select 1 from public.stores s where s.id=v_order.store_id and s.owner_uid=auth.uid()) then
    raise exception 'No tienes permiso para este pedido.';
  end if;
  if v_order.status in ('completed','cancelled') then raise exception 'Este pedido ya está cerrado.'; end if;
  update public.order_owner_action_tokens set revoked_at=now() where order_id=p_order_id and revoked_at is null;
  v_token := encode(gen_random_bytes(32),'hex');
  insert into public.order_owner_action_tokens(order_id,store_id,owner_uid,token_hash,expires_at)
  values(p_order_id,v_order.store_id,v_order.owner_uid,encode(digest(v_token,'sha256'),'hex'),now()+interval '7 days');
  return v_token;
end; $$;

create or replace function public.update_order_status_by_owner_token(
  p_order_id text,p_token text,p_status text,p_shipping_note text default ''
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_order public.orders%rowtype; v_action public.order_owner_action_tokens%rowtype;
  v_note text := left(trim(coalesce(p_shipping_note,'')),240);
begin
  if p_status not in ('confirmed','preparing','shipped','completed','cancelled') then raise exception 'Estado de pedido no válido.'; end if;
  if length(coalesce(p_token,'')) < 40 then raise exception 'Enlace privado no válido.'; end if;
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'No se encontró el pedido.'; end if;
  select * into v_action from public.order_owner_action_tokens
   where order_id=p_order_id and store_id=v_order.store_id and owner_uid=v_order.owner_uid
     and token_hash=encode(digest(p_token,'sha256'),'hex') and revoked_at is null and expires_at>now()
   order by created_at desc limit 1;
  if not found or not exists (
    select 1 from public.stores s where s.id=v_order.store_id and s.owner_uid=v_action.owner_uid
  ) then raise exception 'Este enlace no autoriza este pedido.'; end if;
  if v_order.status in ('completed','cancelled') then raise exception 'Este pedido ya está cerrado.'; end if;
  update public.orders set status=p_status,shipping_note=v_note,updated_at=now() where id=p_order_id;
  if p_status in ('completed','cancelled') then
    update public.order_owner_action_tokens set revoked_at=now() where order_id=p_order_id and revoked_at is null;
  end if;
  return jsonb_build_object('order_id',v_order.id,'customer_name',v_order.customer_name,
    'customer_phone',v_order.customer_phone,'store_name',(select store_name from public.stores where id=v_order.store_id),
    'status',p_status,'shipping_note',v_note);
end; $$;
revoke all on function public.issue_owner_order_action_token(text) from public,anon;
grant execute on function public.issue_owner_order_action_token(text) to authenticated;
revoke all on function public.update_order_status_by_owner_token(text,text,text,text) from public;
grant execute on function public.update_order_status_by_owner_token(text,text,text,text) to anon,authenticated;
