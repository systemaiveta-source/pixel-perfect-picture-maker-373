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

  const query = new URLSearchParams({
    select: "id,business_name,slug,category,description,logo_url,phone,whatsapp_number,address,city,region,country_code,latitude,longitude,google_maps_url",
    store_id: "is.null",
    membership_status: "eq.active",
    is_published: "eq.true",
    order: "business_name.asc",
    limit: "300",
    or: `(membership_expires_at.is.null,membership_expires_at.gt.${new Date().toISOString()})`,
  });
  if (filters.slug) query.set("slug", `eq.${filters.slug.slice(0, 90)}`);
  if (filters.category) query.set("category", `eq.${filters.category.slice(0, 60)}`);

  const response = await fetch(`${supabaseUrl}/rest/v1/business_directory_entries?${query.toString()}`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" },
  });
  if (!response.ok) {
    console.error("Directory query failed:", response.status, await response.text());
    return json({ error: "No se pudo consultar el directorio." }, 502);
  }

  let businesses = await response.json() as Array<Record<string, unknown>>;
  if (filters.search) {
    const term = filters.search.trim().toLocaleLowerCase().slice(0, 80);
    businesses = businesses.filter((business) =>
      ["business_name", "description", "category", "address", "city", "region"]
        .some((key) => String(business[key] || "").toLocaleLowerCase().includes(term))
    );
  }
  if (filters.city) {
    const city = filters.city.trim().toLocaleLowerCase().slice(0, 80);
    businesses = businesses.filter((business) => String(business.city || "").toLocaleLowerCase().includes(city));
  }
  return json({ businesses: Array.isArray(businesses) ? businesses : [] });
});
