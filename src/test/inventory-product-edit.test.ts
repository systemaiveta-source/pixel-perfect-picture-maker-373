import { describe, expect, test } from 'bun:test';
import { buildProductIdentityPatch, getPublicationBlockers, getPublicationHints, promoteGalleryImage, removePrimaryImage } from '../utils/inventoryProductEdit';

const open = { storePublished: true, storeActive: true, categoryNames: ['Bebidas', 'Postres'] };
const product = { name: 'Café', category: 'bebidas', price: 50, description: 'Recién hecho', imageUrl: 'https://x/a.jpg' };

describe('publicar un producto del inventario', () => {
  test('un producto completo en una tienda publicada se puede publicar', () => {
    expect(getPublicationBlockers(product, open)).toEqual([]);
  });
  test('sin categoría de la tienda no se publica', () => {
    expect(getPublicationBlockers({ ...product, category: '' }, open)).toHaveLength(1);
    expect(getPublicationBlockers({ ...product, category: 'Otra tienda' }, open)).toHaveLength(1);
  });
  test('una tienda sin publicar o inactiva no publica productos', () => {
    expect(getPublicationBlockers(product, { ...open, storePublished: false })).toHaveLength(1);
    expect(getPublicationBlockers(product, { ...open, storeActive: false })).toHaveLength(1);
  });
  test('foto, descripción y precio 0 son sugerencias, no bloqueos', () => {
    const bare = { name: 'Café', category: 'Bebidas', price: 0 };
    expect(getPublicationBlockers(bare, open)).toEqual([]);
    expect(getPublicationHints(bare)).toHaveLength(3);
    expect(getPublicationHints(product)).toEqual([]);
  });
});

describe('guardar un producto existente', () => {
  test('el nombre y el precio anterior se guardan', () => {
    expect(buildProductIdentityPatch({ name: '  Café grande ', compareAtPrice: 80 })).toEqual({ name: 'Café grande', compare_at_price: 80 });
  });
  test('un nombre vacío no borra el nombre guardado y sin oferta se limpia el precio anterior', () => {
    expect(buildProductIdentityPatch({ name: '  ' })).toEqual({ compare_at_price: null });
  });
});

describe('imagen principal', () => {
  test('elegir una foto de la galería como principal intercambia las dos', () => {
    expect(promoteGalleryImage('a', ['b', 'c'], 1)).toEqual({ imageUrl: 'c', galleryUrls: ['a', 'b'] });
    expect(promoteGalleryImage('', ['b'], 0)).toEqual({ imageUrl: 'b', galleryUrls: [] });
  });
  test('quitar la principal sube la primera de la galería', () => {
    expect(removePrimaryImage(['b', 'c'])).toEqual({ imageUrl: 'b', galleryUrls: ['c'] });
    expect(removePrimaryImage([])).toEqual({ imageUrl: '', galleryUrls: [] });
  });
});
