import { describe, expect, test } from 'bun:test';
import {
  getRestaurantSelectionPrice,
  getRestaurantReplacementPrice,
  getRestaurantUnitBasePrice,
  getRestaurantSelectedOptions,
  parseRestaurantOptionGroups,
  restaurantSelectionKey,
  validateRestaurantSelections,
  readRestaurantOptionDraft,
  validateRestaurantOptionDraft,
} from '../utils/restaurantOptions';

const config = JSON.stringify([
  {
    id: 'size',
    title: 'Tamaño',
    pricingMode: 'replace',
    mode: 'single',
    required: true,
    minSelections: 1,
    maxSelections: 1,
    options: [
      { id: 'small', name: 'Pequeña', price: 300 },
      { id: 'large', name: 'Familiar', price: 500 },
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
  test('empty group names remain in the draft with their original IDs', () => {
    const groups = readRestaurantOptionDraft(config);
    groups[0].title = '';
    const restored = readRestaurantOptionDraft(JSON.stringify(groups));
    expect(restored).toHaveLength(2);
    expect(restored[0].id).toBe('size');
    expect(restored[0].title).toBe('');
    expect(validateRestaurantOptionDraft(JSON.stringify(restored))).not.toBeNull();
  });

  test('clearing an option never removes it or its category group', () => {
    const groups = readRestaurantOptionDraft(config);
    groups[1].options[0].name = '';
    const restored = readRestaurantOptionDraft(JSON.stringify(groups));
    expect(restored[1].options).toHaveLength(3);
    expect(restored[1].options[0].id).toBe('cheese');
    expect(restored[1].options[0].name).toBe('');
    restored[1].options[0].name = 'Queso';
    expect(validateRestaurantOptionDraft(JSON.stringify(restored))).toBeNull();
  });

  test('removing the last option keeps the editable group', () => {
    const groups = readRestaurantOptionDraft(config);
    groups[0].options = [];
    expect(readRestaurantOptionDraft(JSON.stringify(groups))[0].id).toBe('size');
    expect(validateRestaurantOptionDraft(JSON.stringify(groups))).not.toBeNull();
  });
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
    expect(getRestaurantReplacementPrice(groups, selected)).toBe(300);
    expect(getRestaurantUnitBasePrice(300, config, selected)).toBe(300);
  });

  test('resolves cart option tokens to saved labels and prices', () => {
    const selected = [
      'restaurant-option::size::large',
      'restaurant-option::extras::cheese',
    ];
    expect(getRestaurantSelectedOptions(config, selected)).toEqual([
      { name: 'Tamaño / Familiar', price: 500 },
      { name: 'Extras / Queso extra', price: 20 },
    ]);
  });

  test('selected size replaces base price and extras remain additive', () => {
    const groups = parseRestaurantOptionGroups(config);
    const selected = [restaurantSelectionKey('size', 'large'), restaurantSelectionKey('extras', 'cheese')];
    expect(getRestaurantUnitBasePrice(300, config, selected)).toBe(500);
    expect(getRestaurantSelectionPrice(groups, selected)).toBe(20);
    expect(getRestaurantUnitBasePrice(300, config, selected) + getRestaurantSelectionPrice(groups, selected)).toBe(520);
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
