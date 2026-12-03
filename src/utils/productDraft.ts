export function productDraftKey(userId: string, storeId: string): string {
  return `whatsshop:product-draft:${userId}:${storeId}`;
}

// File objects cannot be restored from localStorage. Keep pending uploads in
// IndexedDB on this device, scoped to the same account and store as the form.
function openDraftFiles(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('whatsshop-product-images', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('pending');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface PendingProductImages { productId: string; files: File[]; mode: 'primary' | 'gallery' }

export async function writePendingImages(key: string, value: PendingProductImages | null): Promise<void> {
  const db = await openDraftFiles();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('pending', 'readwrite');
      if (value) transaction.objectStore('pending').put(value, key);
      else transaction.objectStore('pending').delete(key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}

export async function readPendingImages(key: string): Promise<PendingProductImages | null> {
  const db = await openDraftFiles();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('pending').objectStore('pending').get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}