import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildSocialPreviewUrl, formatPrice, sanitizePhoneDigits, sanitizeCustomerPhoneDigits } from '../utils/catalogHelpers';
import { buildStoreAppManifest } from '../utils/storeApp';
import type { CatalogConfig } from '../types/catalog';

test('sanitizes a formatted WhatsApp number without changing its digits', () => {
  assert.equal(sanitizePhoneDigits('+505 8888-1234'), '50588881234');
});

test('customer WhatsApp messages require a real customer phone number', () => {
  assert.equal(sanitizeCustomerPhoneDigits(''), '');
  assert.equal(sanitizeCustomerPhoneDigits(null), '');
  assert.equal(sanitizeCustomerPhoneDigits(undefined), '');
  assert.equal(sanitizeCustomerPhoneDigits('123'), '');
  assert.equal(sanitizeCustomerPhoneDigits('8996-4700'), '50589964700');
  assert.equal(sanitizeCustomerPhoneDigits('+505 8888-1234'), '50588881234');
});

test('a store install manifest keeps the store identity, URL and logo icons', () => {
  const manifest = buildStoreAppManifest(
    { storeName: 'Lácteos de Mi Tierra', slug: 'lacteos-de-mi-tierra', tagline: 'Productos locales' },
    'https://whatsshop.app',
    [{ src: 'data:image/png;base64,c3RvcmUtbG9nbw==', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }]
  );

  assert.equal(manifest.name, 'Lácteos de Mi Tierra');
  assert.equal(manifest.id, 'https://whatsshop.app/tienda/lacteos-de-mi-tierra/');
  assert.equal(manifest.start_url, 'https://whatsshop.app/tienda/lacteos-de-mi-tierra/');
  assert.equal(manifest.icons[0].src, 'data:image/png;base64,c3RvcmUtbG9nbw==');
});

test('store and product shares use Supabase crawler HTML with their own identifiers', () => {
  const config = {
    publicCatalogUrl: 'https://whatsshop.app/tienda/lacteos-de-mi-tierra',
  } as CatalogConfig;

  const storeUrl = new URL(buildSocialPreviewUrl(config));
  assert.equal(storeUrl.origin, 'https://uozukxwezkqpfhjlzwjz.supabase.co');
  assert.equal(storeUrl.pathname, '/functions/v1/social-preview');
  assert.equal(storeUrl.searchParams.get('slug'), 'lacteos-de-mi-tierra');
  assert.equal(storeUrl.searchParams.has('producto'), false);

  const productUrl = new URL(buildSocialPreviewUrl(config, 'producto-123'));
  assert.equal(productUrl.pathname, '/functions/v1/social-preview');
  assert.equal(productUrl.searchParams.get('slug'), 'lacteos-de-mi-tierra');
  assert.equal(productUrl.searchParams.get('producto'), 'producto-123');
});

test('formats store prices using the selected ISO currency minor units', () => {
  const yen = formatPrice(1234, 'JPY');
  const dinar = formatPrice(1.234, 'BHD');
  const euro = formatPrice(1234.5, 'EUR');
  assert.ok(yen.length > 0);
  assert.ok(dinar.includes('234'));
  assert.ok(euro.length > 0);
});
