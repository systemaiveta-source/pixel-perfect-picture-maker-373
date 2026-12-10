-- The OBER quote Edge Function uses the service_role client to read the
-- public store GPS and market fields. Keep this least-privilege table grant
-- explicit so fresh environments can quote without a PostgREST 403.
grant select on table public.stores to service_role;
