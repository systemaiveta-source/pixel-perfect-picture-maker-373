do $migration$
declare
  v_store_count integer;
  v_branch_count integer;
begin
  select count(*) into v_store_count
  from public.stores
  where id::text='whatsapp'
    and primary_store_id='whatshop'
    and is_business_branch=true
    and store_name='CIUDAD SANDINO';

  select count(*) into v_branch_count
  from public.business_branches
  where id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0'
    and branch_store_id='whatsapp'
    and primary_store_id='whatshop'
    and branch_name='CIUDAD SANDINO';

  if v_store_count <> 1 or v_branch_count <> 1 then
    raise exception 'La sucursal CIUDAD SANDINO no coincide con el registro esperado; no se modifica nada.';
  end if;

  -- Preserve the immutable accounting ledger. Hide and deactivate its store record.
  update public.stores
  set status='suspended',
      published=false,
      membership_status='suspended',
      suspension_message='Sucursal retirada por administración; registro contable conservado.',
      updated_at=now()
  where id::text='whatsapp'
    and primary_store_id='whatshop'
    and is_business_branch=true
    and store_name='CIUDAD SANDINO';

  -- Remove branch operational links that otherwise prevent removal of the branch record.
  delete from public.business_branch_inventory_transfers
  where source_branch_id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0'
     or destination_branch_id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0';

  delete from public.business_branches
  where id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0'
    and branch_store_id='whatsapp'
    and primary_store_id='whatshop';

  if exists(select 1 from public.business_branches where id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0')
     or exists(select 1 from public.business_branch_inventory_transfers where source_branch_id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0' or destination_branch_id='439ba9a0-09a3-42a0-b2eb-6890e93c9aa0')
     or exists(select 1 from public.stores where id::text='whatsapp' and (status <> 'suspended' or published is distinct from false or membership_status <> 'suspended'))
     or not exists(select 1 from public.stores where id::text='whatshop') then
    raise exception 'Falló la validación final de la retirada de CIUDAD SANDINO.';
  end if;
end
$migration$;