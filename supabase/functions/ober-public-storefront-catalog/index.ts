import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://oberr.app", "https://www.oberr.app",
  "https://whatsshop.app", "https://www.whatsshop.app",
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
    "Cache-Control": "public, max-age=30, s-maxage=30",
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...headers, "Content-Type": "application/json" },
  });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "GET") return json({ error: "Method not allowed." }, 405);

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !serviceKey) return json({ error: "Marketplace service unavailable." }, 503);

  const slug = (new URL(req.url).searchParams.get("slug") || "").trim().toLowerCase();
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return json({ error: "La tienda solicitada no es válida." }, 400);

  const admin = createClient(projectUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: store, error: storeError } = await admin.from("stores")
    .select("id,store_name,slug,store_category,tagline,logo_url,city,published,status,subscription_expires_at,parent_store_id,is_business_branch")
    .eq("slug", slug).maybeSingle();

  if (storeError) {
    console.error("Ober storefront lookup failed", { code: storeError.code, message: storeError.message });
    return json({ error: "No se pudo cargar esta tienda." }, 500);
  }
  if (!store || !store.published || store.status !== "active" ||
      (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now())) {
    return json({ error: "Esta tienda no está disponible." }, 404);
  }

  const catalogStoreId = store.parent_store_id || store.id;
  if (store.parent_store_id) {
    const { data: parent, error: parentError } = await admin.from("stores")
      .select("id,published,status,subscription_expires_at")
      .eq("id", catalogStoreId).maybeSingle();
    if (parentError || !parent || !parent.published || parent.status !== "active" ||
        (parent.subscription_expires_at && new Date(parent.subscription_expires_at).getTime() <= Date.now())) {
      return json({ error: "Esta tienda no está disponible." }, 404);
    }
  }

  const [{ data: settings, error: settingsError }, { data: categories, error: categoriesError }, { data: products, error: productsError }] = await Promise.all([
    admin.from("store_settings")
      .select("is_public,story_title,story_body,location_line,hours_line,currency,show_prices,show_out_of_stock,delivery_note,order_greeting,hero_image_url,hero_cta_label,checkout_payment_enabled,checkout_payment_methods,checkout_shipping_enabled,checkout_shipping_methods")
      .eq("store_id", store.id).maybeSingle(),
    admin.from("categories").select("id,name,sort_order")
      .eq("store_id", catalogStoreId).eq("is_public", true).order("sort_order").limit(100),
    admin.from("products")
      .select("id,name,category,price,compare_at_price,description,image_url,gallery_urls,variants,stock_status,stock_quantity,featured,category_data,created_at")
      .eq("store_id", catalogStoreId).eq("is_public", true).neq("stock_status", "out_of_stock")
      .or("stock_quantity.is.null,stock_quantity.gt.0")
      .order("featured", { ascending: false }).order("created_at", { ascending: false }).limit(500),
  ]);

  if (settingsError || categoriesError || productsError) {
    console.error("Ober storefront catalog query failed", {
      settings: settingsError?.code, categories: categoriesError?.code, products: productsError?.code,
    });
    return json({ error: "No se pudo cargar el catálogo de esta tienda." }, 500);
  }
  if (!settings || !settings.is_public) return json({ error: "Esta tienda no está disponible." }, 404);

  const safePaymentMethods = Array.isArray(settings.checkout_payment_methods)
    ? settings.checkout_payment_methods.filter((method: Record<string, unknown>) => method?.enabled === true)
    : [];
  const safeShippingMethods = Array.isArray(settings.checkout_shipping_methods)
    ? settings.checkout_shipping_methods.filter((method: Record<string, unknown>) => method?.enabled === true)
    : [];

  return json({
    source: "WhatsShop",
    store: {
      id: store.id, name: store.store_name, slug: store.slug,
      category: store.store_category || "tienda", tagline: store.tagline || "",
      logoUrl: store.logo_url || "", city: store.city || "",
    },
    settings: {
      storyTitle: settings.story_title || "", storyBody: settings.story_body || "",
      locationLine: settings.location_line || "", hoursLine: settings.hours_line || "",
      currency: settings.currency || "NIO", showPrices: settings.show_prices !== false,
      showOutOfStock: settings.show_out_of_stock === true,
      deliveryNote: settings.delivery_note || "", orderGreeting: settings.order_greeting || "",
      heroImageUrl: settings.hero_image_url || "", heroCtaLabel: settings.hero_cta_label || "",
      checkoutPaymentEnabled: settings.checkout_payment_enabled === true,
      checkoutPaymentMethods: safePaymentMethods,
      checkoutShippingEnabled: settings.checkout_shipping_enabled === true,
      checkoutShippingMethods: safeShippingMethods,
    },
    categories: (categories || []).map((item) => ({
      id: item.id, name: item.name, sortOrder: item.sort_order,
    })),
    products: (products || []).map((item) => ({
      id: item.id, name: item.name, category: item.category || "",
      price: Number(item.price || 0), compareAtPrice: Number(item.compare_at_price || 0),
      description: item.description || "", imageUrl: item.image_url || "",
      galleryUrls: Array.isArray(item.gallery_urls) ? item.gallery_urls : [],
      variants: Array.isArray(item.variants) ? item.variants : [],
      stockStatus: item.stock_status || "available", stockQuantity: item.stock_quantity,
      featured: item.featured === true, categoryData: item.category_data || {},
    })),
  });
});
