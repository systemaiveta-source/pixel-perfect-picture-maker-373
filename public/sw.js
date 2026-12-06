const CACHE_NAME = 'whatsshop-shell-v14';
const CACHE_PREFIX = 'whatsshop-shell-';
const APP_SHELL = ['/manifest.webmanifest', '/whatsapp-icon.svg', '/favicon.svg', '/whatsshop-app-icon.svg', '/whatsshop-logo.svg', '/whatsshop-logo-light.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async (path) => {
      try {
        const response = await fetch(path, { cache: 'no-store' });
        if (response.ok) await cache.put(path, response);
      } catch {
        // Optional assets must never block the new worker from installing.
      }
    }));
    // Activate the new worker immediately instead of leaving it in "waiting"
    // until users close every WhatsShop tab or manually clear browser storage.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

const BACKEND_ORIGIN = 'https://whatsshop-social-server.onrender.com';
const BACKEND_PATHS = ['/api/', '/storage/v1/object/public/', '/uploads/'];

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Keep the app shell on the always-on static CDN while backend calls wake
  // the free Render service independently.
  if (BACKEND_PATHS.some((prefix) => url.pathname.startsWith(prefix))) {
    event.respondWith((async () => {
      const target = new URL(url.pathname + url.search, BACKEND_ORIGIN);
      const headers = new Headers(request.headers);
      headers.delete('host');
      const init = {
        method: request.method,
        headers,
        mode: 'cors',
        credentials: 'omit',
        redirect: 'follow',
        cache: 'no-store',
      };
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        init.body = await request.clone().arrayBuffer();
      }
      return fetch(new Request(target.toString(), init));
    })().catch(() => new Response(JSON.stringify({
      error: 'WhatsShop está conectando con sus servicios. Intenta nuevamente en unos segundos.',
      code: 'BACKEND_WAKING',
    }), {
      status: 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    })));
    return;
  }

  if (request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() =>
      new Response('No hay conexión. Comprueba tu conexión e inténtalo de nuevo.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    ));
    return;
  }

  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(fetch(request, { cache: 'no-store' }).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
      }
      return response;
    }).catch(() => caches.match(request)));
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  event.waitUntil(self.registration.showNotification(payload.title || 'WhatsShop', {
    body: payload.body || 'Tienes una nueva actualización.',
    icon: payload.icon || '/whatsshop-app-icon.svg',
    badge: payload.badge || '/favicon.svg',
    image: payload.image,
    tag: payload.tag || 'whatsshop-update',
    data: { url: payload.url || '/' },
    renotify: Boolean(payload.renotify),
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const existing = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) return existing.navigate(target.href).then(() => existing.focus());
    return self.clients.openWindow(target.href);
  }));
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'WHATSSHOP_SKIP_WAITING') self.skipWaiting();
});
