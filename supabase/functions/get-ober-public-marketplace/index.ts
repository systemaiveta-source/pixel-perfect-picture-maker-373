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

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const allowed = allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin);
  const cors = {
    "Access-Control-Allow-Origin": allowed ? origin : "https://oberr.app",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "GET" && req.method !== "POST") return json({ error: "Method not allowed." }, 405, cors);

  const url = Deno.env.get("SUPABASE_URL");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !service) return json({ error: "Marketplace service is not configured." }, 503, cors);

  let slug = "";
  try {
    if (req.method === "GET") slug = new URL(req.url).searchParams.get("slug")?.trim().toLowerCase() || "";
    else {
      const body = await req.json();
      slug = typeof body?.slug === "string" ? body.slug.trim().toLowerCase() : "";
    }
  } catch {
    return json({ error: "Invalid request body." }, 400, cors);
  }

  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const now = new Date().toISOString();

  if (!slug) {
    const { data, error } = await admin.from("stores")
      .select("store_name,slug,store_category,logo_url,tagline,city,region")
      .eq("published", true).eq("status", "active").eq("is_business_branch", false)
      .or(`subscription_expires_at.is.null,subscription_expires_at.gt.${now}`)
      .order("created_at", { ascending: false }).limit(100);
    if (error) return json({ error: "Unable to load public stores." }, 500, cors);
    return json({
      stores: (data || []).map((store) => ({
        name: store.store_name,
        slug: store.slug,
        category: store.store_category,
        logo_url: store.logo_url,
        tagline: store.tagline,
        city: store.city,
        region: store.region,
      })),
    }, 200, cors);
  }

  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return json({ error: "Invalid store slug." }, 400, cors);

  const { data: store, error: storeError } = await admin.from("stores")
    .select("id,store_name,slug,store_category,logo_url,tagline,city,region,published,status,subscription_expires_at,parent_store_id,is_business_branch")
    .eq("slug", slug).maybeSingle();
  if (storeError) return json({ error: "Unable to load store." }, 500, cors);
  if (!store || !store.published || store.status !== "active") {
    return json({ error: "Store not found." }, 404, cors);
  }
  if (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now()) {
    return json({ error: "Store not found." }, 404, cors);
  }

  let catalogStoreId = store.id;
  if (store.parent_store_id) {
    const { data: parent, error: parentError } = await admin.from("stores")
      .select("id,published,status,subscription_expires_at")
      .eq("id", store.parent_store_id).maybeSingle();
    if (parentError) return json({ error: "Unable to verify store availability." }, 500, cors);
    if (!parent || !parent.published || parent.status !== "active" ||
      (parent.subscription_expires_at && new Date(parent.subscription_expires_at).getTime() <= Date.now())) {
      return json({ error: "Store not found." }, 404, cors);
    }
    catalogStoreId = parent.id;
  }

  const settingsFields = [
    "currency", "show_prices", "show_out_of_stock", "show_sku", "story_title", "story_body",
    "location_line", "hours_line", "delivery_note", "order_greeting", "hero_image_url",
    "hero_cta_label", "hero_design", "image_carousel", "theme_preset", "custom_accent",
    "font_pairing", "hero_layout", "grid_columns", "product_display_mode", "image_ratio",
    "card_radius", "announcement_text", "show_announcement", "storefront_layout",
  ].join(",");
  const [{ data: settings, error: settingsError }, { data: categories, error: categoriesError }, { data: products, error: productsError }] = await Promise.all([
    admin.from("store_settings").select(settingsFields).eq("store_id", store.id).maybeSingle(),
    admin.from("categories").select("name,sort_order").eq("store_id", catalogStoreId).eq("is_public", true).order("sort_order"),
    admin.from("products")
      .select("id,name,category,price,compare_at_price,description,image_url,gallery_urls,variants,featured")
      .eq("store_id", catalogStoreId).eq("is_public", true).neq("stock_status", "out_of_stock")
      .or("stock_quantity.is.null,stock_quantity.gt.0")
      .order("created_at", { ascending: false }).limit(300),
  ]);

  if (settingsError || !settings) return json({ error: "Public storefront is unavailable." }, 404, cors);
  if (categoriesError || productsError) return json({ error: "Unable to load public catalog." }, 500, cors);

  return json({
    store: {
      name: store.store_name,
      slug: store.slug,
      category: store.store_category,
      logo_url: store.logo_url,
      tagline: store.tagline,
      city: store.city,
      region: store.region,
    },
    settings,
    categories: categories || [],
    products: products || [],
  }, 200, cors);
});
