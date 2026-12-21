import { createClient } from "npm:@supabase/supabase-js@2";

const validCoord = (v: unknown, limit: number) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= limit;
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const allowedOrigin =
    origin === "https://whatsshop.app" ||
    origin === "https://www.whatsshop.app" ||
    origin === "https://whatsshop.lovable.app" ||
    /^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin);
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": allowedOrigin ? origin : "https://whatsshop.app",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-ober-partner-key, idempotency-key",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...corsHeaders },
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Server configuration incomplete." }, 503);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const storeId = String(body.store_id || "");
  const deliveryLat = body.delivery_latitude;
  const deliveryLon = body.delivery_longitude;
  const currencyCode = String(body.currency_code || "").toUpperCase();
  if (!storeId || storeId.length > 120 || !validCoord(deliveryLat, 90) || !validCoord(deliveryLon, 180) || !/^[A-Z]{3}$/.test(currencyCode)) {
    return json({ error: "Comparte una ubicación GPS válida para cotizar el delivery." }, 400);
  }
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: store, error: storeError } = await admin.from("stores")
    .select("id,published,status,store_address,city,latitude,longitude,store_country_code,country_code,updated_at")
    .eq("id", storeId).maybeSingle();
  if (storeError || !store || store.published !== true || store.status !== "active") return json({ error: "La tienda no está disponible para cotizar OBER." }, 404);
  if (!validCoord(store.latitude, 90) || !validCoord(store.longitude, 180) || !store.city || !(store.store_country_code || store.country_code)) {
    // Stable code: the checkout shows a calm notice for this case only, never for provider outages.
    return json({
      error: "Este comercio no está recibiendo pedidos de Ober en este momento. Puedes intentar realizar tu pedido con el método de envío del comercio.",
      code: "merchant_pickup_not_configured",
    }, 422);
  }
  // Match OBER's currency contract without querying a currencies table in WhatsShop
  // (that relation does not exist in the WhatsShop database). NIO uses minor_unit=0.
  const zeroDecimalCurrencies = new Set(["BIF","CLP","DJF","GNF","ISK","JPY","KMF","KRW","NIO","PYG","RWF","UGX","UYI","VND","VUV","XAF","XOF","XPF"]);
  const threeDecimalCurrencies = new Set(["BHD","IQD","JOD","KWD","LYD","OMR","TND"]);
  const currencyExponent = zeroDecimalCurrencies.has(currencyCode) ? 0 : threeDecimalCurrencies.has(currencyCode) ? 3 : 2;
  const { data: vaultPartnerKey, error: vaultError } = await admin.rpc("get_ober_integration_secret", { p_name: "OBER_PARTNER_API_KEY" });
  const partnerKey = Deno.env.get("OBER_PARTNER_API_KEY") || String(vaultPartnerKey || "");
  if (vaultError || partnerKey.length < 32) return json({ error: "La conexión segura con OBER no está configurada." }, 503);
  const endpoint = Deno.env.get("OBER_PARTNER_QUOTE_API_URL") || "https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-quote-external-delivery";
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ober-partner-key": partnerKey },
      body: JSON.stringify({
        country_calling_code: store.store_country_code || store.country_code,
        city_name: store.city,
        currency_code: currencyCode,
        currency_exponent: currencyExponent,
        pickup_latitude: Number(store.latitude),
        pickup_longitude: Number(store.longitude),
        delivery_latitude: deliveryLat,
        delivery_longitude: deliveryLon,
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return json({ error: "OBER no está disponible para calcular la tarifa en este momento." }, 502);
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.quote) return json({ error: result.error || "No se pudo calcular la tarifa de OBER." }, response.status >= 400 ? response.status : 502);
  return json({ quote: result.quote, currency: currencyCode, currency_exponent: currencyExponent });
});
