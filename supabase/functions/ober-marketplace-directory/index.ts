import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://oberr.app",
  "https://www.oberr.app",
  "https://whatsshop.app",
  "https://www.whatsshop.app",
]);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const corsOrigin = allowedOrigins.has(origin) ? origin : "https://oberr.app";
  const headers = {
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "public, max-age=60, s-maxage=60",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...headers, "Content-Type": "application/json" },
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "GET") return json({ error: "Method not allowed." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Marketplace service unavailable." }, 503);

  const params = new URL(req.url).searchParams;
  const search = (params.get("q") || "").trim().slice(0, 60).replace(/[%,()]/g, "");
  const category = (params.get("category") || "").trim().slice(0, 40);
  const country = (params.get("country") || "").trim().toUpperCase().slice(0, 2);
  const limit = Math.min(100, Math.max(1, Number.parseInt(params.get("limit") || "50", 10) || 50));
  const now = new Date().toISOString();

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  let query = admin.from("stores")
    .select("id,store_name,slug,store_category,tagline,logo_url,city,store_country_code,country_code,store_address,latitude,longitude,created_at")
    .eq("published", true).eq("status", "active").eq("is_business_branch", false)
    .or(`subscription_expires_at.is.null,subscription_expires_at.gt.${now}`)
    .order("created_at", { ascending: false }).limit(limit);

  if (category) query = query.eq("store_category", category);
  if (country) query = query.or(`store_country_code.eq.${country},country_code.eq.${country}`);
  if (search) query = query.ilike("store_name", `%${search}%`);

  const { data, error } = await query;
  if (error) {
    console.error("Ober marketplace directory query failed", { code: error.code, message: error.message });
    return json({ error: "No se pudo cargar el directorio de comercios." }, 500);
  }

  const stores = (data || []).map((store) => ({
    id: store.id, name: store.store_name, slug: store.slug,
    category: store.store_category || "tienda", tagline: store.tagline || "",
    logoUrl: store.logo_url || "", city: store.city || "",
    countryCode: store.store_country_code || store.country_code || "",
    pickupAddress: store.store_address || "",
    pickupLatitude: store.latitude, pickupLongitude: store.longitude,
  }));
  return json({ stores, count: stores.length, source: "WhatsShop" });
});
