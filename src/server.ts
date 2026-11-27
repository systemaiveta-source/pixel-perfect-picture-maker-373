import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}


const SOCIAL_SUPABASE_URL = "https://uozukxwezkqpfhjlzwjz.supabase.co";
const SOCIAL_SUPABASE_KEY = "sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO";

function escapeMeta(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function setHtmlMeta(html: string, attribute: "name" | "property", key: string, value: string): string {
  const escapedKey = key.replaceAll(".", "\\.");
  const matcher = new RegExp("\\b" + attribute + "=[\\"']" + escapedKey + "[\\"']", "i");
  const tag = '<meta ' + attribute + '="' + key + '" content="' + escapeMeta(value) + '" />';
  let found = false;
  const updated = html.replace(/<meta\\b[^>]*>/gi, (existing) => {
    if (matcher.test(existing)) {
      found = true;
      return tag;
    }
    return existing;
  });
  return found ? updated : updated.replace("</head>", "  " + tag + "\\n</head>");
}

async function renderProductSocialMetadata(request: Request, response: Response): Promise<Response> {
  const requestUrl = new URL(request.url);
  const match = requestUrl.pathname.match(/^\\/tienda\\/([a-z0-9-]{3,60})\\/?$/i);
  if (request.method !== "GET" || !match) return response;
  if (!(response.headers.get("content-type") || "").includes("text/html")) return response;

  try {
    const slug = match[1].toLowerCase();
    const headers = { apikey: SOCIAL_SUPABASE_KEY, Authorization: "Bearer " + SOCIAL_SUPABASE_KEY };
    const storeParams = new URLSearchParams({
      select: "id,store_name,slug,tagline,logo_url,published,status,subscription_expires_at",
      slug: "eq." + slug,
      published: "eq.true",
      status: "eq.active",
      limit: "1",
    });
    const storeResponse = await fetch(SOCIAL_SUPABASE_URL + "/rest/v1/stores?" + storeParams.toString(), {
      headers,
      signal: AbortSignal.timeout(2500),
    });
    if (!storeResponse.ok) return response;
    const stores = await storeResponse.json() as Array<{
      id: string;
      store_name?: string;
      tagline?: string;
      logo_url?: string;
      published?: boolean;
      status?: string;
      subscription_expires_at?: string | null;
    }>;
    const store = stores[0];
    if (!store || !store.published || store.status !== "active") return response;
    if (store.subscription_expires_at && Date.parse(store.subscription_expires_at) <= Date.now()) return response;

    const productId = requestUrl.searchParams.get("producto")?.trim() || "";
    let product: { id: string; name?: string; description?: string; image_url?: string } | null = null;
    if (productId && productId.length <= 128) {
      const productParams = new URLSearchParams({
        select: "id,store_id,is_public,name,description,image_url",
        id: "eq." + productId,
        store_id: "eq." + store.id,
        is_public: "eq.true",
        limit: "1",
      });
      const productResponse = await fetch(SOCIAL_SUPABASE_URL + "/rest/v1/products?" + productParams.toString(), {
        headers,
        signal: AbortSignal.timeout(2500),
      });
      if (productResponse.ok) {
        const products = await productResponse.json() as Array<typeof product>;
        product = products[0] || null;
      }
    }

    const storeName = String(store.store_name || "Tienda WhatsShop").trim().slice(0, 80);
    const title = product?.name
      ? String(product.name).trim().slice(0, 100) + " | " + storeName
      : storeName + " | WhatsShop";
    const description = (product?.description
      ? "¡Mira " + String(product.name || "este artículo") + " en la tienda de " + storeName + "! " + product.description
      : store.tagline || "Descubre el catálogo de " + storeName + " y realiza tus pedidos directamente por WhatsApp.").trim().slice(0, 240);

    const normalizeImageUrl = (raw: string | undefined): string => {
      const value = (raw || "").trim();
      if (!value || value.startsWith("data:") || value.startsWith("blob:")) return "";
      if (value.startsWith("/src/assets/")) {
        return "https://raw.githubusercontent.com/systemaiveta-source/pixel-perfect-picture-maker-373/main" + value;
      }
      try {
        const absolute = new URL(value, requestUrl.origin);
        if (absolute.protocol !== "https:") return "";
        if (absolute.hostname === "whatsshop.lovable.app" && absolute.pathname.startsWith("/product-images/")) {
          return new URL(absolute.pathname, requestUrl.origin).toString();
        }
        return absolute.toString();
      } catch {
        return "";
      }
    };
    const imageUrl = normalizeImageUrl(product ? product.image_url : store.logo_url);
    const canonicalUrl = requestUrl.toString();
    const html = await response.text();
    const titleTag = "<title>" + escapeMeta(title) + "</title>";
    const titlePattern = /<title[^>]*>[\\s\\S]*?<\\/title>/i;
    let updated = titlePattern.test(html) ? html.replace(titlePattern, titleTag) : html.replace("</head>", "  " + titleTag + "\\n</head>");
    updated = setHtmlMeta(updated, "name", "description", description);
    updated = setHtmlMeta(updated, "property", "og:type", product ? "product" : "website");
    updated = setHtmlMeta(updated, "property", "og:site_name", "WhatsShop");
    updated = setHtmlMeta(updated, "property", "og:title", title);
    updated = setHtmlMeta(updated, "property", "og:description", description);
    updated = setHtmlMeta(updated, "property", "og:url", canonicalUrl);
    updated = setHtmlMeta(updated, "property", "og:image:alt", product?.name || "Logotipo de " + storeName);
    updated = setHtmlMeta(updated, "name", "twitter:card", "summary_large_image");
    updated = setHtmlMeta(updated, "name", "twitter:title", title);
    updated = setHtmlMeta(updated, "name", "twitter:description", description);
    if (imageUrl) {
      updated = setHtmlMeta(updated, "property", "og:image", imageUrl);
      updated = setHtmlMeta(updated, "property", "og:image:secure_url", imageUrl);
      updated = setHtmlMeta(updated, "name", "twitter:image", imageUrl);
    }

    const headersOut = new Headers(response.headers);
    headersOut.delete("content-length");
    headersOut.set("content-type", "text/html; charset=utf-8");
    headersOut.set("cache-control", "public, max-age=60, s-maxage=60");
    return new Response(updated, { status: response.status, statusText: response.statusText, headers: headersOut });
  } catch (error) {
    console.warn("WhatsShop social metadata rendering skipped:", error);
    return response;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const normalized = await normalizeCatastrophicSsrResponse(response);
      return await renderProductSocialMetadata(request, normalized);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
