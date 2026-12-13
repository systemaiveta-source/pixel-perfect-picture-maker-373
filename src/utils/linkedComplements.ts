import type { CatalogProduct } from '../types/catalog';

/** Dish complements are links to other catalog products; price and stock always come from the linked product. */
export const ALL_COMPLEMENT_CATEGORIES = 'Todas';

const STARTER_SUFFIX = ' — ejemplo editable';
const STARTER_DESCRIPTION = 'Producto de ejemplo. Puedes editar todos sus datos o eliminarlo.';
/** category_data keys owned by inventory; catalog edits never overwrite them. */
const INVENTORY_OWNED_KEYS = ['brand'];

type ComplementProduct = Pick<CatalogProduct, 'id' | 'name' | 'category' | 'stockStatus'> & Partial<Pick<CatalogProduct, 'description' | 'stockQuantity' | 'sku'>>;

const sameCategory = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function parseLinkedComplementIds(raw: unknown): string[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw || '[]'); } catch { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  return Array.from(new Set(parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)));
}

export function setComplementLinked(raw: unknown, productId: string, linked: boolean): string {
  const current = parseLinkedComplementIds(raw).filter((id) => id !== productId);
  return JSON.stringify(linked ? [...current, productId] : current);
}

/** An untouched starter example created with a new store; it stops being one as soon as the owner renames it. */
export function isStarterExampleProduct(product: ComplementProduct): boolean {
  return product.name.trim().endsWith(STARTER_SUFFIX.trim()) && (product.description ?? STARTER_DESCRIPTION).trim() === STARTER_DESCRIPTION;
}

export function isComplementAvailable(product: ComplementProduct): boolean {
  if (product.stockStatus === 'out_of_stock') return false;
  return product.stockQuantity === null || product.stockQuantity === undefined || product.stockQuantity > 0;
}

/** Real products of the same store that can be offered with the dish (never the dish itself or demo examples). */
export function getComplementCandidates<T extends ComplementProduct>(products: T[], dishId: string, linkedIds: string[] = []): T[] {
  const linked = new Set(linkedIds);
  return products.filter((product) => product.id !== dishId && (linked.has(product.id) || !isStarterExampleProduct(product)));
}

export function filterComplementsByCategory<T extends ComplementProduct>(candidates: T[], category: string): T[] {
  if (category === ALL_COMPLEMENT_CATEGORIES) return candidates;
  return candidates.filter((product) => sameCategory(product.category, category));
}

/** The store's real categories, plus any category still used by a product that has no category record. */
export function getComplementCategoryOptions(categoryNames: string[], candidates: ComplementProduct[]): Array<{ name: string; count: number }> {
  const names: string[] = [];
  for (const name of [...categoryNames, ...candidates.map((product) => product.category)]) {
    const clean = String(name || '').trim();
    if (clean && !names.some((existing) => sameCategory(existing, clean))) names.push(clean);
  }
  return names.map((name) => ({ name, count: candidates.filter((product) => sameCategory(product.category, name)).length }));
}

/** Links whose product no longer exists in this store (deleted or foreign id). */
export function getMissingComplementIds(linkedIds: string[], products: Array<{ id: string }>): string[] {
  const known = new Set(products.map((product) => product.id));
  return linkedIds.filter((id) => !known.has(id));
}

/** Keeps inventory-owned values from the stored row and applies the dish details edited in the catalog. */
export function mergeCatalogCategoryData(stored: unknown, edited: Record<string, string> | undefined): Record<string, string> {
  const base = stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, string>) : {};
  const merged: Record<string, string> = { ...base, ...(edited || {}) };
  for (const key of INVENTORY_OWNED_KEYS) {
    if (key in base) merged[key] = base[key]; else delete merged[key];
  }
  if ('linkedExtraProductIds' in merged) merged.linkedExtraProductIds = JSON.stringify(parseLinkedComplementIds(merged.linkedExtraProductIds));
  return merged;
}
