-- Provision the standard chart for every active current store and future store creation.
create or replace function public.ensure_store_accounting_setup()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_store_id text; v_owner uuid; v_currency text;
begin
 if tg_table_name='stores' then v_store_id:=new.id; v_owner:=new.owner_uid; v_currency:='USD';
 else v_store_id:=new.store_id; v_owner:=new.owner_uid; v_currency:=upper(coalesce(nullif(new.currency,''),'USD')); end if;
 insert into public.accounting_settings(store_id,owner_uid,currency)
 values(v_store_id,v_owner,v_currency)
 on conflict(store_id) do update set currency=case when not exists(select 1 from public.accounting_journals j where j.store_id=v_store_id) then excluded.currency else public.accounting_settings.currency end;
 return new;
end $$;
drop trigger if exists stores_ensure_accounting_setup on public.stores;
create trigger stores_ensure_accounting_setup after insert on public.stores for each row execute function public.ensure_store_accounting_setup();
drop trigger if exists store_settings_ensure_accounting_setup on public.store_settings;
create trigger store_settings_ensure_accounting_setup after insert on public.store_settings for each row execute function public.ensure_store_accounting_setup();
-- Expired stores remain read-only under the existing membership policy; their chart is provisioned when their membership is renewed.
insert into public.accounting_settings(store_id,owner_uid,currency)
select s.id,s.owner_uid,upper(coalesce(nullif(ss.currency,''),'USD'))
from public.stores s left join public.store_settings ss on ss.store_id=s.id
where s.subscription_expires_at is null or s.subscription_expires_at>now()
on conflict(store_id) do nothing;