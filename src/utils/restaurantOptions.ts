export type RestaurantChoiceMode = 'single' | 'multiple';
export type RestaurantPricingMode = 'add' | 'replace';

export interface RestaurantOption {
  id: string;
  name: string;
  price: number;
  included?: boolean;
  available?: boolean;
}

export interface RestaurantOptionGroup {
  id: string;
  title: string;
  mode: RestaurantChoiceMode;
  required: boolean;
  pricingMode?: RestaurantPricingMode;
  minSelections?: number;
  maxSelections?: number;
  options: RestaurantOption[];
}

export interface RestaurantSelection {
  groupId: string;
  optionId: string;
  groupTitle: string;
  optionName: string;
  unitPrice: number;
}

/** Editor-only reader: keep empty labels and groups while a merchant is typing. */
export function readRestaurantOptionDraft(raw: string | undefined): RestaurantOptionGroup[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter((group): group is RestaurantOptionGroup => Boolean(
      group && typeof group === 'object' && typeof group.id === 'string'
      && typeof group.title === 'string' && Array.isArray(group.options)
      && group.options.every((option: RestaurantOption) => option && typeof option.id === 'string' && typeof option.name === 'string')
    ));
  } catch { return []; }
}

export function validateRestaurantOptionDraft(raw: string | undefined): string | null {
  for (const group of readRestaurantOptionDraft(raw)) {
    if (!group.title.trim()) return 'Escribe el nombre del grupo de opciones o elimínalo.';
    if (!group.options.length) return `Agrega una opción a “${group.title}” o elimina el grupo.`;
    if (group.options.some(option => !option.name.trim())) return `Completa el nombre de las opciones de “${group.title}”.`;
    if (group.options.some(option => !Number.isFinite(option.price) || option.price < 0)) return 'Ingresa precios válidos para las opciones.';
  }
  return null;
}

/** Read the admin-authored JSON stored with a restaurant product. Invalid JSON is ignored safely. */
export function parseRestaurantOptionGroups(raw: string | undefined): RestaurantOptionGroup[] {
  if (!raw?.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry, groupIndex) => {
      if (!entry || typeof entry !== 'object') return [];
      const group = entry as Partial<RestaurantOptionGroup>;
      const title = String(group.title || '').trim();
      if (!title || !Array.isArray(group.options)) return [];
      const options = group.options.flatMap((option, optionIndex) => {
        if (!option || typeof option !== 'object') return [];
        const item = option as Partial<RestaurantOption>;
        const name = String(item.name || '').trim();
        const price = Number(item.price ?? 0);
        if (!name || !Number.isFinite(price) || price < 0) return [];
        return [{
          id: String(item.id || `option-${groupIndex}-${optionIndex}`),
          name,
          price,
          included: Boolean(item.included),
          available: item.available !== false,
        }];
      });
      if (!options.length) return [];
      const mode: RestaurantChoiceMode = group.mode === 'multiple' ? 'multiple' : 'single';
      const minSelections = Math.max(0, Math.floor(Number(group.minSelections ?? (group.required ? 1 : 0))));
      const requestedMax = group.maxSelections == null
        ? (mode === 'single' ? 1 : options.length)
        : Math.max(1, Math.floor(Number(group.maxSelections)));
      return [{
        id: String(group.id || `group-${groupIndex}`),
        title,
        mode,
        required: Boolean(group.required),
        pricingMode: group.pricingMode === 'replace' ? 'replace' : 'add',
        minSelections,
        maxSelections: Math.min(requestedMax, mode === 'single' ? 1 : options.length),
        options,
      }];
    });
  } catch {
    return [];
  }
}

export function restaurantSelectionKey(groupId: string, optionId: string): string {
  return `${groupId}::${optionId}`;
}

export function getRestaurantSelectionPrice(
  groups: RestaurantOptionGroup[],
  selectedKeys: string[],
): number {
  const selected = new Set(selectedKeys);
  return groups.reduce((total, group) => {
    if (group.pricingMode === 'replace') return total;
    return total + group.options.reduce((groupTotal, option) => {
      if (!option.available || !selected.has(restaurantSelectionKey(group.id, option.id))) return groupTotal;
      return groupTotal + (option.included ? 0 : option.price);
    }, 0);
  }, 0);
}

