/**
 * Safe deletion of a store category.
 *
 * Products point to their category by name (`products.category`, text, not
 * null, default ''), so there is no foreign key to cascade. Deleting a
 * category therefore never deletes products: the ones that used it are moved
 * to "Sin categoría" (empty category) first, and moved back if the category
 * itself cannot be deleted.
 */
export const UNCATEGORIZED = '';
export const UNCATEGORIZED_LABEL = 'Sin categoría';

export interface CategoryDeletionTarget { id: string; storeId: string; name: string; primaryCategoryId?: string | null }
export interface CategoryDeletionProduct { id: string; category: string }

/** Data access scoped to one store. Every method must filter by `storeId`. */
export interface CategoryDeletionGateway {
  findCategory(storeId: string, categoryId: string): Promise<CategoryDeletionTarget | null>;
  listProducts(storeId: string): Promise<CategoryDeletionProduct[]>;
  /** Returns how many rows were really updated. */
  setProductsCategory(storeId: string, productIds: string[], category: string): Promise<number>;
  /** Returns how many rows were really deleted (0 when access rules hide the row). */
  deleteCategory(storeId: string, categoryId: string): Promise<number>;
}

export interface CategoryDeletionResult { categoryId: string; categoryName: string; reassignedProductIds: string[] }

export class CategoryDeletionError extends Error {
  constructor(message: string, readonly reason: 'not_found' | 'protected' | 'denied' | 'in_use' | 'failed') {
    super(message);
    this.name = 'CategoryDeletionError';
  }
}

const normalize = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();

export function productsInCategory<T extends { category: string }>(products: T[], categoryName: string): T[] {
  const key = normalize(categoryName);
  if (!key) return [];
  return products.filter((product) => normalize(product.category) === key);
}

/** Turns a database error into a message the store owner can act on. */
export function describeCategoryDeletionError(error: unknown): CategoryDeletionError {
  if (error instanceof CategoryDeletionError) return error;
  const code = String((error as { code?: unknown })?.code ?? '');
  const detail = String((error as { message?: unknown })?.message ?? '').trim();
  if (code === '42501' || /row-level security|permission denied/i.test(detail)) {
    return new CategoryDeletionError('No tienes permiso para eliminar esta categoría en esta tienda.', 'denied');
  }
  if (code === '23503' || /foreign key/i.test(detail)) {
    return new CategoryDeletionError('No se puede eliminar la categoría porque todavía está en uso. Mueve sus artículos a otra categoría e inténtalo de nuevo.', 'in_use');
  }
  return new CategoryDeletionError(detail ? `No se pudo eliminar la categoría: ${detail}` : 'No se pudo eliminar la categoría. Inténtalo de nuevo.', 'failed');
}

export async function deleteStoreCategory(gateway: CategoryDeletionGateway, storeId: string, categoryId: string): Promise<CategoryDeletionResult> {
  if (!storeId || !categoryId) throw new CategoryDeletionError('No se encontró la categoría en esta tienda.', 'not_found');
  let reassigned: CategoryDeletionProduct[] = [];
  let moved = false;
  try {
    const category = await gateway.findCategory(storeId, categoryId);
    if (!category || category.storeId !== storeId) {
      throw new CategoryDeletionError('Esta categoría no pertenece a tu tienda o ya fue eliminada.', 'not_found');
    }
    if (category.primaryCategoryId) {
      throw new CategoryDeletionError('Esta categoría se sincroniza desde la tienda principal. Elimínala desde la tienda principal.', 'protected');
    }
    reassigned = productsInCategory(await gateway.listProducts(storeId), category.name);
    const ids = reassigned.map((product) => product.id);
    if (ids.length) {
      const updated = await gateway.setProductsCategory(storeId, ids, UNCATEGORIZED);
      moved = updated > 0;
      if (updated !== ids.length) {
        throw new CategoryDeletionError('No tienes permiso para mover los artículos de esta categoría. No se eliminó nada.', 'denied');
      }
    }
    const deleted = await gateway.deleteCategory(storeId, categoryId);
    if (deleted < 1) {
      throw new CategoryDeletionError('No tienes permiso para eliminar esta categoría en esta tienda.', 'denied');
    }
    return { categoryId, categoryName: category.name, reassignedProductIds: ids };
  } catch (error) {
    const failure = describeCategoryDeletionError(error);
    if (moved) {
      // Put every product back in its original category: nothing may change when the deletion fails.
      const byCategory = new Map<string, string[]>();
      for (const product of reassigned) byCategory.set(product.category, [...(byCategory.get(product.category) || []), product.id]);
      try {
        for (const [category, productIds] of byCategory) await gateway.setProductsCategory(storeId, productIds, category);
      } catch {
        throw new CategoryDeletionError(`${failure.message} Algunos artículos quedaron en «${UNCATEGORIZED_LABEL}»; asígnales una categoría desde el catálogo.`, failure.reason);
      }
    }
    throw failure;
  }
}

/**
 * Category to store when a product is saved. A new product needs one of the
 * store's categories. An existing product may stay without one (for example
 * after its category was deleted): `null` means "keep what is stored".
 */
export function resolveProductCategory(requested: string, storeCategoryNames: string[], isNew: boolean): string | null {
  const key = normalize(requested);
  const match = key ? storeCategoryNames.find((name) => normalize(name) === key) : undefined;
  if (match !== undefined) return String(match).trim();
  if (isNew) throw new Error('Primero crea la categoría del artículo en Administrar categorías.');
  return null;
}
