import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchMetadata } from '../utils/searchMetadata';

test('homepage resolves to the published primary domain', () => {
  assert.equal(searchMetadata('/').canonical, 'https://whatsshop.app/');
  assert.equal(searchMetadata('/').indexable, true);
});

test('categories and store pages keep their own canonical identities', () => {
  assert.equal(searchMetadata('/categoria/ropa').canonical, 'https://whatsshop.app/categoria/ropa');
  assert.equal(searchMetadata('/categoria/ropa').indexable, true);
  assert.equal(searchMetadata('/tienda/whatshop/').canonical, 'https://whatsshop.app/tienda/whatshop/');
  assert.equal(searchMetadata('/tienda/whatshop/').isStore, true);
});

test('private and unknown routes do not enter search results', () => {
  for (const path of ['/panel', '/panel/whatshop', '/admin', '/agente', '/login', '/restablecer', '/comprobante/ord-private', '/categoria/nonexistent']) {
    assert.equal(searchMetadata(path).indexable, false, path);
  }
});