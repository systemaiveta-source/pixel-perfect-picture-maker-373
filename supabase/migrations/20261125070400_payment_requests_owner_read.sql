-- Users may review their own payment requests; administrators retain platform-wide access.
drop policy if exists payment_requests_read_admin_only on public.payment_requests;
create policy payment_requests_read_owner_or_admin
on public.payment_requests
for select
to authenticated
using (uid = (select auth.uid()) or private.is_platform_admin());
