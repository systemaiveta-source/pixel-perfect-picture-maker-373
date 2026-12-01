import { STORE_CATEGORIES } from '../data/storeCategories';

export const SITE_ORIGIN = 'https://whatsshop.app';
export const HOME_TITLE = 'WhatsShop — Tiendas y catálogos digitales por WhatsApp';
export const HOME_DESCRIPTION = 'WhatsShop permite crear tiendas y catálogos digitales, publicar productos y recibir pedidos directamente por WhatsApp.';

export function searchMetadata(path: string) {
  const normalized = path.replace(/\/+$/, '') || '/';
  const category = STORE_CATEGORIES.find((item) => normalized === `/categoria/${item.id}`);
  const isStore = /^\/tienda\/[a-z0-9-]{3,60}$/i.test(normalized);
  return {
    title: category ? `${category.label} | WhatsShop` : HOME_TITLE,
    description: category ? `Explora ${category.label.toLocaleLowerCase('es')} en WhatsShop, consulta sus catálogos digitales y realiza pedidos por WhatsApp.` : HOME_DESCRIPTION,
    canonical: SITE_ORIGIN + (isStore ? normalized + '/' : normalized),
    indexable: normalized === '/' || Boolean(category) || isStore,
    isStore,
  };
}