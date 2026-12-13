import { describe, expect, test } from 'bun:test';
import {
  CategoryDeletionError, deleteStoreCategory, describeCategoryDeletionError, productsInCategory, resolveProductCategory, UNCATEGORIZED,
  type CategoryDeletionGateway,
} from '../utils/categoryDeletion';

type Cat = { id: string; storeId: string; name: string; primaryCategoryId?: string | null };
type Prod = { id: string; storeId: string; category: string; imageUrl: string; stock: number };

/** In-memory stand-in for the store tables; `allowedStores` plays the role of the access rules. */
function makeDb(options: { allowedStores?: string[]; deleteError?: unknown; denyProductUpdate?: boolean; failRollback?: boolean } = {}) {
  const allowed = options.allowedStores ?? ['store-a'];
  const categories: Cat[] = [
    { id: 'cat-bebidas', storeId: 'store-a', name: 'Bebidas' },
    { id: 'cat-postres', storeId: 'store-a', name: 'Postres' },
    { id: 'cat-vacia', storeId: 'store-a', name: 'Vacía' },
    { id: 'cat-sync', storeId: 'store-a', name: 'Sincronizada', primaryCategoryId: 'cat-main' },
    { id: 'cat-b-bebidas', storeId: 'store-b', name: 'Bebidas' },
  ];
  const products: Prod[] = [
    { id: 'p1', storeId: 'store-a', category: 'Bebidas', imageUrl: 'a.jpg', stock: 4 },
    { id: 'p2', storeId: 'store-a', category: ' bebidas ', imageUrl: 'b.jpg', stock: 9 },
    { id: 'p3', storeId: 'store-a', category: 'Postres', imageUrl: 'c.jpg', stock: 1 },
    { id: 'p4', storeId: 'store-b', category: 'Bebidas', imageUrl: 'd.jpg', stock: 7 },
  ];
  let updates = 0;
  const gateway: CategoryDeletionGateway = {
    async findCategory(storeId, categoryId) {
      if (!allowed.includes(storeId)) return null;
      return categories.find((c) => c.id === categoryId && c.storeId === storeId) ?? null;
    },
    async listProducts(storeId) {
      return allowed.includes(storeId) ? products.filter((p) => p.storeId === storeId).map(({ id, category }) => ({ id, category })) : [];
    },
    async setProductsCategory(storeId, ids, category) {
      updates += 1;
      if (options.failRollback && updates > 1) throw new Error('network');
      if (options.denyProductUpdate || !allowed.includes(storeId)) return 0;
      const rows = products.filter((p) => p.storeId === storeId && ids.includes(p.id));
      rows.forEach((p) => { p.category = category; });
      return rows.length;
    },
    async deleteCategory(storeId, categoryId) {
      if (options.deleteError) throw options.deleteError;
      if (!allowed.includes(storeId)) return 0;
      const index = categories.findIndex((c) => c.id === categoryId && c.storeId === storeId);
      if (index < 0) return 0;
      categories.splice(index, 1);
      return 1;
    },
  };
  return { gateway, categories, products };
}

const rejection = async (run: Promise<unknown>) => {
  try { await run; } catch (error) { return error as CategoryDeletionError; }
  throw new Error('expected the deletion to be rejected');
};

