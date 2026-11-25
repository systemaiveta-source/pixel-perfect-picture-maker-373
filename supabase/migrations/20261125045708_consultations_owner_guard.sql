-- Prevent anonymous/public consultation inserts from attributing activity
-- to a different store owner. The previous owner_uid = owner_uid predicate
-- was tautological and did not bind the record to the store.
drop policy if exists consultations_insert_public_store on public.consultations;

create policy consultations_insert_public_store
on public.consultations
for insert
to anon, authenticated
with check (
  private.store_is_public(store_id)
  and exists (
    select 1
    from public.stores s
    where s.id = consultations.store_id
      and s.owner_uid = consultations.owner_uid
      and s.status = 'active'
      and s.published = true
  )
);
