import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "public, max-age=60, s-maxage=60" },
  });
}

function validFilter(value: string | undefined, maxLength: number) {
  return Boolean(value && value.length <= maxLength && /^[a-z0-9-]+$/i.test(value));
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "Método no permitido." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Directorio temporalmente no disponible." }, 503);

  let filters: { slug?: string; category?: string; search?: string; city?: string } = {};
  if (request.method === "POST") {
    try { filters = await request.json(); } catch { return json({ error: "Filtros inválidos." }, 400); }
  } else {
    const url = new URL(request.url);
    filters = {
      slug: url.searchParams.get("slug") || undefined,
      category: url.searchParams.get("category") || undefined,
      search: url.searchParams.get("search") || undefined,
      city: url.searchParams.get("city") || undefined,
    };
  }

  if (filters.slug && !validFilter(filters.slug, 100)) return json({ error: "Identificador de comercio inválido." }, 400);
  if (filters.category && !validFilter(filters.category, 60)) return json({ error: "Categoría inválida." }, 400);

  const storeSlug = filters.slug?.startsWith("tienda--") ? filters.slug.slice("tienda--".length) : undefined;
  const isStoreLookup = Boolean(filters.slug?.startsWith("tienda--"));
  const now = new Date().toISOString();

  const directoryQuery = new URLSearchParams({
    select: "id,business_name,slug,category,description,logo_url,phone,whatsapp_number,address,city,region,country_code,latitude,longitude,google_maps_url",
    store_id: "is.null",
    membership_status: "eq.active",
    is_published: "eq.true",
    order: "business_name.asc",
    limit: "300",
    or: `(membership_expires_at.is.null,membership_expires_at.gt.${now})`,
  });
  if (filters.slug && !isStoreLookup) directoryQuery.set("slug", `eq.${filters.slug}`);
  if (filters.category) directoryQuery.set("category", `eq.${filters.category}`);

  const storesQuery = new URLSearchParams({
    select: "id,store_name,slug,store_category,tagline,logo_url,whatsapp_number,store_address,city,region,store_country_code,country_code,latitude,longitude,business_directory_entries!inner(business_name,category,description,logo_url,phone,whatsapp_number,address,city,region,country_code,latitude,longitude,google_maps_url,membership_status,is_published,membership_expires_at)",
    published: "eq.true",
    status: "eq.active",
    is_business_branch: "eq.false",
    "business_directory_entries.membership_status": "eq.active",
    "business_directory_entries.is_published": "eq.true",
    "business_directory_entries.or": `(membership_expires_at.is.null,membership_expires_at.gt.${now})`,
    order: "store_name.asc",
    limit: "500",
    or: `(subscription_expires_at.is.null,subscription_expires_at.gt.${now})`,
  });
  if (storeSlug) storesQuery.set("slug", `eq.${storeSlug}`);
  if (filters.category) storesQuery.set("store_category", `eq.${filters.category}`);

  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" };
  const requests: Promise<Response>[] = [];
  if (!isStoreLookup) {
    requests.push(fetch(`${supabaseUrl}/rest/v1/business_directory_entries?${directoryQuery.toString()}`, { headers }));
  }
  if (!filters.slug || isStoreLookup) {
    requests.push(fetch(`${supabaseUrl}/rest/v1/stores?${storesQuery.toString()}`, { headers }));
  }

  const responses = await Promise.all(requests);
  if (responses.some((response) => !response.ok)) {
    for (const response of responses) {
      if (!response.ok) console.error("Public directory query failed:", response.status, await response.text());
    }
    return json({ error: "No se pudo consultar el directorio." }, 502);
  }

  const rawRows = await Promise.all(responses.map((response) => response.json()));
  const directoryRows = rawRows.find((rows) => Array.isArray(rows) && rows.some((row: Record<string, unknown>) => "business_name" in row)) as Array<Record<string, unknown>> | undefined;
  const storeRows = rawRows.find((rows) => Array.isArray(rows) && rows.some((row: Record<string, unknown>) => "store_name" in row)) as Array<Record<string, unknown>> | undefined;

  const businesses: Array<Record<string, unknown>> = [
    ...(storeRows || []).map((store) => {
      const linkedEntries = store.business_directory_entries as Array<Record<string, unknown>> | Record<string, unknown> | undefined;
      const linkedEntry = Array.isArray(linkedEntries) ? linkedEntries[0] : linkedEntries;
      return {
        id: `store:${store.id}`,
        business_name: linkedEntry?.business_name || store.store_name,
        slug: `tienda--${store.slug}`,
        category: linkedEntry?.category || store.store_category || "tienda",
        description: linkedEntry?.description || store.tagline || "",
        logo_url: linkedEntry?.logo_url || store.logo_url || "",
        phone: linkedEntry?.phone || store.whatsapp_number || "",
        whatsapp_number: linkedEntry?.whatsapp_number || store.whatsapp_number || "",
        address: linkedEntry?.address || store.store_address || "",
        city: linkedEntry?.city || store.city || "",
        region: linkedEntry?.region || store.region || "",
        country_code: linkedEntry?.country_code || store.store_country_code || store.country_code || "+505",
        latitude: linkedEntry?.latitude ?? store.latitude ?? null,
        longitude: linkedEntry?.longitude ?? store.longitude ?? null,
        google_maps_url: linkedEntry?.google_maps_url || "",
      };
    }),
    ...(directoryRows || []),
  ];

  let filtered = businesses;
  if (filters.search) {
    const term = filters.search.trim().toLocaleLowerCase().slice(0, 80);
    filtered = filtered.filter((business) =>
      ["business_name", "description", "category", "address", "city", "region"]
        .some((key) => String(business[key] || "").toLocaleLowerCase().includes(term))
    );
  }
  if (filters.city) {
    const city = filters.city.trim().toLocaleLowerCase().slice(0, 80);
    filtered = filtered.filter((business) => String(business.city || "").toLocaleLowerCase().includes(city));
  }

  filtered.sort((a, b) => String(a.business_name || "").localeCompare(String(b.business_name || ""), "es"));
  return json({ businesses: filtered });
});
