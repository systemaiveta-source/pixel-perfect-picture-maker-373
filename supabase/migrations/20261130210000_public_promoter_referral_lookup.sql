create or replace function public.get_public_sales_agent_referral(p_referral_code text)
returns table(promoter_name text, referral_code text, is_valid boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce(nullif(trim(sa.name), ''), 'Promotor oficial') as promoter_name,
    sa.referral_code,
    true as is_valid
  from public.sales_agents sa
  where sa.referral_code = upper(trim(coalesce(p_referral_code, '')))
    and sa.status = 'active'
  limit 1;
$$;

revoke all on function public.get_public_sales_agent_referral(text) from public;
grant execute on function public.get_public_sales_agent_referral(text) to anon, authenticated;

comment on function public.get_public_sales_agent_referral(text) is
  'Returns only the public display name and code of an active sales promoter for signup-link verification.';
