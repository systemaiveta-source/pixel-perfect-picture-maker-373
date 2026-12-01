import { STORE_CATEGORIES } from '../src/data/storeCategories';

export const BASE_URL = 'https://whatsshop.app';
export const PUBLIC_STATIC_PATHS = ['/', ...STORE_CATEGORIES.map((category) => `/categoria/${category.id}`)];

export interface PublicStore {
  id: string;
  slug: string;
  parent_store_id: string | null;
  published: boolean;
  status: string;
  subscription_expires_at: string | null;
}

export function publicPaths(stores: PublicStore[], now = Date.now()): string[] {
  const byId = new Map(stores.map((store) => [store.id, store]));
  const active = (store: PublicStore) => store.published && store.status === 'active';
  const unexpired = (store: PublicStore) => !store.subscription_expires_at ||
    new Date(store.subscription_expires_at).getTime() > now;
  return [...PUBLIC_STATIC_PATHS, ...new Set(stores.filter((store) => {
    if (!active(store) || !/^[a-z0-9-]{3,60}$/.test(store.slug)) return false;
    if (!store.parent_store_id) return unexpired(store);
    const parent = byId.get(store.parent_store_id);
    return Boolean(parent && active(parent) && unexpired(parent));
  }).map((store) => `/tienda/${store.slug}`).sort())];
}

export function sitemapXml(paths: string[]): string {
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  // No page-specific significant-change timestamp is available: omit lastmod.
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((path) => `  <url><loc>${escape(BASE_URL + path)}</loc></url>`).join('\n')}\n</urlset>\n`;
}