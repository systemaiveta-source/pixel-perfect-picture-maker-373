create or replace function public.seed_store_accounting_accounts()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.accounting_accounts(store_id, owner_uid, account_code, name, account_type, normal_balance, is_system)
  values
    (new.store_id,new.owner_uid,'1000','Caja','asset','debit',true),
    (new.store_id,new.owner_uid,'1010','Bancos','asset','debit',true),
    (new.store_id,new.owner_uid,'1100','Cuentas por cobrar','asset','debit',true),
    (new.store_id,new.owner_uid,'1200','Inventario','asset','debit',true),
    (new.store_id,new.owner_uid,'1210','Impuestos acreditables','asset','debit',true),
    (new.store_id,new.owner_uid,'2000','Cuentas por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'2100','Impuestos por pagar','liability','credit',true),
    (new.store_id,new.owner_uid,'3000','Capital del propietario','equity','credit',true),
    (new.store_id,new.owner_uid,'4000','Ventas','income','credit',true),
    (new.store_id,new.owner_uid,'4100','Otros ingresos','income','credit',true),
    (new.store_id,new.owner_uid,'5000','Costo de mercancía vendida','cost_of_sales','debit',true),
    (new.store_id,new.owner_uid,'6000','Alquiler','expense','debit',true),
    (new.store_id,new.owner_uid,'6010','Servicios básicos','expense','debit',true),
    (new.store_id,new.owner_uid,'6020','Sueldos y salarios','expense','debit',true),
    (new.store_id,new.owner_uid,'6030','Publicidad y marketing','expense','debit',true),
    (new.store_id,new.owner_uid,'6090','Otros gastos','expense','debit',true)
  on conflict (store_id, account_code) do nothing;
  return new;
end;
$$;

insert into public.accounting_accounts(store_id,owner_uid,account_code,name,account_type,normal_balance,is_system)
select store_id,owner_uid,'1210','Impuestos acreditables','asset','debit',true
from public.accounting_settings
on conflict (store_id,account_code) do nothing;
