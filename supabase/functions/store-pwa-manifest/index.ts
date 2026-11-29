import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { Image } from "jsr:@matmen/imagescript@4.0.1";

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

async function renderStorePng(store: Store, size: number, purpose: "any" | "maskable" = "any"): Promise<Uint8Array> {
  let logo: Image | null = null;
  const raw = String(store.logo_url ?? "").trim();

  if (raw) {
    try {
      const logoUrl = new URL(raw);
      const isPublicCatalogLogo =
        logoUrl.origin === SUPABASE_URL &&
        logoUrl.pathname.startsWith("/storage/v1/object/public/catalog-media/");
      if (!isPublicCatalogLogo) throw new Error("Store logo URL is outside the public catalog-media bucket");
      const response = await fetch(logoUrl, {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: "image/png,image/jpeg,image/webp" },
      });
      const mime = (response.headers.get("content-type") ?? "").split(";")[0].toLowerCase();
      if (!response.ok) throw new Error(`Store logo fetch failed: ${response.status}`);
      if (!["image/png", "image/jpeg", "image/webp"].includes(mime)) {
        throw new Error(`Unsupported store logo MIME type: ${mime || "missing"}`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length === 0 || bytes.length > 2 * 1024 * 1024) {
        throw new Error("Store logo is empty or exceeds the 2 MB icon source limit");
      }
      logo = await Image.decode(bytes);
    } catch (error) {
      console.error("Store logo could not be decoded for PWA icon", error);
      throw new Error("The store logo could not be converted into a valid PWA icon");
    }
  }

  const canvas = new Image(size, size).fill(0x1B5E3AFF);
  if (logo) {
    // Keep maskable artwork inside Android's safe zone; regular icons can use more of the canvas.
    const safeArea = purpose === "maskable" ? 0.64 : 0.78;
    const scale = Math.min((size * safeArea) / logo.width, (size * safeArea) / logo.height);
    const width = Math.max(1, Math.round(logo.width * scale));
    const height = Math.max(1, Math.round(logo.height * scale));
    logo.resize({ width, height });
    canvas.composite(logo, {
      x: Math.round((size - width) / 2),
      y: Math.round((size - height) / 2),
    });
  } else {
    const initial = String(store.store_name ?? "T").trim().slice(0, 1).replace(/[<>&"']/g, "") || "T";
    const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><text x="50%" y="62%" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(size * 0.48)}" font-weight="700" fill="#ffffff">${initial}</text></svg>`;
    const fallback = await Image.renderSVG(fallbackSvg);
    canvas.composite(fallback);
  }
  return await canvas.encodePNG();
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
      const requestedSize = Number(url.searchParams.get("size") ?? "512");
      const size = requestedSize === 192 ? 192 : requestedSize === 512 ? 512 : 0;
      const purpose = url.searchParams.get("purpose") === "maskable" ? "maskable" : "any";
      if (!size) return new Response("Tamaño de icono no válido", { status: 400, headers: responseHeaders(origin, "text/plain; charset=utf-8") });
      const png = await renderStorePng(store, size, purpose);
      return new Response(png, {
        status: 200,
        headers: {
          ...responseHeaders(origin, "image/png", "no-store"),
          "Content-Disposition": "inline",
          "Cross-Origin-Resource-Policy": "cross-origin",
          "Content-Length": String(png.byteLength),
        },
      });
    }

    const appBase = `${origin}/tienda/${encodeURIComponent(slug)}/`;
    // Versioned URLs force Android/Chrome to fetch the corrected icon instead of a stale cached image.
    const iconBase = `${FUNCTION_URL}?slug=${encodeURIComponent(slug)}&type=icon&origin=${encodeURIComponent(origin)}&v=5`;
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
        { src: `${iconBase}&size=192&purpose=any`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `${iconBase}&size=512&purpose=any`, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: `${iconBase}&size=512&purpose=maskable`, sizes: "512x512", type: "image/png", purpose: "maskable" },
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
