// Rules for editing an inventory product and sending it to the public catalog.
// Inventory itself is unlimited: nothing here depends on how many products a store has.

export interface PublicationProduct {
  name: string;
  category: string;
  price: number;
  description?: string;
  imageUrl?: string;
}

export interface PublicationContext {
  storePublished: boolean;
  storeActive: boolean;
  categoryNames: string[];
}

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Reasons a product cannot be shown in the public catalog yet. Saving to inventory needs only a name. */
export function getPublicationBlockers(product: PublicationProduct, context: PublicationContext): string[] {
  const blockers: string[] = [];
  if (!product.name.trim()) blockers.push('Escribe el nombre del producto.');
  if (!context.categoryNames.some((name) => same(name, product.category || ''))) {
    blockers.push('Elige una categoría de tu tienda.');
  }
  if (!context.storeActive || !context.storePublished) {
    blockers.push('Tu tienda todavía no está activa y publicada. Puedes guardar el producto en el inventario y publicarlo después.');
  }
  return blockers;
}

/** Optional improvements: they never block saving or publishing. */
export function getPublicationHints(product: PublicationProduct): string[] {
  const hints: string[] = [];
  if (!String(product.imageUrl || '').trim()) hints.push('Agrega una fotografía.');
  if (!String(product.description || '').trim()) hints.push('Agrega una descripción.');
  if (!(Number(product.price) > 0)) hints.push('Revisa el precio: está en 0.');
  return hints;
}

/** Columns the full editor may change on an existing product in addition to the catalog fields. */
export function buildProductIdentityPatch(product: { name: string; compareAtPrice?: number }): { name?: string; compare_at_price: number | null } {
  const name = product.name.trim().slice(0, 120);
  const compare = Number(product.compareAtPrice);
  return {
    ...(name ? { name } : {}),
    compare_at_price: Number.isFinite(compare) && compare > 0 ? compare : null,
  };
}

/** Moves a gallery photo to the main slot; the previous main photo takes its place in the gallery. */
export function promoteGalleryImage(imageUrl: string, galleryUrls: string[], index: number): { imageUrl: string; galleryUrls: string[] } {
  const chosen = galleryUrls[index];
  if (!chosen) return { imageUrl, galleryUrls };
  const rest = galleryUrls.filter((_, i) => i !== index);
  return { imageUrl: chosen, galleryUrls: imageUrl ? [imageUrl, ...rest.filter((url) => url !== imageUrl)] : rest };
}

/** Removes the main photo; the first gallery photo, when there is one, becomes the main one. */
export function removePrimaryImage(galleryUrls: string[]): { imageUrl: string; galleryUrls: string[] } {
  const [next = '', ...rest] = galleryUrls;
  return { imageUrl: next, galleryUrls: rest };
}
