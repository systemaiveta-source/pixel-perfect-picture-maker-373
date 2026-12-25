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
  // Explicit scope keeps each Ober experience separate. Ober Eats requests
  // stores_only; Ober's general destination search requests all. WhatsShop Go
  // retains its historical combined result by default.
  const isOberOrigin = origin === "https://oberr.app" || origin === "https://www.oberr.app";
  const isWhatsShopOrigin = origin === "https://whatsshop.app" || origin === "https://www.whatsshop.app";
  const requestedScope = params.get("scope");
  const includeDirectoryEntries = isOberOrigin
    ? requestedScope === "all"
    : isWhatsShopOrigin && requestedScope !== "stores_only";
  const search = (params.get("q") || "").trim().slice(0, 60).replace(/[%,()]/g, "");
  const category = (params.get("category") || "").trim().slice(0, 40);
  const country = (params.get("country") || "").trim().toUpperCase().slice(0, 4);
  const limit = Math.min(100, Math.max(1, Number.parseInt(params.get("limit") || "50", 10) || 50));
  const now = new Date().toISOString();
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Include primary stores and their separately registered branch stores.
  // Each row keeps its own id, address and GPS coordinates.
  let storeQuery = admin.from("stores")
    .select("id,store_name,slug,store_category,tagline,logo_url,city,region,store_address,latitude,longitude,whatsapp_number,store_country_code,country_code,is_business_branch,created_at")
    .eq("published", true).eq("status", "active").eq("membership_status", "active")
    .or(`subscription_expires_at.is.null,subscription_expires_at.gt.${now}`)
    .order("created_at", { ascending: false }).limit(limit);
  if (category) storeQuery = storeQuery.eq("store_category", category);
  if (country) storeQuery = storeQuery.or(`store_country_code.eq.${country},country_code.eq.${country}`);
  if (search) storeQuery = storeQuery.ilike("store_name", `%${search}%`);

  const directoryQuery = admin.from("business_directory_entries")
    .select("id,store_id,business_name,slug,category,description,logo_url,phone,whatsapp_number,address,city,region,country_code,latitude,longitude,google_maps_url,membership_status,membership_expires_at,created_at")
    .eq("is_published", true).eq("membership_status", "active")
    .order("created_at", { ascending: false }).limit(500);

  const directoryResult = includeDirectoryEntries
    ? await directoryQuery
    : { data: [], error: null };
  const [{ data: stores, error: storeError }, { data: entries, error: directoryError }] = await Promise.all([
    storeQuery,
    Promise.resolve(directoryResult),
  ]);
  if (storeError || directoryError) {
    console.error("Ober marketplace directory query failed", {
      storeCode: storeError?.code, directoryCode: directoryError?.code,
      directoryMessage: directoryError?.message,
    });
    return json({ error: "No se pudo cargar el directorio de comercios." }, 500);
  }

  const activeEntries = (entries || []).filter((entry) =>
    !entry.membership_expires_at || new Date(entry.membership_expires_at).getTime() > Date.now()
  );
  const eligibleEntries = activeEntries.filter((entry) => {
    if (entry.store_id) return false;
    const matchesCategory = !category || entry.category === category;
    const matchesCountry = !country || entry.country_code === country;
    const term = search.toLocaleLowerCase();
    const matchesSearch = !term || [entry.business_name, entry.address, entry.city].some((value) => String(value || "").toLocaleLowerCase().includes(term));
    return matchesCategory && matchesCountry && matchesSearch;
  });
  const directoryByStore = new Map(activeEntries.filter((entry) => entry.store_id).map((entry) => [entry.store_id, entry]));
  const storeResults = (stores || []).map((store) => {
    const membership = directoryByStore.get(store.id);
    return ({
      id: store.id, name: store.store_name, slug: store.slug,
      category: store.store_category || "tienda", tagline: store.tagline || "",
      description: store.tagline || "", logoUrl: store.logo_url || "",
      city: store.city || "", region: store.region || "", address: store.store_address || "",
      latitude: store.latitude, longitude: store.longitude,
      phone: store.whatsapp_number || "", whatsappNumber: store.whatsapp_number || "",
      googleMapsUrl: "", countryCode: store.store_country_code || store.country_code || "",
      hasStore: true, source: "whatsshop",
      isBusinessBranch: Boolean(store.is_business_branch),
      directoryMembership: membership?.membership_status || null,
      directoryMembershipExpiresAt: membership?.membership_expires_at || null,
    });
  });
  const directoryResults = includeDirectoryEntries ? eligibleEntries.filter((entry) => !entry.store_id).map((entry) => ({
    id: entry.id, name: entry.business_name, slug: entry.slug,
    category: entry.category || "otros", tagline: "", description: entry.description || "",
    logoUrl: entry.logo_url || "", city: entry.city || "", region: entry.region || "",
    address: entry.address || "", latitude: entry.latitude, longitude: entry.longitude,
    phone: entry.phone || "", whatsappNumber: entry.whatsapp_number || "",
    googleMapsUrl: entry.google_maps_url || "", countryCode: entry.country_code || "",
    hasStore: false, source: "directory", isBusinessBranch: false,
  })) : [];
  const results = [...storeResults, ...directoryResults]
    .sort((a, b) => a.name.localeCompare(b.name, "es"))
    .slice(0, limit * 2);
  return json({ stores: results, count: results.length, source: "WhatsShop Go" });
});
