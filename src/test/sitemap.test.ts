import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicPaths, sitemapXml, PUBLIC_STATIC_PATHS, type PublicStore } from '../../scripts/sitemap';

const store = (patch: Partial<PublicStore> = {}): PublicStore => ({
  id: 'shop', slug: 'shop', parent_store_id: null, published: true,
  status: 'active', subscription_expires_at: null, ...patch,
});
const now = Date.parse('2026-11-28T00:00:00Z');

test('sitemap contains the home page and published, active, unexpired storefronts only', () => {
  assert.deepEqual(publicPaths([
    store(), store({ id: 'draft', slug: 'draft', published: false }),
    store({ id: 'paused', slug: 'paused', status: 'suspended' }),
    store({ id: 'expired', slug: 'expired', subscription_expires_at: '2026-11-27T00:00:00Z' }),
    store({ id: 'future', slug: 'future', subscription_expires_at: '2026-11-29T00:00:00Z' }),
  ], now), [...PUBLIC_STATIC_PATHS, '/tienda/future', '/tienda/shop']);
});

test('agent storefronts follow the parent subscription and cannot expose missing parents', () => {
  assert.deepEqual(publicPaths([
    store(), store({ id: 'agent', slug: 'agent', parent_store_id: 'shop', subscription_expires_at: '2026-11-01T00:00:00Z' }),
    store({ id: 'orphan', slug: 'orphan', parent_store_id: 'missing' }),
  ], now), [...PUBLIC_STATIC_PATHS, '/tienda/agent', '/tienda/shop']);
  assert.deepEqual(publicPaths([
    store({ subscription_expires_at: '2026-11-27T00:00:00Z' }),
    store({ id: 'agent', slug: 'agent', parent_store_id: 'shop' }),
  ], now), PUBLIC_STATIC_PATHS);
});

test('sitemap uses the primary domain without fabricated modification dates', () => {
  const xml = sitemapXml(publicPaths([], now));
  assert.ok(xml.includes('<loc>https://whatsshop.app/</loc>'));
  assert.ok(!xml.includes('<lastmod>'));
});

test('public category directories are discoverable but private account and order routes are not', () => {
  const paths = publicPaths([], now);
  assert.ok(paths.includes('/categoria/restaurante'));
  assert.ok(paths.includes('/categoria/ropa'));
  for (const path of ['/login', '/panel', '/admin', '/crear', '/comprobante/ord-private']) {
    assert.equal(paths.includes(path), false);
  }
});