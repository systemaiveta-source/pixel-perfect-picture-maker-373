import { test, expect } from 'bun:test';
import { productDraftKey } from '../utils/productDraft';

test('product drafts do not share keys across stores', () => {
  expect(productDraftKey('owner', 'store-a')).not.toBe(productDraftKey('owner', 'store-b'));
});

test('product drafts do not share keys across accounts', () => {
  expect(productDraftKey('owner-a', 'store')).not.toBe(productDraftKey('owner-b', 'store'));
});