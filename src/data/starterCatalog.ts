import type { CatalogProduct, CurrencyCode } from '../types/catalog';
import { RESTAURANT_OPTIONS_EXAMPLE } from '../utils/restaurantOptions';

const CATEGORY_TEMPLATES: Record<string, string[]> = {
  restaurante: ['Entradas', 'Platos principales', 'Pizzas', 'Bebidas', 'Postres'],
  ropa: ['Camisetas', 'Pantalones', 'Vestidos', 'Calzado', 'Accesorios'],
  supermercado: ['Frutas y verduras', 'Lácteos', 'Despensa', 'Bebidas', 'Limpieza'],
  tecnologia: ['Teléfonos', 'Computadoras', 'Audio', 'Accesorios', 'Repuestos'],
  farmacia: ['Cuidado personal', 'Higiene', 'Primeros auxilios', 'Bienestar', 'Accesorios'],
  belleza: ['Rostro', 'Cabello', 'Maquillaje', 'Uñas', 'Accesorios'],
  hogar: ['Cocina', 'Decoración', 'Organización', 'Textiles', 'Limpieza'],
  panaderia: ['Panes', 'Pasteles', 'Galletas', 'Postres', 'Bebidas'],
  ferreteria: ['Herramientas', 'Pinturas', 'Electricidad', 'Plomería', 'Accesorios'],
  mascotas: ['Alimentos', 'Juguetes', 'Higiene', 'Accesorios', 'Camas'],
};

/** Only called for a new store; never applied when opening an existing catalog. */
export function buildStarterCatalog(category: string, currency: CurrencyCode, imageUrl = ''): CatalogProduct[] {
  const names = CATEGORY_TEMPLATES[category] ?? ['Destacados', 'Novedades', 'Más vendidos', 'Ofertas', 'General'];
  return names.map((name, index): CatalogProduct => ({
    id: `starter-${index + 1}`, name: `${name} — ejemplo editable`, category: name,
    description: 'Producto de ejemplo. Puedes editar todos sus datos o eliminarlo.',
    price: currency === 'NIO' ? 100 : 5, imageUrl, galleryUrls: [], variants: ['Estándar'],
    sku: `EJEMPLO-${index + 1}`, stockStatus: 'available', featured: index === 0,
    categoryData: category === 'restaurante' ? { menuSection: name, optionGroups: RESTAURANT_OPTIONS_EXAMPLE } : {},
  }));
}