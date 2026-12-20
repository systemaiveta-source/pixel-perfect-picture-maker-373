import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://oberr.app",
  "https://www.oberr.app",
  "https://whatsshop.app",
  "https://www.whatsshop.app",
]);
const json = (body: unknown, status = 200, cors: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors },
  });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const allowed = allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin);
  const cors = {
    "Access-Control-Allow-Origin": allowed ? origin : "https://oberr.app",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, cors);

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Tracking service is not configured." }, 503, cors);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400, cors); }
  const trackingCode = String(body.tracking_code ?? "").trim();
  if (!uuid.test(trackingCode)) return json({ error: "Invalid tracking code." }, 400, cors);

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: tracking, error: trackingError } = await admin.from("order_tracking")
    .select("order_id,store_id").eq("tracking_code", trackingCode).maybeSingle();
  if (trackingError) return json({ error: "Unable to verify order tracking code." }, 500, cors);
  if (!tracking) return json({ error: "Order tracking code not found." }, 404, cors);

  const { data: order, error: orderError } = await admin.from("orders")
    .select("id,store_id,status,payment_status,delivery_preference,customer_address,delivery_latitude,delivery_longitude,external_delivery_provider,external_delivery_id,external_delivery_status,external_delivery_updated_at")
    .eq("id", tracking.order_id).eq("store_id", tracking.store_id).maybeSingle();
  if (orderError) return json({ error: "Unable to load delivery reference." }, 500, cors);
  if (!order) return json({ error: "Order not found." }, 404, cors);

  const isOberOrder = order.delivery_preference === "ober" || order.external_delivery_provider === "ober";
  if (!isOberOrder) return json({ available: false, reason: "not_an_ober_delivery" }, 200, cors);

  const externalDeliveryId = String(order.external_delivery_id || "").trim();
  if (order.external_delivery_provider !== "ober" || !uuid.test(externalDeliveryId)) {
    const readyForDispatch = order.status === "confirmed" &&
      ["verified", "not_required"].includes(String(order.payment_status));
    return json({
      available: true,
      delivery_id: null,
      status: readyForDispatch ? "awaiting_dispatch" : "awaiting_merchant",
      delivery_address: order.customer_address || "Dirección de entrega",
      delivery_latitude: order.delivery_latitude == null ? null : Number(order.delivery_latitude),
      delivery_longitude: order.delivery_longitude == null ? null : Number(order.delivery_longitude),
      timestamps: { updated_at: order.external_delivery_updated_at || null },
      location: null,
      driver: null,
      events: [],
    }, 200, cors);
  }

  const { data: vaultPartnerKey, error: vaultError } = await admin.rpc("get_ober_integration_secret", {
    p_name: "OBER_PARTNER_API_KEY",
  });
  const partnerKey = Deno.env.get("OBER_PARTNER_API_KEY") || String(vaultPartnerKey || "");
  if (partnerKey.length < 32) {
    console.error("Ober tracking credentials are unavailable", { vaultError: Boolean(vaultError) });
    return json({ error: "Secure Ober connection is not configured." }, 503, cors);
  }

  const endpoint = Deno.env.get("OBER_PARTNER_TRACKING_URL") ||
    "https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-public-delivery-tracking";
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ober-partner-key": partnerKey },
      body: JSON.stringify({
        external_order_id: order.id,
        external_store_id: tracking.store_id,
        tracking_code: trackingCode,
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return json({ error: "Ober tracking is temporarily unavailable." }, 502, cors);
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Ober tracking proxy rejected", { status: response.status, orderId: order.id, statusCode: response.status });
    return json({ error: "Unable to retrieve Ober delivery tracking." }, response.status >= 500 ? 502 : response.status, cors);
  }

  const delivery = result?.delivery;
  if (!delivery) return json({ available: false, reason: "delivery_not_found" }, 200, cors);

  return json({
    available: true,
    delivery_id: externalDeliveryId,
    status: delivery.status || order.external_delivery_status || "searching",
    timestamps: { updated_at: order.external_delivery_updated_at || null },
    location: delivery.location ? { ...delivery.location, is_fresh: true } : null,
    driver: delivery.driver || null,
    store_name: delivery.store_name || null,
    pickup_address: delivery.pickup_address || null,
    delivery_address: delivery.delivery_address || null,
    events: [],
  }, 200, cors);
});
