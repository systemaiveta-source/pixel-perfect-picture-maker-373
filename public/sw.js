const CACHE_NAME = 'whatsshop-shell-v2';
const APP_SHELL = ['/manifest.webmanifest', '/whatsapp-icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// Never cache authenticated pages, API responses, or private store data.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      return response;
    }).catch(() => caches.match(request)));
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() || '' }; }
  const title = payload.title || 'WhatsShop';
  const options = {
    body: payload.body || 'Tienes una nueva actualización.',
    icon: payload.icon || 'https://uozukxwezkqpfhjlzwjz.supabase.co/storage/v1/object/public/catalog-media/277e9c26-b33f-4344-a6ac-a28b56f6cc5f/image-1795628910524-qkh8gz.jpg',
    badge: payload.badge || 'https://uozukxwezkqpfhjlzwjz.supabase.co/storage/v1/object/public/catalog-media/277e9c26-b33f-4344-a6ac-a28b56f6cc5f/image-1795628910524-qkh8gz.jpg',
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
