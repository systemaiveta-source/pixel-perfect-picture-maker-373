import { describe, expect, test } from 'bun:test';
import {
  ALL_COMPLEMENT_CATEGORIES, filterComplementsByCategory, getComplementCandidates, getComplementCategoryOptions,
  getMissingComplementIds, isComplementAvailable, mergeCatalogCategoryData, parseLinkedComplementIds, setComplementLinked,
} from '../utils/linkedComplements';
import { buildStarterCatalog } from '../data/starterCatalog';

const product = (id: string, name: string, category: string, extra: Record<string, unknown> = {}) => ({
  id, name, category, price: 50, description: 'Real', stockStatus: 'available' as const, stockQuantity: null, ...extra,
});
const catalog = [
  product('dish', 'Pollo asado', 'Platos principales'),
  product('cola', 'Coca-Cola 500 ml', 'Bebidas', { price: 35 }),
  product('jugo', 'Jugo natural', 'bebidas ', { stockStatus: 'out_of_stock' }),
  product('flan', 'Flan', 'Postres', { stockQuantity: 0 }),
  ...buildStarterCatalog('restaurante', 'NIO'),
];

describe('dish complements linked from the catalog', () => {
  test('lists every real product of the chosen category, never the dish itself or demo examples', () => {
    const candidates = getComplementCandidates(catalog, 'dish');
    expect(candidates.map((p) => p.id)).toEqual(['cola', 'jugo', 'flan']);
    expect(filterComplementsByCategory(candidates, 'Bebidas').map((p) => p.id)).toEqual(['cola', 'jugo']);
    expect(filterComplementsByCategory(candidates, ALL_COMPLEMENT_CATEGORIES)).toHaveLength(3);
  });

  test('a renamed starter product counts as a real product', () => {
    const renamed = { ...buildStarterCatalog('restaurante', 'NIO')[3], name: 'Limonada' };
    expect(getComplementCandidates([renamed], 'dish')).toHaveLength(1);
  });

  test('category filter uses the store categories, including empty ones', () => {
    const options = getComplementCategoryOptions(['Bebidas', 'Postres', 'Combos'], getComplementCandidates(catalog, 'dish'));
    expect(options).toEqual([{ name: 'Bebidas', count: 2 }, { name: 'Postres', count: 1 }, { name: 'Combos', count: 0 }]);
  });

  test('selections survive category changes without duplicates and can be removed', () => {
    let raw = setComplementLinked(undefined, 'cola', true);
    raw = setComplementLinked(raw, 'flan', true);
    raw = setComplementLinked(raw, 'cola', true);
    expect(parseLinkedComplementIds(raw)).toEqual(['flan', 'cola']);
    expect(parseLinkedComplementIds(setComplementLinked(raw, 'flan', false))).toEqual(['cola']);
    expect(parseLinkedComplementIds('["a","a",3,""]')).toEqual(['a']);
    expect(parseLinkedComplementIds('not json')).toEqual([]);
  });

  test('price and availability are read from the original product, not stored in the link', () => {
    const raw = setComplementLinked(undefined, 'cola', true);
    expect(raw).toBe('["cola"]');
    const updated = catalog.map((p) => (p.id === 'cola' ? { ...p, price: 42 } : p));
    const linked = parseLinkedComplementIds(raw).map((id) => updated.find((p) => p.id === id));
    expect(linked[0]?.price).toBe(42);
    expect(isComplementAvailable(catalog[1])).toBe(true);
    expect(isComplementAvailable(catalog[2])).toBe(false);
    expect(isComplementAvailable(catalog[3])).toBe(false);
  });

  test('links to products that are not in this store are reported as missing', () => {
    expect(getMissingComplementIds(['cola', 'other-store-product'], catalog)).toEqual(['other-store-product']);
  });

  test('saving an existing dish keeps its complements and never overwrites the inventory brand', () => {
    const merged = mergeCatalogCategoryData({ brand: 'Marca real', menuNote: 'vieja' }, { brand: 'obsoleta', menuNote: 'nueva', linkedExtraProductIds: '["cola","cola"]' });
    expect(merged).toEqual({ brand: 'Marca real', menuNote: 'nueva', linkedExtraProductIds: '["cola"]' });
    expect(mergeCatalogCategoryData(null, { brand: 'x', linkedExtraProductIds: '[]' })).toEqual({ linkedExtraProductIds: '[]' });
  });

  test('normalizes JSONB array values and preserves all supplied product IDs when saving menu extras', () => {
    const ids = [
      'prod-f7ff586c-45fd-4bf9-80b8-f2754a8709e7',
      'prod-0ed0a664-2d8b-4110-b25b-55910a1f3d5b',
      'prod-9f61aa6a-61f8-45c4-b40b-cb2652dd8703',
      'prod-18ec6566-3850-4403-9c6e-1568f87f8aad',
    ];
    const merged = mergeCatalogCategoryData({ menuNote: 'nota anterior' }, { linkedExtraProductIds: ids });
    expect(merged.linkedExtraProductIds).toBe(JSON.stringify(ids));
    expect(parseLinkedComplementIds(merged.linkedExtraProductIds)).toEqual(ids);
  });
  });
});
