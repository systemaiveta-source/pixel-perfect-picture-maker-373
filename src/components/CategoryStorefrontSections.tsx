import type { ReactNode } from 'react';

interface CategoryStorefrontSectionsProps {
  categoryId?: string | null;
  storeName: string;
}

type SectionCopy = {
  eyebrow: string;
  title: string;
  description: string;
  action: string;
  points: string[];
  symbol: string;
};

const experiences: Record<string, SectionCopy> = {
  restaurante: { eyebrow: 'EXPERIENCIA GASTRONÓMICA', title: '¿Qué se te antoja hoy?', description: 'Explora el menú, descubre especialidades y arma tu pedido con tus opciones favoritas.', action: 'Ver menú', points: ['Especialidades de la casa', 'Opciones y adicionales', 'Pedido directo'], symbol: '🍽️' },
  panaderia: { eyebrow: 'RECIÉN PREPARADO', title: 'Un antojo para cada momento', description: 'Descubre panes, postres y creaciones especiales. Consulta disponibilidad y encargos.', action: 'Ver productos', points: ['Pan y repostería', 'Pedidos especiales', 'Hecho para compartir'], symbol: '🥐' },
  viajes: { eyebrow: 'DESCUBRE EL MUNDO', title: 'Tu próximo viaje comienza aquí', description: 'Compara destinos y paquetes, revisa qué incluye cada experiencia y consulta fechas.', action: 'Explorar destinos', points: ['Destinos', 'Paquetes y duración', 'Consulta de fechas'], symbol: '✈️' },
  hoteles: { eyebrow: 'ALOJAMIENTO Y DESCANSO', title: 'Encuentra tu próxima estadía', description: 'Conoce habitaciones, capacidad, servicios incluidos y consulta disponibilidad.', action: 'Ver habitaciones', points: ['Tipos de habitación', 'Servicios y comodidades', 'Disponibilidad'], symbol: '🛎️' },
  inmobiliaria: { eyebrow: 'PROPIEDADES', title: 'Encuentra el espacio ideal', description: 'Explora propiedades para comprar o alquilar y revisa sus características y ubicación.', action: 'Ver propiedades', points: ['Venta y alquiler', 'Casas y apartamentos', 'Terrenos y locales'], symbol: '🏡' },
  libreria: { eyebrow: 'LECTURA Y APRENDIZAJE', title: 'Una nueva historia te espera', description: 'Descubre libros y artículos por autor, editorial y formato.', action: 'Explorar libros', points: ['Novedades', 'Libros y colecciones', 'Papelería'], symbol: '📚' },
  educacion: { eyebrow: 'FORMACIÓN', title: 'Aprende algo nuevo', description: 'Encuentra cursos y programas según nivel, duración y modalidad.', action: 'Ver programas', points: ['Cursos', 'Modalidad presencial o virtual', 'Programas y niveles'], symbol: '🎓' },
  ropa: { eyebrow: 'COLECCIONES', title: 'Encuentra tu próximo estilo', description: 'Explora prendas y accesorios por colección, talla y color.', action: 'Ver colección', points: ['Nuevas colecciones', 'Tallas y colores', 'Prendas y accesorios'], symbol: '👗' },
  joyeria: { eyebrow: 'PIEZAS Y DETALLES', title: 'Un detalle que permanece', description: 'Descubre piezas, materiales y colecciones especiales.', action: 'Ver piezas', points: ['Colecciones', 'Materiales y acabados', 'Regalos especiales'], symbol: '💍' },
  belleza: { eyebrow: 'CUIDADO PERSONAL', title: 'Tu rutina, a tu manera', description: 'Encuentra productos según sus características, tonos y presentaciones.', action: 'Explorar productos', points: ['Cuidado de la piel', 'Cabello y maquillaje', 'Marcas y tonos'], symbol: '✨' },
  clinicas: { eyebrow: 'ATENCIÓN Y BIENESTAR', title: 'Estamos para cuidar de ti', description: 'Conoce las especialidades y servicios disponibles y consulta cómo solicitar una cita.', action: 'Ver especialidades', points: ['Especialidades', 'Profesionales', 'Solicitud de cita'], symbol: '🩺' },
  opticas: { eyebrow: 'SALUD VISUAL', title: 'Mira el mundo con claridad', description: 'Explora monturas, lentes y opciones de cuidado visual.', action: 'Ver colección', points: ['Monturas', 'Tipos de lentes', 'Accesorios'], symbol: '👓' },
  servicios: { eyebrow: 'SOLUCIONES PARA TI', title: '¿Qué necesitas resolver?', description: 'Conoce los servicios, modalidades de atención y zonas de cobertura.', action: 'Ver servicios', points: ['Servicios disponibles', 'Modalidades', 'Cobertura'], symbol: '🧰' },
  talleres: { eyebrow: 'SERVICIO TÉCNICO', title: 'Mantenimiento y reparación', description: 'Consulta los trabajos disponibles, especialidades y opciones de atención.', action: 'Ver servicios', points: ['Diagnóstico', 'Reparación', 'Mantenimiento'], symbol: '🔧' },
  fotografia: { eyebrow: 'HISTORIAS EN IMÁGENES', title: 'Momentos que merecen quedarse', description: 'Conoce paquetes, cobertura y entregables para tu próxima sesión o evento.', action: 'Ver paquetes', points: ['Sesiones', 'Eventos', 'Foto y video'], symbol: '📷' },
  eventos: { eyebrow: 'CELEBRACIONES', title: 'Hagamos especial tu evento', description: 'Descubre paquetes, servicios y opciones para tu fecha especial.', action: 'Ver paquetes', points: ['Paquetes', 'Servicios incluidos', 'Fechas'], symbol: '🎉' },
  transporte: { eyebrow: 'RUTAS Y LOGÍSTICA', title: 'Conecta origen y destino', description: 'Consulta rutas, cobertura y servicios de transporte o mensajería.', action: 'Ver rutas y servicios', points: ['Origen y destino', 'Cobertura', 'Horarios'], symbol: '🚚' },
};

