import assert from 'node:assert/strict';

const SUPABASE_URL = 'https://uozukxwezkqpfhjlzwjz.supabase.co';
const PUBLIC_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';
const APP_ORIGIN = 'https://whatsshop.app';
const MANIFEST_URL = `${SUPABASE_URL}/functions/v1/store-pwa-manifest`;
const CRAWLER_UA = 'WhatsApp/2.26.0';

type Store = {
  id: string;
  parent_store_id: string | null;
  store_name: string;
  slug: string;
  tagline: string | null;
  logo_url: string | null;
};

type Product = {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  price: number | null;
  image_url: string | null;
  gallery_urls: string[] | null;
};

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function fetchRows<T>(table: string, params: URLSearchParams): Promise<T[]> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${PUBLIC_KEY}` },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, `${table} must be publicly readable through RLS`);
  return await response.json() as T[];
}

function meta(html: string, attribute: 'property' | 'name', key: string): string {
  const expression = new RegExp(`<meta ${attribute}="${key}" content="([^"]*)"[^>]*>`, 'i');
  return html.match(expression)?.[1] || '';
}

async function crawlerHtml(url: URL): Promise<string> {
  const response = await fetch(url, {
    headers: { 'user-agent': CRAWLER_UA, accept: 'text/html' },
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(response.status, 200, `${url} must return crawler HTML`);
  // Supabase's gateway can label an HTML document as text/plain. Validate the
  // actual crawler payload instead of hiding a working preview behind that label.
  assert.match(response.headers.get('content-type') || '', /^text\/(html|plain)/);
  const html = await response.text();
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta property="og:title"/i);
  return html;
}

async function validatePublicImage(rawUrl: string, label: string): Promise<void> {
  assert.ok(rawUrl.startsWith('https://'), `${label} must use an absolute HTTPS image`);
  const response = await fetch(rawUrl, { signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200, `${label} must be publicly accessible`);
  assert.match(response.headers.get('content-type') || '', /^image\//);
  await response.arrayBuffer();
}

function pngDimensions(bytes: Uint8Array): { width: number; height: number } {
  assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'icon must be a real PNG');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const stores = await fetchRows<Store>('stores', new URLSearchParams({
  select: 'id,parent_store_id,store_name,slug,tagline,logo_url',
  published: 'eq.true', status: 'eq.active', limit: '2',
}));
assert.ok(stores.length >= 2, 'two public stores are required for this regression test');
assert.notEqual(stores[0].slug, stores[1].slug);

const iconFingerprints: string[] = [];
for (const store of stores) {
  const canonicalStoreUrl = `${APP_ORIGIN}/tienda/${encodeURIComponent(store.slug)}`;
  const storeShareUrl = new URL(`${APP_ORIGIN}/tienda/${encodeURIComponent(store.slug)}`);
  storeShareUrl.searchParams.set('slug', store.slug);
  const storeHtml = await crawlerHtml(storeShareUrl);
  assert.equal(meta(storeHtml, 'property', 'og:title'), escapeHtml(`${store.store_name} | WhatsShop`));
  assert.equal(meta(storeHtml, 'property', 'og:image'), escapeHtml(store.logo_url));
  assert.equal(meta(storeHtml, 'name', 'twitter:image'), escapeHtml(store.logo_url));
  assert.equal(meta(storeHtml, 'property', 'og:url'), canonicalStoreUrl);
  assert.ok(meta(storeHtml, 'name', 'description').length > 0);
  await validatePublicImage(String(store.logo_url || ''), `${store.slug} logo`);

  const humanResponse = await fetch(storeShareUrl, {
    headers: { 'user-agent': 'Mozilla/5.0 Chrome/140.0.0.0' }, redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  assert.equal(humanResponse.status, 200, 'human visitors must receive the storefront HTML directly');
  assert.match(await humanResponse.text(), /<div id=\"root\"|<div id='root'/i);

  const manifestUrl = new URL(MANIFEST_URL);
  manifestUrl.searchParams.set('slug', store.slug);
  manifestUrl.searchParams.set('origin', APP_ORIGIN);
  const manifestResponse = await fetch(manifestUrl, { signal: AbortSignal.timeout(15_000) });
  assert.equal(manifestResponse.status, 200);
  const manifest = await manifestResponse.json() as {
    id: string; name: string; start_url: string; scope: string;
    icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
  };
  const appUrl = `${canonicalStoreUrl}/`;
  assert.equal(manifest.name, store.store_name);
  assert.equal(manifest.id, appUrl);
  assert.equal(manifest.start_url, appUrl);
  assert.equal(manifest.scope, appUrl);
  assert.deepEqual(manifest.icons.map(icon => [icon.sizes, icon.type, icon.purpose]), [
    ['192x192', 'image/png', 'any'],
    ['512x512', 'image/png', 'any'],
    ['512x512', 'image/png', 'maskable'],
  ]);

  for (const icon of manifest.icons) {
    const response = await fetch(icon.src, { signal: AbortSignal.timeout(20_000) });
    assert.equal(response.status, 200, `${store.slug} ${icon.sizes} icon must be public`);
    assert.match(response.headers.get('content-type') || '', /^image\/png/);
    const iconBytes = new Uint8Array(await response.arrayBuffer());
    const dimensions = pngDimensions(iconBytes);
    const expected = Number.parseInt(icon.sizes, 10);
    assert.deepEqual(dimensions, { width: expected, height: expected });
    if (icon.sizes === '192x192') iconFingerprints.push(Buffer.from(iconBytes).toString('base64'));
  }

  const catalogStoreId = store.parent_store_id || store.id;
  let products = await fetchRows<Product>('products', new URLSearchParams({
    select: 'id,store_id,name,description,price,image_url,gallery_urls',
    store_id: `eq.${catalogStoreId}`, is_public: 'eq.true', limit: '1',
  }));
  if (!products[0] && catalogStoreId !== store.id) {
    products = await fetchRows<Product>('products', new URLSearchParams({
      select: 'id,store_id,name,description,price,image_url,gallery_urls',
      store_id: `eq.${store.id}`, is_public: 'eq.true', limit: '1',
    }));
  }
  const product = products[0];
  assert.ok(product, `${store.slug} needs a public product for its share test`);
  const productImage = product.image_url || product.gallery_urls?.find(Boolean) || '';
  const productShareUrl = new URL(`${APP_ORIGIN}/tienda/${encodeURIComponent(store.slug)}`);
  productShareUrl.searchParams.set('slug', store.slug);
  productShareUrl.searchParams.set('producto', product.id);
  const productHtml = await crawlerHtml(productShareUrl);
  assert.equal(meta(productHtml, 'property', 'og:title'), escapeHtml(`${product.name} | ${store.store_name}`));
  assert.equal(meta(productHtml, 'property', 'og:type'), 'product');
  assert.equal(meta(productHtml, 'property', 'og:image'), escapeHtml(productImage));
  assert.equal(meta(productHtml, 'name', 'twitter:image'), escapeHtml(productImage));
  assert.equal(meta(productHtml, 'property', 'og:url'), `${canonicalStoreUrl}?producto=${encodeURIComponent(product.id)}`);
  if (product.price != null) assert.match(meta(productHtml, 'name', 'description'), /Precio:/);
  await validatePublicImage(productImage, `${store.slug} product image`);
  console.log(`OK tienda y producto: ${store.slug} / ${product.id}`);
}

assert.notEqual(iconFingerprints[0], iconFingerprints[1], 'two stores must not share a generic icon');
console.log('OK: dos manifiestos independientes, seis iconos PNG y cuatro miniaturas sociales verificadas.');
