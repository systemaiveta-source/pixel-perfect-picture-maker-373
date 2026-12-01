const CACHE_NAME = 'whatsshop-shell-v9';
const CACHE_PREFIX = 'whatsshop-shell-';
const APP_SHELL = ['/manifest.webmanifest', '/whatsapp-icon.svg', '/favicon.svg', '/whatsapp-icon-512.png', '/whatsshop-app-icon.svg', '/whatsshop-logo.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // Do not let one missing optional icon block a complete application update.
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async (path) => {
      try {
        const response = await fetch(path, { cache: 'no-store' });
        if (response.ok) await cache.put(path, response);
      } catch {
        // The app shell remains network-first; a failed optional cache fill
        // must never prevent the new worker from activating.
      }
    }));
    // Existing users choose when to activate the downloaded version from the in-app update prompt.
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

// Never cache HTML, navigation responses, API responses or private store data.
// Fingerprinted Vite assets are immutable; other public files are revalidated by
// the server. This worker intentionally does not serve old application bundles.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(() =>
        new Response('Sin conexión. Comprueba tu conexión e inténtalo de nuevo.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        })
      )
    );
    return;
  }

  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
        }
        return response;
      }).catch(() => caches.match(request))
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  const title = payload.title || 'WhatsShop';
  const options = {
    body: payload.body || 'Tienes una nueva actualización.',
    icon: payload.icon || '/whatsapp-icon.svg',
    badge: payload.badge || '/whatsapp-icon.svg',
    image: payload.image,
    tag: payload.tag || 'whatsshop-update',
    data: { url: payload.url || '/' },
    renotify: Boolean(payload.renotify),
  };
  event.waitUntil(self.registration.showNotification(title, options));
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

// Activate only after the user taps “Actualizar aplicación”.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'WHATSSHOP_SKIP_WAITING') self.skipWaiting();
});
