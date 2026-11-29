import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "https://uozukxwezkqpfhjlzwjz.supabase.co").replace(/\/+$/, "");
const SUPABASE_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO";
const FUNCTION_URL = `${SUPABASE_URL}/functions/v1/store-pwa-manifest`;
const ALLOWED_ORIGINS = new Set([
  "https://whatsshop.app",
  "https://whatsahop.lovable.app",
  "https://whatsshop.lovable.app",
  "https://id-preview--afeb2a03-03b7-4a03-8481-6795ccd206e3.lovable.app",
  "http://localhost:5173",
  "http://localhost:3000",
]);

type Store = {
  store_name?: string;
  slug?: string;
  tagline?: string | null;
  logo_url?: string | null;
  published?: boolean;
  status?: string;
  subscription_expires_at?: string | null;
};

function responseHeaders(origin: string, contentType: string, cache = "no-store") {
  return {
    "Content-Type": contentType,
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  };
}

function validOrigin(value: string | null) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    return parsed.origin === value && ALLOWED_ORIGINS.has(parsed.origin) ? parsed.origin : null;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

async function loadStore(slug: string): Promise<Store | null> {
  const params = new URLSearchParams({
    select: "store_name,slug,tagline,logo_url,published,status,subscription_expires_at",
    slug: `eq.${slug}`,
    published: "eq.true",
    status: "eq.active",
    limit: "1",
  });
  const response = await fetch(`${SUPABASE_URL}/rest/v1/stores?${params.toString()}`, {
    headers: { apikey: SUPABASE_KEY },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`Store lookup failed: ${response.status}`);
  const rows = await response.json() as Store[];
  const store = rows[0];
  if (!store || store.published !== true || store.status !== "active") return null;
  if (store.subscription_expires_at && new Date(store.subscription_expires_at).getTime() <= Date.now()) return null;
  return store;
}

async function renderStoreIcon(store: Store): Promise<string> {
  const raw = String(store.logo_url ?? "").trim();
  let embedded = "";
  let mime = "";
  if (raw) {
    try {
      const logoUrl = new URL(raw);
      const isPublicCatalogLogo =
        logoUrl.origin === SUPABASE_URL &&
        logoUrl.pathname.startsWith("/storage/v1/object/public/catalog-media/");
      if (isPublicCatalogLogo) {
        const response = await fetch(logoUrl, {
          signal: AbortSignal.timeout(4000),
          headers: { Accept: "image/png,image/jpeg,image/webp" },
        });
        const detectedMime = (response.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
        if (response.ok && ["image/png", "image/jpeg", "image/webp"].includes(detectedMime)) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (bytes.length > 0 && bytes.length <= 2 * 1024 * 1024) {
            embedded = bytesToBase64(bytes);
            mime = detectedMime;
          }
        }
      }
    } catch {
      // Use the branded fallback when the stored logo cannot be loaded.
    }
  }

  const inner = embedded
    ? `<image href="data:${mime};base64,${embedded}" x="48" y="48" width="416" height="416" preserveAspectRatio="xMidYMid meet"/>`
    : `<text x="256" y="320" text-anchor="middle" font-family="Arial,sans-serif" font-size="240" font-weight="700" fill="#ffffff">${String(store.store_name ?? "T").trim().slice(0, 1).replace(/[<>&"']/g, "") || "T"}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#1B5E3A"/>${inner}</svg>`;
}

Deno.serve(async (request: Request) => {
  const url = new URL(request.url);
  const origin = validOrigin(request.headers.get("origin")) ?? validOrigin(url.searchParams.get("origin"));
  if (!origin) return new Response("Origin no permitido", { status: 403, headers: { "Cache-Control": "no-store" } });

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: responseHeaders(origin, "text/plain; charset=utf-8") });
  }
  if (request.method !== "GET") {
    return new Response("Método no permitido", { status: 405, headers: responseHeaders(origin, "text/plain; charset=utf-8") });
  }

  const slug = (url.searchParams.get("slug") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) {
    return new Response("Tienda no válida", { status: 400, headers: responseHeaders(origin, "text/plain; charset=utf-8") });
  }

  try {
    const store = await loadStore(slug);
    if (!store) return new Response("Catálogo no disponible", { status: 404, headers: responseHeaders(origin, "text/plain; charset=utf-8") });

    if (url.searchParams.get("type") === "icon") {
      const svg = await renderStoreIcon(store);
      return new Response(svg, {
        status: 200,
        headers: responseHeaders(origin, "image/svg+xml; charset=utf-8", "public, max-age=300, stale-while-revalidate=600"),
      });
    }

    const appBase = `${origin}/tienda/${encodeURIComponent(slug)}/`;
    const iconUrl = `${FUNCTION_URL}?slug=${encodeURIComponent(slug)}&type=icon&origin=${encodeURIComponent(origin)}`;
    const manifest = {
      id: appBase,
      name: String(store.store_name ?? "Tienda WhatsShop").trim().slice(0, 100),
      short_name: String(store.store_name ?? "WhatsShop").trim().slice(0, 24),
      description: String(store.tagline || `Catálogo digital de ${store.store_name} con pedidos por WhatsApp.`).trim().slice(0, 200),
      lang: "es",
      start_url: appBase,
      scope: appBase,
      display: "standalone",
      display_override: ["standalone"],
      orientation: "portrait-primary",
      background_color: "#FAF9F6",
      theme_color: "#1B5E3A",
      icons: [
        { src: iconUrl, sizes: "192x192", type: "image/svg+xml", purpose: "any" },
        { src: iconUrl, sizes: "512x512", type: "image/svg+xml", purpose: "any" },
        { src: iconUrl, sizes: "512x512", type: "image/svg+xml", purpose: "maskable" },
      ],
      prefer_related_applications: false,
    };
    return new Response(JSON.stringify(manifest), {
      status: 200,
      headers: responseHeaders(origin, "application/manifest+json; charset=utf-8"),
    });
  } catch (error) {
    console.error("store-pwa-manifest failed", error);
    return new Response("No se pudo preparar la aplicación de la tienda", {
      status: 502,
      headers: responseHeaders(origin, "text/plain; charset=utf-8"),
    });
  }
});