export function getRestaurantReplacementPrice(groups: RestaurantOptionGroup[], selectedKeys: string[]): number | null {
  const selected = new Set(selectedKeys);
  let replacement: number | null = null;
  for (const group of groups.filter(item => item.pricingMode === 'replace')) {
    const choices = group.options.filter(option => option.available !== false && selected.has(restaurantSelectionKey(group.id, option.id)));
    if (choices.length > 1) return null;
    if (choices.length === 1) replacement = choices[0].price;
  }
  return replacement;
}

/** Resolve a replacement-price variant as the unit base; add-on groups stay additive. */
export function getRestaurantUnitBasePrice(productPrice: number, raw: string | undefined, selectedValues: string[]): number {
  const keys = selectedValues.map(value =>
    value.startsWith('restaurant-option::') ? value.slice('restaurant-option::'.length) : value
  ).filter(value => value.includes('::'));
  return getRestaurantReplacementPrice(parseRestaurantOptionGroups(raw), keys) ?? productPrice;
}

export function validateRestaurantSelections(
  groups: RestaurantOptionGroup[],
  selectedKeys: string[],
): string | null {
  const selected = new Set(selectedKeys);
  const selectableKeys = new Set(
    groups.flatMap((group) => group.options
      .filter((option) => option.available !== false)
      .map((option) => restaurantSelectionKey(group.id, option.id))),
  );

  if ([...selected].some((key) => !selectableKeys.has(key))) {
    return 'Una de las opciones seleccionadas ya no está disponible. Revisa tu personalización.';
  }

  for (const group of groups) {
    const availableCount = group.options.filter((option) => option.available !== false).length;
    const count = group.options.filter((option) =>
      option.available !== false && selected.has(restaurantSelectionKey(group.id, option.id))
    ).length;
    const min = group.minSelections ?? (group.required ? 1 : 0);
    const max = Math.min(group.maxSelections ?? (group.mode === 'single' ? 1 : availableCount), group.mode === 'single' ? 1 : availableCount);

    if (availableCount < min) {
      return `No hay suficientes opciones disponibles en “${group.title}”. Contacta al restaurante.`;
    }
    if (count < min) return `Selecciona al menos ${min} opción(es) en “${group.title}”.`;
    if (count > max) return `Puedes seleccionar como máximo ${max} opción(es) en “${group.title}”.`;
  }
  return null;
}

/** Starter JSON shown to restaurant owners; all labels, choices and prices remain editable per product. */
export const RESTAURANT_OPTIONS_EXAMPLE = JSON.stringify([
  {
    id: 'size',
    title: 'Tamaño',
    pricingMode: 'replace',
    mode: 'single',
    required: true,
    minSelections: 1,
    maxSelections: 1,
    options: [
      { id: 'personal', name: 'Pequeña', price: 300 },
      { id: 'medium', name: 'Mediana', price: 400 },
      { id: 'large', name: 'Familiar', price: 500 },
    ],
  },
  {
    id: 'extras',
    title: 'Extras',
    mode: 'multiple',
    required: false,
    minSelections: 0,
    maxSelections: 5,
    options: [
      { id: 'cheese', name: 'Queso extra', price: 25 },
      { id: 'bacon', name: 'Tocineta', price: 35 },
    ],
  },
], null, 2);


/** Resolve selected cart tokens against the current product configuration. */
export function getRestaurantSelectedOptions(raw: string | undefined, selectedValues: string[]) {
  const groups = parseRestaurantOptionGroups(raw);
  const selected = new Set(selectedValues);
  return groups.flatMap((group) => group.options
    .filter((option) => option.available !== false && selected.has(`restaurant-option::${group.id}::${option.id}`))
    .map((option) => ({
      name: `${group.title} / ${option.name}`,
      price: group.pricingMode === 'replace' ? option.price : option.included ? 0 : option.price,
    })));
}
