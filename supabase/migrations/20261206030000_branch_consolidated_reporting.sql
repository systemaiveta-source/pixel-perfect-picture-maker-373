create or replace function public.get_business_branch_consolidated_summary(p_primary_store_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $function$
declare
  v_store public.stores%rowtype;
  v_group_id uuid;
  v_result jsonb;
begin
  select * into v_store from public.stores where id=p_primary_store_id;
  if not found then raise exception 'Tienda principal no encontrada.'; end if;
  if v_store.owner_uid<>auth.uid() and not coalesce(private.is_platform_admin(),false) then
    raise exception 'No tienes permiso para consultar este grupo de sucursales.' using errcode='42501';
  end if;
  v_group_id:=v_store.business_group_id;
  if v_group_id is null then
    return jsonb_build_object('branch_count',1,'branches',jsonb_build_array(jsonb_build_object('branch_store_id',v_store.id,'branch_name',v_store.store_name,'is_primary',true,'status',v_store.status,'online_sales',0,'pos_sales',0,'online_orders',0,'pos_transactions',0,'pending_orders',0)),'sales_by_currency','[]'::jsonb,'accounting_by_currency','[]'::jsonb);
  end if;
  select jsonb_build_object(
    'branch_count',count(*),
    'branches',coalesce(jsonb_agg(jsonb_build_object(
      'branch_id',b.id,'branch_store_id',b.branch_store_id,'branch_name',b.branch_name,
      'is_primary',b.is_primary,'status',b.status,'currency',coalesce(ss.currency,'USD'),
      'online_sales',coalesce((select sum(o.total_amount) from public.orders o where o.store_id=b.branch_store_id and o.status='completed'),0),
      'pos_sales',coalesce((select sum(ps.total) from public.pos_sales ps where ps.store_id=b.branch_store_id and ps.status='completed'),0),
      'online_orders',(select count(*) from public.orders o where o.store_id=b.branch_store_id and o.status='completed'),
      'pos_transactions',(select count(*) from public.pos_sales ps where ps.store_id=b.branch_store_id and ps.status='completed'),
      'pending_orders',(select count(*) from public.orders o where o.store_id=b.branch_store_id and o.status in ('pending','confirmed','preparing','ready')),
      'accounting_debit',coalesce((select sum(j.total_debit) from public.accounting_journals j where j.store_id=b.branch_store_id and j.status='posted'),0),
      'accounting_credit',coalesce((select sum(j.total_credit) from public.accounting_journals j where j.store_id=b.branch_store_id and j.status='posted'),0)
    ) order by b.is_primary desc,b.branch_name),'[]'::jsonb),
    'sales_by_currency',coalesce((
      select jsonb_agg(jsonb_build_object('currency',x.currency,'online_sales',x.online_sales,'pos_sales',x.pos_sales,'total_sales',x.online_sales+x.pos_sales,'online_orders',x.online_orders,'pos_transactions',x.pos_transactions))
      from (
        select currency,sum(online_sales) online_sales,sum(pos_sales) pos_sales,sum(online_orders) online_orders,sum(pos_transactions) pos_transactions
        from (
          select o.currency,sum(o.total_amount) online_sales,0::numeric pos_sales,count(*) online_orders,0::bigint pos_transactions
          from public.orders o join public.business_branches b on b.branch_store_id=o.store_id
          where b.group_id=v_group_id and o.status='completed' group by o.currency
          union all
          select ps.currency,0::numeric,sum(ps.total),0::bigint,count(*)
          from public.pos_sales ps join public.business_branches b on b.branch_store_id=ps.store_id
          where b.group_id=v_group_id and ps.status='completed' group by ps.currency
        ) parts group by currency
      ) x
    ),'[]'::jsonb),
    'accounting_by_currency',coalesce((
      select jsonb_agg(jsonb_build_object('currency',j.currency,'total_debit',j.total_debit,'total_credit',j.total_credit,'journal_count',j.journal_count))
      from (
        select currency,sum(total_debit) total_debit,sum(total_credit) total_credit,count(*) journal_count
        from public.accounting_journals aj
        join public.business_branches b on b.branch_store_id=aj.store_id
        where b.group_id=v_group_id and aj.status='posted'
        group by currency
      ) j
    ),'[]'::jsonb)
  ) into v_result
  from public.business_branches b
  left join public.store_settings ss on ss.store_id=b.branch_store_id
  where b.group_id=v_group_id;
  return coalesce(v_result,'{}'::jsonb);
end;
$function$;

revoke all on function public.get_business_branch_consolidated_summary(text) from public,anon;
grant execute on function public.get_business_branch_consolidated_summary(text) to authenticated;
