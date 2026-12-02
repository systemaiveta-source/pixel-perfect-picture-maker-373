-- Manual double-entry journals and audited reversal entries.
create or replace function public.create_accounting_journal(
 p_store_id text,p_journal_date date,p_description text,p_reference text,p_lines jsonb
) returns uuid language plpgsql security invoker set search_path=public as $manual$
declare
 v_uid uuid:=auth.uid();
 v_journal uuid;
 v_debit numeric(16,2);
 v_credit numeric(16,2);
 v_count integer;
begin
 if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para crear asientos en esta tienda.'; end if;
 if length(trim(coalesce(p_description,'')))=0 then raise exception 'La descripción del asiento es obligatoria.'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)<2 then raise exception 'El asiento debe contener al menos dos líneas.'; end if;
 select count(*),coalesce(sum(x.debit),0),coalesce(sum(x.credit),0)
 into v_count,v_debit,v_credit
 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
 if v_count<2 or v_debit<=0 or v_debit<>v_credit then raise exception 'El asiento debe cuadrar: los débitos deben ser iguales a los créditos.'; end if;
 if exists(
   select 1 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric)
   left join public.accounting_accounts a on a.id=x.account_id and a.store_id=p_store_id and a.owner_uid=v_uid and a.is_active=true
   where a.id is null or coalesce(x.debit,0)<0 or coalesce(x.credit,0)<0
      or not ((coalesce(x.debit,0)>0 and coalesce(x.credit,0)=0) or (coalesce(x.credit,0)>0 and coalesce(x.debit,0)=0))
 ) then raise exception 'Una o más líneas tienen cuentas o importes no válidos.'; end if;

 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_uid,coalesce(p_journal_date,current_date),trim(p_description),coalesce(p_reference,''),'manual','posted',coalesce((select currency from public.accounting_settings where store_id=p_store_id),'USD'),v_debit,v_credit,v_uid,now())
 returning id into v_journal;

 insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
 select v_journal,p_store_id,v_uid,x.account_id,coalesce(x.description,''),coalesce(x.debit,0),coalesce(x.credit,0)
 from jsonb_to_recordset(p_lines) as x(account_id uuid,description text,debit numeric,credit numeric);
 return v_journal;
end $manual$;
grant execute on function public.create_accounting_journal(text,date,text,text,jsonb) to authenticated;

create or replace function public.reverse_accounting_journal(
 p_store_id text,p_journal_id uuid,p_reversal_date date,p_reason text
) returns uuid language plpgsql security invoker set search_path=public as $reverse$
declare
 v_uid uuid:=auth.uid();
 v_original public.accounting_journals%rowtype;
 v_reversal uuid;
begin
 if v_uid is null or not private.owns_store(p_store_id) then raise exception 'No tienes permiso para revertir asientos de esta tienda.'; end if;
 select * into v_original from public.accounting_journals where id=p_journal_id and store_id=p_store_id and owner_uid=v_uid for update;
 if not found or v_original.status<>'posted' then raise exception 'El asiento original no está disponible.'; end if;
 if v_original.source_type='reversal' or v_original.description='Cierre de resultados del período' then raise exception 'Este asiento no se puede revertir directamente.'; end if;
 if exists(select 1 from public.accounting_journals where store_id=p_store_id and source_type='reversal' and source_id=v_original.id::text) then raise exception 'Este asiento ya tiene una reversión.'; end if;

 insert into public.accounting_journals(store_id,owner_uid,journal_date,description,reference,source_type,source_id,status,currency,total_debit,total_credit,created_by,posted_at)
 values(p_store_id,v_uid,coalesce(p_reversal_date,current_date),'Reversión: '||v_original.description,coalesce(nullif(p_reason,''),v_original.reference),'reversal',v_original.id::text,'posted',v_original.currency,v_original.total_debit,v_original.total_credit,v_uid,now())
 returning id into v_reversal;

 insert into public.accounting_journal_lines(journal_id,store_id,owner_uid,account_id,description,debit,credit)
 select v_reversal,p_store_id,v_uid,account_id,'Reversión · '||description,credit,debit
 from public.accounting_journal_lines where journal_id=v_original.id and store_id=p_store_id;
 return v_reversal;
end $reverse$;
grant execute on function public.reverse_accounting_journal(text,uuid,date,text) to authenticated;