describe('store category deletion', () => {
  test('the owner deletes an empty category of their own store', async () => {
    const db = makeDb();
    const result = await deleteStoreCategory(db.gateway, 'store-a', 'cat-vacia');
    expect(result).toEqual({ categoryId: 'cat-vacia', categoryName: 'Vacía', reassignedProductIds: [] });
    expect(db.categories.some((c) => c.id === 'cat-vacia')).toBe(false);
    expect(db.categories.length).toBe(4);
  });

  test('a category with products is deleted and its products are kept as uncategorized', async () => {
    const db = makeDb();
    const result = await deleteStoreCategory(db.gateway, 'store-a', 'cat-bebidas');
    expect(result.reassignedProductIds).toEqual(['p1', 'p2']);
    expect(db.products.length).toBe(4);
    expect(db.products.filter((p) => ['p1', 'p2'].includes(p.id)).map((p) => [p.category, p.imageUrl, p.stock]))
      .toEqual([[UNCATEGORIZED, 'a.jpg', 4], [UNCATEGORIZED, 'b.jpg', 9]]);
    expect(db.products.find((p) => p.id === 'p3')?.category).toBe('Postres');
    // Same name in another store is untouched.
    expect(db.products.find((p) => p.id === 'p4')?.category).toBe('Bebidas');
    expect(db.categories.some((c) => c.id === 'cat-b-bebidas')).toBe(true);
  });

  test('a category of another store cannot be deleted from this store', async () => {
    const db = makeDb();
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-b-bebidas'));
    expect(error.reason).toBe('not_found');
    expect(db.categories.length).toBe(5);
    expect(db.products.find((p) => p.id === 'p4')?.category).toBe('Bebidas');
  });

  test('a user without access to the store is refused and nothing changes', async () => {
    const db = makeDb({ allowedStores: [] });
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-bebidas'));
    expect(error).toBeInstanceOf(CategoryDeletionError);
    expect(db.categories.length).toBe(5);
    expect(db.products.find((p) => p.id === 'p1')?.category).toBe('Bebidas');
  });

  test('a delete that the access rules silently ignore is reported and products go back to their category', async () => {
    const db = makeDb();
    db.gateway.deleteCategory = async () => 0;
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-bebidas'));
    expect(error.reason).toBe('denied');
    expect(db.products.map((p) => p.category)).toEqual(['Bebidas', ' bebidas ', 'Postres', 'Bebidas']);
  });

  test('products that cannot be moved stop the deletion', async () => {
    const db = makeDb({ denyProductUpdate: true });
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-bebidas'));
    expect(error.reason).toBe('denied');
    expect(db.categories.some((c) => c.id === 'cat-bebidas')).toBe(true);
  });

  test('a category mirrored from the main store is protected', async () => {
    const db = makeDb();
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-sync'));
    expect(error.reason).toBe('protected');
    expect(db.categories.some((c) => c.id === 'cat-sync')).toBe(true);
  });

  test('database errors are surfaced with a clear reason and rolled back', async () => {
    const fk = makeDb({ deleteError: { code: '23503', message: 'violates foreign key constraint' } });
    expect((await rejection(deleteStoreCategory(fk.gateway, 'store-a', 'cat-bebidas'))).reason).toBe('in_use');
    expect(fk.products.find((p) => p.id === 'p1')?.category).toBe('Bebidas');

    const rls = makeDb({ deleteError: { code: '42501', message: 'new row violates row-level security policy' } });
    expect((await rejection(deleteStoreCategory(rls.gateway, 'store-a', 'cat-postres'))).reason).toBe('denied');

    const other = await rejection(deleteStoreCategory(makeDb({ deleteError: new Error('Failed to fetch') }).gateway, 'store-a', 'cat-vacia'));
    expect(other.reason).toBe('failed');
    expect(other.message).toContain('Failed to fetch');
  });

  test('a failed rollback tells the owner that products were left uncategorized', async () => {
    const db = makeDb({ deleteError: new Error('timeout'), failRollback: true });
    const error = await rejection(deleteStoreCategory(db.gateway, 'store-a', 'cat-bebidas'));
    expect(error.message).toContain('Sin categoría');
    expect(db.products.length).toBe(4);
  });

  test('helpers', () => {
    expect(productsInCategory([{ category: 'Bebidas' }, { category: 'BEBIDAS ' }, { category: '' }], 'bebidas').length).toBe(2);
    expect(productsInCategory([{ category: '' }], '').length).toBe(0);
    expect(describeCategoryDeletionError({ message: 'permission denied for table categories' }).reason).toBe('denied');
  });

  test('a product left without category can still be saved and can be moved to another category', () => {
    const names = ['Postres', 'Combos'];
    expect(resolveProductCategory('', names, false)).toBe(null);
    expect(resolveProductCategory('Otros', names, false)).toBe(null);
    expect(resolveProductCategory(' combos ', names, false)).toBe('Combos');
    expect(resolveProductCategory('Postres', names, true)).toBe('Postres');
    expect(() => resolveProductCategory('', names, true)).toThrow('Primero crea la categoría');
    expect(() => resolveProductCategory('Bebidas', names, true)).toThrow('Primero crea la categoría');
  });
});
