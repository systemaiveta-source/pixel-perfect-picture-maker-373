export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!/^\/tienda\/[a-z0-9-]{3,60}\/?$/i.test(url.pathname)) {
      return fetch(request);
    }

    const userAgent = request.headers.get("user-agent") || "";
    const isCrawler = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot|Pinterest|Googlebot|bingbot/i.test(userAgent);

    // Keep the live app untouched for people. Only social crawlers receive metadata HTML.
    if (!isCrawler) return fetch(request);

    const slug = url.pathname.split("/").filter(Boolean)[1].toLowerCase();
    const previewUrl = new URL("https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/social-preview");
    previewUrl.searchParams.set("slug", slug);

    // Preserve both supported product URL formats without changing the product identifier.
    for (const key of ["producto", "product"]) {
      const value = url.searchParams.get(key);
      if (value) previewUrl.searchParams.set(key, value);
    }

    const response = await fetch(new Request(previewUrl, {
      method: "GET",
      headers: {
        "user-agent": userAgent,
        "accept": "text/html",
      },
      redirect: "manual",
    }));

    const headers = new Headers(response.headers);
    // Some function gateways return a text/plain default even when the body is
    // HTML. Social crawlers must receive the preview explicitly as UTF-8 HTML.
    if (response.ok) headers.set("Content-Type", "text/html; charset=utf-8");
    headers.set("Cache-Control", "public, max-age=60, s-maxage=60, stale-while-revalidate=300");
    headers.set("Vary", "User-Agent");
    headers.set("X-WhatsShop-Preview", "social-preview-v7");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
