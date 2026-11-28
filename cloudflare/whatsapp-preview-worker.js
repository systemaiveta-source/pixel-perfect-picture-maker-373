export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!/^\/tienda\/[a-z0-9-]{3,60}\/?$/i.test(url.pathname)) {
      return fetch(request);
    }

    const userAgent = request.headers.get("user-agent") || "";
    const isCrawler = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|TelegramBot|Slackbot|Discordbot|Pinterest|Googlebot|bingbot/i.test(userAgent);

    // Real visitors must reach the WhatsShop application unchanged.
    if (!isCrawler) return fetch(request);

    const slug = url.pathname.split("/").filter(Boolean)[1].toLowerCase();
    const previewUrl = new URL("https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/social-preview");
    previewUrl.searchParams.set("slug", slug);

    // Preserve the exact product identifier and any supported share parameters.
    for (const key of ["producto", "product"]) {
      const value = url.searchParams.get(key);
      if (value) previewUrl.searchParams.set(key, value);
    }

    const previewRequest = new Request(previewUrl, {
      method: "GET",
      headers: {
        "user-agent": userAgent,
        "accept": request.headers.get("accept") || "text/html",
      },
      redirect: "manual",
    });

    const response = await fetch(previewRequest);
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "public, max-age=300, s-maxage=300");
    headers.set("X-WhatsShop-Preview", "social-preview");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  },
};
