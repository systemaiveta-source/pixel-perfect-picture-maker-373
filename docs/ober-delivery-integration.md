# WhatsShop → OBER: integrated delivery marketplace

## Customer experience
OBER is the customer's entry point. Tapping **Delivery** in OBER must open an integrated WhatsShop marketplace experience inside the OBER delivery journey. Customers browse the existing WhatsShop stores/catalog, choose products, manage their cart, enter delivery details, and confirm the order without being sent to a disconnected external checkout. OBER must retain the delivery context for tracking.

WhatsShop remains the system of record for stores, catalogs, product variants, prices, stock/availability, merchant orders, payment proofs, and merchant approval. Do not fork or copy the catalog into OBER. The two apps communicate through authenticated server-to-server APIs; no partner credential may appear in frontend code. Prefer a first-party integrated screen/API contract over an iframe dependency that may be blocked by browser framing policy.

## Payment and approval flow
1. Customer selects goods from WhatsShop within OBER and submits an order.
2. WhatsShop creates the order and sends the existing WhatsApp order notification to the merchant unchanged.
3. Customer pays the merchandise amount directly to the merchant using the store's configured payment method and submits the payment voucher.
4. Merchant reviews the voucher and approves the merchandise order in WhatsShop.
5. Only after that approval does the WhatsShop server request delivery from OBER.
6. OBER's delivery fee remains separate and is paid directly by the customer to the assigned driver in cash or by bank transfer, according to the method shown. It is not included in the merchant's merchandise payment and is not paid to WhatsShop.

## Synchronization
- WhatsShop sends the approved order, store pickup address/coordinates, customer delivery address/coordinates, item summary, currency, OBER delivery fee and driver payment method to OBER using a unique idempotency key.
- OBER returns a delivery ID and emits authenticated, deduplicated status events.
- OBER status events update the OBER customer tracking experience and the linked WhatsShop order's delivery fields without overwriting merchandise payment status or the merchant's order decision.
- Preserve the existing WhatsApp merchant notification and current payment-proof flow.
- If no driver accepts, show a clear pending/retry state; never mark the order delivered or paid automatically.

## Public marketplace read API (draft)
- `get-ober-public-marketplace` serves the public store directory or a single published store catalog by slug for Ober's first-party marketplace screen.
- It uses a server-side service-role client but returns only allowlisted public store presentation fields, public settings, public category labels, and available public product fields. It does not return owner identifiers, merchant contact/payment details, product costs, stock quantities, or internal catalog identifiers.
- The API is read-only; checkout, order creation, payment proof, merchant approval, and WhatsApp merchant notification remain in WhatsShop. Deploy this function with Ober's matching marketplace screen before enabling the integrated entry point.

## Production prerequisites
OBER marketplace entry/screen, OBER partner API, secure partner provisioning, WhatsShop merchant-approval hook, delivery-fee quotation/selection, driver offer inbox, signed webhook delivery/retries, status tracking, migration deployment and end-to-end tests must all be completed before production activation. No credentials belong in source control or client bundles.
