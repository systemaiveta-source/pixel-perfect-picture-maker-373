import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { publicPaths, sitemapXml, type PublicStore } from './sitemap';

config({ path: '.env.local', quiet: true });
config({ quiet: true });

// Use only the public key, never an administrative key, so RLS applies.
const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL ||
  'https://uozukxwezkqpfhjlzwjz.supabase.co').replace(/\/+$/, '');
const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY ||
  'sb_publishable_HMSqQOlYtofYn2LRufUrbw_iYlnrVMO';
const stores: PublicStore[] = [];
const pageSize = 1000;

try {
  for (let offset = 0; ; offset += pageSize) {
    const query = new URLSearchParams({
      select: 'id,slug,parent_store_id,published,status,subscription_expires_at',
      published: 'eq.true',
      status: 'eq.active',
      order: 'id.asc',
      limit: String(pageSize),
      offset: String(offset),
    });
    const response = await fetch(`${url}/rest/v1/stores?${query}`, {
      headers: { apikey: key },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`Public sitemap lookup failed (${response.status}).`);
    }
    const rows = await response.json() as PublicStore[];
    stores.push(...rows);
    if (rows.length < pageSize) break;
  }

  const paths = publicPaths(stores);
  writeFileSync(resolve('public/sitemap.xml'), sitemapXml(paths));
  console.log(`Sitemap generated: ${paths.length} public pages.`);
} catch (error) {
  // Sitemap refresh is auxiliary: a temporary Supabase/network issue must
  // never prevent the application bundle from being built or published.
  console.warn(
    'Sitemap refresh skipped; keeping the committed public/sitemap.xml:',
    error instanceof Error ? error.message : error
  );
}
