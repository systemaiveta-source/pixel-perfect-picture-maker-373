-- Allow platform administrators to read submitted membership and blue-verification
-- payment requests, including their receipt_image_url, in the existing admin panel.
-- Keep customer access restricted: only platform admins receive SELECT access.
create policy payment_requests_admin_select
on public.payment_requests
for select
to authenticated
using (public.is_platform_admin());
