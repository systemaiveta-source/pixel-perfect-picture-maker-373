alter table public.sales_agents add column if not exists referral_url text;

update public.sales_agents
set referral_url = 'https://whatsshop.lovable.app/crear?ref=' || referral_code
where referral_url is null or btrim(referral_url) = '';