const groups: Record<string, SectionCopy> = {
  alimentos: { eyebrow: 'PRODUCTOS FRESCOS', title: 'Calidad para tu mesa', description: 'Encuentra productos frescos y presentaciones para tus compras diarias.', action: 'Ver productos', points: ['Productos frescos', 'Presentaciones', 'Compra por categoría'], symbol: '🥬' },
  tecnologia: { eyebrow: 'TECNOLOGÍA Y EQUIPOS', title: 'Tecnología para lo que haces', description: 'Compara equipos, modelos y especificaciones antes de elegir.', action: 'Ver equipos', points: ['Equipos', 'Accesorios', 'Especificaciones'], symbol: '💻' },
  hogar: { eyebrow: 'ESPACIOS Y DISEÑO', title: 'Ideas para cada espacio', description: 'Descubre muebles, decoración y artículos para tu hogar.', action: 'Explorar hogar', points: ['Muebles', 'Decoración', 'Organización'], symbol: '🛋️' },
};

function resolveExperience(categoryId?: string | null): SectionCopy {
  if (categoryId && experiences[categoryId]) return experiences[categoryId];
  if (categoryId === 'supermercado' || categoryId === 'frutas-verduras' || categoryId === 'carniceria' || categoryId === 'bebidas') return groups.alimentos;
  if (categoryId === 'tecnologia' || categoryId === 'industrial' || categoryId === 'ferreteria' || categoryId === 'automotriz') return groups.tecnologia;
  if (categoryId === 'hogar' || categoryId === 'artesanias' || categoryId === 'floreria') return groups.hogar;
  const name = categoryId === 'farmacia' ? 'Salud y cuidado' : categoryId === 'mascotas' ? 'Todo para tus mascotas' : categoryId === 'deportes' ? 'Actívate y equípate' : categoryId === 'jugueteria' ? 'Diversión para descubrir' : categoryId === 'mayorista' ? 'Compra por volumen' : categoryId === 'segunda-mano' ? 'Encuentra nuevas oportunidades' : 'Descubre el catálogo';
  return { eyebrow: 'BIENVENIDO A LA TIENDA', title: name, description: 'Explora las categorías, descubre productos y consulta directamente con este comercio.', action: 'Explorar catálogo', points: ['Productos seleccionados', 'Información del comercio', 'Atención directa'], symbol: '✦' };
}

export function CategoryStorefrontSections({ categoryId, storeName }: CategoryStorefrontSectionsProps) {
  const experience = resolveExperience(categoryId);
  return (
    <section className="category-experience max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8" aria-label={`Experiencia de ${storeName}`}>
      <div className="category-experience__panel">
        <div className="category-experience__symbol" aria-hidden="true">{experience.symbol}</div>
        <div className="category-experience__copy">
          <p className="category-experience__eyebrow">{experience.eyebrow}</p>
          <h2>{experience.title}</h2>
          <p className="category-experience__description">{experience.description}</p>
          <div className="category-experience__points">
            {experience.points.map((point) => <span key={point}>{point}</span>)}
          </div>
          <a href="#catalogo" className="category-experience__action">{experience.action} <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </section>
  );
}
