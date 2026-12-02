export interface StoreCategoryOption {
  id: string;
  label: string;
  emoji: string;
}

export const STORE_CATEGORIES: StoreCategoryOption[] = [
  { id: 'restaurante', label: 'Restaurantes y comidas', emoji: '🍽️' },
  { id: 'supermercado', label: 'Supermercados y minisúper', emoji: '🛒' },
  { id: 'tienda', label: 'Tiendas y variedades', emoji: '🏪' },
  { id: 'farmacia', label: 'Farmacias y salud', emoji: '💊' },
  { id: 'ropa', label: 'Ropa, calzado y accesorios', emoji: '👕' },
  { id: 'tecnologia', label: 'Tecnología y electrónica', emoji: '📱' },
  { id: 'belleza', label: 'Belleza, cosmética y cuidado personal', emoji: '💄' },
  { id: 'hogar', label: 'Hogar, muebles y decoración', emoji: '🛋️' },
  { id: 'libreria', label: 'Librerías, papelería y oficina', emoji: '📚' },
  { id: 'ferreteria', label: 'Ferreterías y construcción', emoji: '🧰' },
  { id: 'mascotas', label: 'Mascotas y veterinarias', emoji: '🐾' },
  { id: 'automotriz', label: 'Repuestos y accesorios automotrices', emoji: '🔩' },
  { id: 'vehiculos', label: 'Venta de vehículos', emoji: '🚘' },
  { id: 'renta-autos', label: 'Renta de autos', emoji: '🚗' },
  { id: 'servicios', label: 'Servicios profesionales', emoji: '🧑‍💼' },
  { id: 'panaderia', label: 'Panaderías y pastelerías', emoji: '🥐' },
  { id: 'carniceria', label: 'Carnicerías y pescaderías', emoji: '🥩' },
  { id: 'frutas-verduras', label: 'Frutas y verduras', emoji: '🥑' },
  { id: 'bebidas', label: 'Bebidas y licorerías', emoji: '🥤' },
  { id: 'joyeria', label: 'Joyerías y relojerías', emoji: '💍' },
  { id: 'deportes', label: 'Deportes y fitness', emoji: '⚽' },
  { id: 'jugueteria', label: 'Jugueterías y bebés', emoji: '🧸' },
  { id: 'floreria', label: 'Florerías y regalos', emoji: '💐' },
  { id: 'hoteles', label: 'Hoteles y hospedaje', emoji: '🏨' },
  { id: 'viajes', label: 'Agencias de viajes y turismo', emoji: '✈️' },
  { id: 'transporte', label: 'Transporte y mensajería', emoji: '🚚' },
  { id: 'educacion', label: 'Educación y cursos', emoji: '🎓' },
  { id: 'inmobiliaria', label: 'Bienes raíces', emoji: '🏠' },
  { id: 'agropecuario', label: 'Agropecuarias y agrícolas', emoji: '🌱' },
  { id: 'industrial', label: 'Industria y suministros', emoji: '🏭' },
  { id: 'imprenta', label: 'Imprentas y publicidad', emoji: '🖨️' },
  { id: 'fotografia', label: 'Fotografía y video', emoji: '📷' },
  { id: 'talleres', label: 'Talleres y reparación', emoji: '🔧' },
  { id: 'construccion', label: 'Arquitectura y construcción', emoji: '🏗️' },
  { id: 'clinicas', label: 'Clínicas y consultorios', emoji: '🩺' },
  { id: 'opticas', label: 'Ópticas', emoji: '👓' },
  { id: 'lavanderia', label: 'Lavanderías y limpieza', emoji: '🧺' },
  { id: 'eventos', label: 'Eventos y entretenimiento', emoji: '🎟️' },
  { id: 'artesanias', label: 'Artesanías y productos locales', emoji: '🧵' },
  { id: 'segunda-mano', label: 'Segunda mano y usados', emoji: '♻️' },
  { id: 'mayorista', label: 'Mayoristas y distribuidores', emoji: '📦' },
  { id: 'otros', label: 'Otros comercios', emoji: '✨' },
];

export const getStoreCategoryLabel = (id?: string | null): string =>
  STORE_CATEGORIES.find((category) => category.id === id)?.label || 'Tiendas y variedades';

export const isStoreCategory = (id: string): boolean =>
  STORE_CATEGORIES.some((category) => category.id === id);
