import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "https://uozukxwezkqpfhjlzwjz.supabase.co";
const SUPABASE_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO";
const CANONICAL_ORIGIN = "https://whatsshop.app";

const escapeHtml = (value: unknown) => String(value ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function absoluteImage(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw || raw.startsWith("data:")) return "";
  try {
    const resolved = raw.startsWith("/storage/v1/object/public/")
      ? new URL(raw, SUPABASE_URL)
      : new URL(raw, CANONICAL_ORIGIN);
    // Older product rows may contain a broken public-domain URL such as
    // https://whatsshop.app/storage/v1/object/public/catalog-media/...
    // Storage objects are served by Supabase (or its configured media CDN),
    // never by the app's HTML origin.
    if (resolved.pathname.startsWith("/storage/v1/object/public/catalog-media/")) {
      resolved.protocol = "https:";
      resolved.host = new URL(SUPABASE_URL).host;
    }
    return resolved.protocol === "https:" ? resolved.toString() : "";
  } catch {
    return "";
  }
}

const jsonHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
};

async function fetchRows(table: string, params: URLSearchParams) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${params.toString()}`, {
    headers: jsonHeaders,
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw new Error(`Supabase ${table} query failed: ${response.status}`);
  return await response.json();
}

function htmlResponse(html: string, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300",
      "Vary": "User-Agent",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
  const productId = (url.searchParams.get("producto") ?? url.searchParams.get("product") ?? "").trim();

  if (!/^[a-z0-9-]{3,60}$/.test(slug) || productId.length > 128) {
    return new Response("Enlace no válido", { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  try {
    const storeParams = new URLSearchParams({
      select: "id,parent_store_id,store_name,slug,tagline,logo_url,published,status,subscription_expires_at,country_code",
      slug: `eq.${slug}`,
      published: "eq.true",
      status: "eq.active",
      limit: "1",
    });
    const stores = await fetchRows("stores", storeParams);
    const store = stores?.[0];

    if (!store || !store.published || store.status !== "active" ||
      (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now())) {
      return new Response("Catálogo no disponible", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }

    const canonical = new URL(`/tienda/${encodeURIComponent(slug)}`, CANONICAL_ORIGIN);
    if (productId) canonical.searchParams.set("producto", productId);

    let product: Record<string, unknown> | null = null;
    if (productId) {
      const productParams = new URLSearchParams({
        select: "id,store_id,is_public,name,description,price,image_url,gallery_urls,updated_at",
        id: `eq.${productId}`,
        is_public: "eq.true",
        limit: "1",
      });
      const rows = await fetchRows("products", productParams);
      const candidate = rows?.[0];
      const catalogStoreId = String(store.parent_store_id || store.id);
      if (candidate && (candidate.store_id === catalogStoreId || candidate.store_id === store.id)) {
        product = candidate;
      }
      if (!product) {
        return new Response("Producto no disponible", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }
    }

    const storeName = String(store.store_name || "Tienda WhatsShop").slice(0, 100);
    const productName = String(product?.name || "").slice(0, 120);
    const title = product ? `${productName} | ${storeName}` : `${storeName} | WhatsShop`;
    const description = product
      ? [
          String(product.description || "").trim(),
          product.price != null
            ? `Precio: ${/^(NI|\\+505)$/i.test(String(store.country_code || "")) ? "C$" : "$"} ${Number(product.price).toLocaleString("es-NI")}`
            : "",
          `Disponible en ${storeName} — WhatsShop`,
        ].filter(Boolean).join(" · ").slice(0, 240)
      : String(store.tagline || `Descubre el catálogo de ${storeName} y realiza tus pedidos directamente por WhatsApp.`).slice(0, 240);

    const gallery = Array.isArray(product?.gallery_urls) ? product.gallery_urls : [];
    const imageCandidates = product
      ? [product.image_url, ...gallery]
      : [store.logo_url];
    const image = imageCandidates.map(absoluteImage).find(Boolean) || "";
    const imageAlt = product ? productName : `Logotipo de ${storeName}`;

    const meta = (property: string, content: string) =>
      `<meta property="${property}" content="${escapeHtml(content)}">`;
    const named = (name: string, content: string) =>
      `<meta name="${name}" content="${escapeHtml(content)}">`;
    const imageTags = image ? `
      ${meta("og:image", image)}
      ${meta("og:image:secure_url", image)}
      ${meta("og:image:alt", imageAlt)}
      ${meta("og:image:type", image.toLowerCase().split("?")[0].endsWith(".png") ? "image/png" : image.toLowerCase().split("?")[0].endsWith(".webp") ? "image/webp" : "image/jpeg")}
      ${named("twitter:image", image)}
      ${named("twitter:image:alt", imageAlt)}` : "";

    const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
${named("description", description)}
${meta("og:site_name", storeName)}
${meta("og:locale", "es_NI")}
${meta("og:type", product ? "product" : "website")}
${meta("og:title", title)}
${meta("og:description", description)}
${meta("og:url", canonical.toString())}
${named("twitter:card", "summary_large_image")}
${named("twitter:title", title)}
${named("twitter:description", description)}
${imageTags}
<link rel="canonical" href="${escapeHtml(canonical.toString())}">
</head><body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(imageAlt)}">` : ""}<a href="${escapeHtml(canonical.toString())}">Abrir en WhatsShop</a></main></body></html>`;

    const userAgent = request.headers.get("user-agent") ?? "";
    const isCrawler = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot|Pinterest|Googlebot|bingbot/i.test(userAgent);
    if (!isCrawler && userAgent) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: canonical.toString(),
          "Cache-Control": "private, no-store",
          Vary: "User-Agent",
        },
      });
    }

    return htmlResponse(html);
  } catch (error) {
    console.error("social-preview failed", error);
    return new Response("No se pudo generar la vista previa", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", Vary: "User-Agent" },
    });
  }
});
