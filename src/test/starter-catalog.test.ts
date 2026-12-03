import { test, expect } from 'bun:test';
import { buildStarterCatalog } from '../data/starterCatalog';
import { STORE_CATEGORIES } from '../data/storeCategories';

test('each store type starts with five categories and an editable product per category', () => {
  for (const category of STORE_CATEGORIES) {
    const products = buildStarterCatalog(category.id, 'NIO');
    expect(products).toHaveLength(5);
    expect(new Set(products.map(product => product.category)).size).toBe(5);
    expect(products.every(product => product.id && product.name && product.description)).toBe(true);
  }
});

test('unknown store types receive five useful generic categories', () => {
  expect(buildStarterCatalog('unknown', 'USD').map(product => product.category)).toEqual([
    'Destacados', 'Novedades', 'Más vendidos', 'Ofertas', 'General',
  ]);
});

test('templates are independent and never mutate another store', () => {
  const first = buildStarterCatalog('restaurante', 'NIO');
  first[0].name = 'Mi plato';
  first[0].category = 'Mi categoría';
  expect(buildStarterCatalog('restaurante', 'NIO')[0].category).toBe('Entradas');
  expect(buildStarterCatalog('restaurante', 'NIO')[0].name).not.toBe('Mi plato');
});