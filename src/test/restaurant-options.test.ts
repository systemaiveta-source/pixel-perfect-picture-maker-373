import { describe, expect, test } from 'bun:test';
import {
  getRestaurantSelectionPrice,
  getRestaurantSelectedOptions,
  getRestaurantSelectedBasePrice,
  parseRestaurantOptionGroups,
  restaurantSelectionKey,
  validateRestaurantSelections,
} from '../utils/restaurantOptions';

const config = JSON.stringify([
  {
    id: 'size',
    title: 'Tamaño',
    priceMode: 'replace',
    mode: 'single',
    required: true,
    minSelections: 1,
    maxSelections: 1,
    options: [
      { id: 'small', name: 'Personal', price: 0, included: true },
      { id: 'large', name: 'Familiar', price: 75 },
    ],
  },
  {
    id: 'extras',
    title: 'Extras',
    mode: 'multiple',
    required: false,
    minSelections: 0,
    maxSelections: 2,
    options: [
      { id: 'cheese', name: 'Queso extra', price: 20 },
      { id: 'bacon', name: 'Tocineta', price: 30 },
      { id: 'onion', name: 'Cebolla caramelizada', price: 15 },
    ],
  },
]);

describe('restaurant option groups', () => {
  test('parses groups and ignores invalid JSON safely', () => {
    expect(parseRestaurantOptionGroups(config)).toHaveLength(2);
    expect(parseRestaurantOptionGroups('{invalid')).toEqual([]);
  });

  test('calculates only paid selections', () => {
    const groups = parseRestaurantOptionGroups(config);
    const selected = [
      restaurantSelectionKey('size', 'small'),
      restaurantSelectionKey('extras', 'cheese'),
      restaurantSelectionKey('extras', 'bacon'),
    ];
    expect(getRestaurantSelectionPrice(groups, selected)).toBe(50);
    expect(getRestaurantSelectedBasePrice(groups, selected, 250)).toBe(0);
  });

  test('resolves cart option tokens to saved labels and prices', () => {
    const selected = [
      'restaurant-option::size::large',
      'restaurant-option::extras::cheese',
    ];
    expect(getRestaurantSelectedOptions(config, selected)).toEqual([
      { name: 'Tamaño / Familiar', price: 0 },
      { name: 'Extras / Queso extra', price: 20 },
    ]);
  });


  test('replaces the base price with the selected size and adds only extras', () => {
    const groups = parseRestaurantOptionGroups(JSON.stringify([
      { id: 'size', title: 'Tamaño', priceMode: 'replace', mode: 'single', required: true, options: [
        { id: 'medium', name: 'Mediana', price: 130 },
        { id: 'family', name: 'Familiar', price: 500 },
      ] },
      { id: 'extras', title: 'Extras', priceMode: 'add', mode: 'multiple', required: false, options: [
        { id: 'cheese', name: 'Extra queso', price: 30 },
        { id: 'sauce', name: 'Aderezo', price: 20 },
      ] },
    ]));
    const selected = ['size::medium', 'extras::cheese', 'extras::sauce'];
    expect(getRestaurantSelectedBasePrice(groups, selected, 250)).toBe(130);
    expect(getRestaurantSelectionPrice(groups, selected)).toBe(50);
    expect(getRestaurantSelectedBasePrice(groups, ['size::family'], 250)).toBe(500);
  });

  test('enforces required choices and selection limits', () => {
    const groups = parseRestaurantOptionGroups(config);
    expect(validateRestaurantSelections(groups, [])).toContain('Tamaño');
    expect(validateRestaurantSelections(groups, [
      restaurantSelectionKey('size', 'large'),
      restaurantSelectionKey('extras', 'cheese'),
      restaurantSelectionKey('extras', 'bacon'),
    ])).toBeNull();
    expect(validateRestaurantSelections(groups, [
      restaurantSelectionKey('size', 'large'),
      restaurantSelectionKey('extras', 'cheese'),
      restaurantSelectionKey('extras', 'bacon'),
      restaurantSelectionKey('extras', 'onion'),
    ])).toContain('máximo 2');
  });

  test('rejects stale or unavailable selections and excludes them from totals', () => {
    const groups = parseRestaurantOptionGroups(JSON.stringify([{
      id: 'sauce',
      title: 'Salsa',
      mode: 'multiple',
      required: false,
      options: [
        { id: 'hot', name: 'Picante', price: 10, available: true },
        { id: 'mayo', name: 'Mayonesa', price: 5, available: false },
      ],
    }]));
    expect(validateRestaurantSelections(groups, ['sauce::mayo'])).toContain('ya no está disponible');
    expect(getRestaurantSelectionPrice(groups, ['sauce::mayo'])).toBe(0);
  });

  test('does not accept unknown option IDs', () => {
    const groups = parseRestaurantOptionGroups(config);
    expect(validateRestaurantSelections(groups, ['extras::not-real'])).toContain('ya no está disponible');
  });
});
