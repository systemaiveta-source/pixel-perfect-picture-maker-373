# WhatsShop → OBER delivery integration

WhatsShop remains the merchant-order system of record. The store verifies the merchandise payment voucher and approves the order before the server sends a delivery request to OBER. WhatsShop continues its existing merchant WhatsApp notification unchanged.

The delivery fee is a separate amount payable directly to the assigned OBER driver in cash or by bank transfer. It must never be added to the merchant's merchandise payment or marked paid by the merchandise voucher.

The browser must never call OBER with partner credentials. A trusted WhatsShop server-side Edge Function must authenticate to OBER, send a unique idempotency key, and store the returned OBER delivery ID against the WhatsShop order. Only approved orders may be dispatched. OBER status webhooks must be authenticated, deduplicated, and mapped to customer-facing delivery status without overwriting merchandise payment status.

Required lifecycle: merchant voucher submitted → merchant verifies and approves → WhatsShop server requests OBER delivery → driver accepts → at pickup → picked up → in transit → delivered. If no driver accepts, show a retry/manual resolution state; never silently mark the order delivered.

Production prerequisites: OBER partner credentials provisioned securely, server-side OBER API and driver offer inbox deployed, WhatsShop approval hook and status webhook deployed, and integration tests passing. No credentials belong in source control or client bundles.
