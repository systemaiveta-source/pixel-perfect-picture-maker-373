import { CalendarDays, ClipboardList, Package, ShoppingBag } from 'lucide-react';
import { STORE_CATEGORIES } from '../data/storeCategories';
import { getCategoryExperience } from '../data/categoryExperiences';

type Props = {
  categoryId: string;
  storeName: string;
  productCount: number;
  activeOrders: number;
  onOpenProducts: () => void;
  onOpenOrders: () => void;
};

type WorkspaceCopy = { title: string; intro: string; inventory: string; operations: string; action: string; accent: string };

const workspaceCopy: Record<string, WorkspaceCopy> = {
  restaurante: { title: 'Centro de operaciones del restaurante', intro: 'Administra tu menú, las preparaciones de cocina y las comandas de tus clientes.', inventory: 'Platos y bebidas del menú', operations: 'Pedidos y comandas', action: 'Administrar menú', accent: 'from-orange-950 to-rose-900' },
  supermercado: { title: 'Centro de operaciones del supermercado', intro: 'Administra departamentos, catálogo, precios por unidad o peso, ofertas, existencias y reposición. Revisa los pedidos y prepara cada compra para entrega o retiro.', inventory: 'Productos y departamentos', operations: 'Compras y pedidos recibidos', action: 'Administrar supermercado', accent: 'from-emerald-950 to-teal-800' },
  tienda: { title: 'Panel de tienda y variedades', intro: 'Controla tu catálogo, colecciones, precios y disponibilidad de artículos.', inventory: 'Artículos del catálogo', operations: 'Pedidos de la tienda', action: 'Gestionar catálogo', accent: 'from-slate-900 to-indigo-900' },
  farmacia: { title: 'Gestión de farmacia', intro: 'Organiza medicamentos y productos de salud con presentación, concentración y condiciones de venta.', inventory: 'Medicamentos y productos', operations: 'Solicitudes de clientes', action: 'Gestionar productos', accent: 'from-cyan-950 to-blue-900' },
  ropa: { title: 'Administración de moda y accesorios', intro: 'Gestiona colecciones, tallas, colores, marcas y disponibilidad de prendas.', inventory: 'Prendas y accesorios', operations: 'Pedidos de moda', action: 'Gestionar colecciones', accent: 'from-fuchsia-950 to-purple-900' },
  tecnologia: { title: 'Centro de tecnología y electrónica', intro: 'Administra equipos, modelos, especificaciones técnicas y garantías.', inventory: 'Equipos y accesorios', operations: 'Pedidos de tecnología', action: 'Gestionar equipos', accent: 'from-blue-950 to-slate-900' },
  belleza: { title: 'Administración de belleza y cuidado personal', intro: 'Organiza líneas de cuidado, tonos, tipos de piel y presentaciones.', inventory: 'Productos de belleza', operations: 'Pedidos de clientes', action: 'Gestionar líneas', accent: 'from-pink-950 to-rose-900' },
  hogar: { title: 'Estudio de hogar y decoración', intro: 'Presenta muebles y artículos por ambiente, dimensiones, materiales y acabados.', inventory: 'Muebles y decoración', operations: 'Solicitudes y pedidos', action: 'Gestionar ambientes', accent: 'from-amber-950 to-stone-800' },
  libreria: { title: 'Administración de librería y papelería', intro: 'Organiza libros, editoriales, autores, formatos y suministros de oficina.', inventory: 'Libros y artículos', operations: 'Pedidos de librería', action: 'Gestionar secciones', accent: 'from-indigo-950 to-blue-900' },
  ferreteria: { title: 'Centro de ferretería y materiales', intro: 'Controla herramientas, materiales, medidas, calibres y unidades de despacho.', inventory: 'Herramientas y materiales', operations: 'Pedidos de materiales', action: 'Gestionar departamentos', accent: 'from-yellow-950 to-orange-900' },
  mascotas: { title: 'Administración veterinaria y mascotas', intro: 'Organiza productos por especie, presentaciones y servicios para animales.', inventory: 'Productos y servicios', operations: 'Solicitudes de atención', action: 'Gestionar servicios', accent: 'from-lime-950 to-emerald-900' },
  vehiculos: { title: 'Concesionario y venta de vehículos', intro: 'Publica vehículos con marca, modelo, año, kilometraje, transmisión, combustible y condición. Gestiona consultas y visitas de interesados.', inventory: 'Vehículos publicados', operations: 'Consultas y pruebas de manejo', action: 'Gestionar inventario de vehículos', accent: 'from-slate-950 to-cyan-900' },
  automotriz: { title: 'Centro de repuestos automotrices', intro: 'Administra repuestos por marca, modelo, año, compatibilidad y número de parte.', inventory: 'Repuestos y accesorios', operations: 'Consultas de compatibilidad', action: 'Gestionar repuestos', accent: 'from-zinc-950 to-red-950' },
  servicios: { title: 'Oficina de servicios profesionales', intro: 'Publica servicios con modalidad, duración, requisitos y cobertura de atención.', inventory: 'Servicios profesionales', operations: 'Solicitudes de servicio', action: 'Gestionar servicios', accent: 'from-violet-950 to-indigo-900' },
  panaderia: { title: 'Administración de panadería y pastelería', intro: 'Organiza panes, postres, tamaños, personalizaciones y tiempos de preparación.', inventory: 'Panes y repostería', operations: 'Pedidos y encargos', action: 'Gestionar productos', accent: 'from-orange-950 to-amber-800' },
  carniceria: { title: 'Gestión de carnicería y pescadería', intro: 'Controla cortes, procedencia, preparación y unidades de venta de productos frescos.', inventory: 'Cortes y productos frescos', operations: 'Pedidos de mostrador', action: 'Gestionar cortes', accent: 'from-red-950 to-rose-900' },
  'frutas-verduras': { title: 'Mercado de frutas y verduras', intro: 'Organiza productos de temporada por procedencia, calidad, madurez y unidad de venta.', inventory: 'Productos frescos', operations: 'Pedidos de productos frescos', action: 'Gestionar cosecha', accent: 'from-green-950 to-lime-900' },
  bebidas: { title: 'Administración de bebidas', intro: 'Gestiona marcas, sabores, volúmenes y presentaciones por unidad o paquete.', inventory: 'Bebidas y presentaciones', operations: 'Pedidos de bebidas', action: 'Gestionar bebidas', accent: 'from-sky-950 to-cyan-900' },
  joyeria: { title: 'Gestión de joyería y relojería', intro: 'Presenta piezas por material, pureza, talla, colección y garantía.', inventory: 'Joyas y relojes', operations: 'Consultas y pedidos', action: 'Gestionar colecciones', accent: 'from-yellow-950 to-amber-800' },
  deportes: { title: 'Administración deportiva y fitness', intro: 'Organiza equipamiento por disciplina, marca, talla y especificaciones.', inventory: 'Equipos deportivos', operations: 'Pedidos deportivos', action: 'Gestionar disciplinas', accent: 'from-emerald-950 to-green-900' },
  jugueteria: { title: 'Gestión de juguetería y bebés', intro: 'Administra juguetes por edad recomendada, materiales, medidas y seguridad.', inventory: 'Juguetes y artículos infantiles', operations: 'Pedidos infantiles', action: 'Gestionar categorías', accent: 'from-purple-950 to-pink-900' },
  floreria: { title: 'Estudio floral y regalos', intro: 'Organiza arreglos por ocasión, flores, tamaños y tiempos de preparación.', inventory: 'Arreglos y regalos', operations: 'Encargos y entregas', action: 'Gestionar ocasiones', accent: 'from-rose-950 to-pink-900' },
  viajes: { title: 'Centro de viajes y experiencias', intro: 'Diseña y publica paquetes turísticos, destinos, fechas de salida, duración y servicios incluidos.', inventory: 'Destinos y paquetes turísticos', operations: 'Consultas y solicitudes de viaje', action: 'Gestionar paquetes', accent: 'from-sky-950 to-cyan-800' },
  hoteles: { title: 'Administración de hotel y hospedaje', intro: 'Presenta habitaciones, capacidad, amenidades, horarios y disponibilidad.', inventory: 'Habitaciones y servicios', operations: 'Solicitudes de reserva', action: 'Gestionar habitaciones', accent: 'from-sky-950 to-indigo-900' },
  transporte: { title: 'Centro de transporte y mensajería', intro: 'Administra rutas, origen, destino, horarios y capacidad de carga o pasajeros.', inventory: 'Rutas y servicios', operations: 'Solicitudes de transporte', action: 'Gestionar rutas', accent: 'from-slate-950 to-cyan-900' },
  educacion: { title: 'Administración académica y cursos', intro: 'Organiza programas por nivel, duración, modalidad y certificación.', inventory: 'Cursos y programas', operations: 'Solicitudes de inscripción', action: 'Gestionar programas', accent: 'from-blue-950 to-violet-900' },
  inmobiliaria: { title: 'Centro de gestión inmobiliaria', intro: 'Publica propiedades para venta o alquiler y administra sus características y consultas.', inventory: 'Propiedades en cartera', operations: 'Consultas de interesados', action: 'Gestionar propiedades', accent: 'from-stone-950 to-amber-900' },
  agropecuario: { title: 'Administración agropecuaria', intro: 'Organiza insumos y productos por cultivo, especie, fabricante y ficha técnica.', inventory: 'Insumos y productos agrícolas', operations: 'Pedidos agropecuarios', action: 'Gestionar suministros', accent: 'from-green-950 to-lime-900' },
  industrial: { title: 'Gestión de suministros industriales', intro: 'Controla equipos y suministros por fabricante, modelo y especificaciones técnicas.', inventory: 'Equipos y suministros', operations: 'Solicitudes de cotización', action: 'Gestionar suministros', accent: 'from-zinc-950 to-slate-800' },
  imprenta: { title: 'Administración de imprenta y publicidad', intro: 'Gestiona trabajos por material, dimensiones, acabados y tiempos de entrega.', inventory: 'Productos y trabajos impresos', operations: 'Solicitudes de impresión', action: 'Gestionar trabajos', accent: 'from-indigo-950 to-fuchsia-900' },
  fotografia: { title: 'Estudio de fotografía y video', intro: 'Organiza paquetes, duración de cobertura, entregables y plazos de producción.', inventory: 'Paquetes y servicios', operations: 'Solicitudes de sesiones', action: 'Gestionar paquetes', accent: 'from-slate-950 to-purple-900' },
  talleres: { title: 'Centro de servicio técnico y talleres', intro: 'Administra diagnósticos, reparaciones, equipos atendidos, tiempos y garantías.', inventory: 'Servicios y repuestos', operations: 'Órdenes de servicio', action: 'Gestionar servicios', accent: 'from-orange-950 to-zinc-900' },
  construccion: { title: 'Oficina de arquitectura y construcción', intro: 'Presenta especialidades y proyectos con área, materiales, alcance y plazos.', inventory: 'Servicios y proyectos', operations: 'Solicitudes de proyectos', action: 'Gestionar proyectos', accent: 'from-stone-950 to-orange-900' },
  clinicas: { title: 'Administración de clínica y consultorio', intro: 'Organiza especialidades, profesionales, servicios y modalidades de atención.', inventory: 'Servicios y especialidades', operations: 'Solicitudes de citas', action: 'Gestionar servicios', accent: 'from-teal-950 to-cyan-900' },
  opticas: { title: 'Administración de óptica', intro: 'Gestiona monturas, tipos de lentes, graduaciones, marcas y accesorios visuales.', inventory: 'Lentes y monturas', operations: 'Consultas de clientes', action: 'Gestionar colecciones', accent: 'from-cyan-950 to-blue-900' },
  lavanderia: { title: 'Centro de lavandería y limpieza', intro: 'Organiza servicios por tipo de limpieza, unidad de cobro, entrega y cobertura.', inventory: 'Servicios de limpieza', operations: 'Solicitudes de retiro y entrega', action: 'Gestionar servicios', accent: 'from-sky-950 to-teal-900' },
  eventos: { title: 'Administración de eventos y entretenimiento', intro: 'Gestiona paquetes por capacidad, duración, servicios incluidos y fechas disponibles.', inventory: 'Paquetes y experiencias', operations: 'Solicitudes de eventos', action: 'Gestionar paquetes', accent: 'from-fuchsia-950 to-violet-900' },
  artesanias: { title: 'Taller de artesanías y productos locales', intro: 'Presenta piezas por artesano, técnica, materiales y medidas.', inventory: 'Piezas artesanales', operations: 'Pedidos personalizados', action: 'Gestionar colecciones', accent: 'from-amber-950 to-orange-900' },
  'segunda-mano': { title: 'Mercado de segunda mano', intro: 'Publica artículos usados con estado real, antigüedad, detalles y condiciones.', inventory: 'Artículos usados', operations: 'Consultas y ofertas', action: 'Gestionar publicaciones', accent: 'from-stone-950 to-emerald-900' },
  mayorista: { title: 'Centro mayorista y distribución', intro: 'Administra lotes, pedidos mínimos, presentaciones y precios por volumen.', inventory: 'Productos por volumen', operations: 'Solicitudes mayoristas', action: 'Gestionar listas de precio', accent: 'from-blue-950 to-slate-800' },
  otros: { title: 'Administración de comercio', intro: 'Organiza la oferta y la atención de tu negocio.', inventory: 'Artículos y servicios', operations: 'Solicitudes y pedidos', action: 'Gestionar oferta', accent: 'from-slate-900 to-emerald-900' },
};

export function CategoryWorkspace({ categoryId, storeName, productCount, activeOrders, onOpenProducts, onOpenOrders }: Props) {
  const category = STORE_CATEGORIES.find((item) => item.id === categoryId) || STORE_CATEGORIES[STORE_CATEGORIES.length - 1];
  const experience = getCategoryExperience(category.id);
  const workspace = workspaceCopy[category.id] || workspaceCopy.otros;
  const fields = experience.fields.slice(0, 4);
  return (
    <section data-category-workspace={category.id} className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm">
      <div className={`flex flex-col gap-4 bg-gradient-to-br ${workspace.accent} p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs">{category.emoji} {category.label}</span>
            <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/65">Panel especializado</span>
          </div>
          <h2 className="mt-3 text-xl font-semibold">{workspace.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-white/75">{workspace.intro}</p>
          <p className="mt-3 text-xs text-white/65">{storeName}</p>
        </div>
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-3xl" aria-hidden="true">{category.emoji}</div>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
        <button type="button" onClick={onOpenProducts} className="rounded-xl border border-black/10 p-4 text-left transition-colors hover:border-emerald-700/40 hover:bg-emerald-50/50">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-600">{workspace.inventory}</span><Package className="h-4 w-4 text-emerald-800" /></div>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{productCount}</p>
          <span className="mt-2 inline-flex text-xs font-semibold text-emerald-800">{workspace.action} →</span>
        </button>
        <button type="button" onClick={onOpenOrders} className="rounded-xl border border-black/10 p-4 text-left transition-colors hover:border-emerald-700/40 hover:bg-emerald-50/50">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-slate-600">{workspace.operations}</span><ShoppingBag className="h-4 w-4 text-emerald-800" /></div>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{activeOrders}</p>
          <span className="mt-2 inline-flex text-xs font-semibold text-emerald-800">Ver actividad →</span>
        </button>
      </div>
      <div className="px-4 pb-5 sm:px-5">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700"><ClipboardList className="h-4 w-4" /> Datos propios de esta categoría</div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {fields.map((field) => (
            <div key={field.key} className="rounded-lg bg-slate-50 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{field.label}</p>
              <p className="mt-1 line-clamp-2 text-xs text-slate-700">{field.placeholder}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500"><CalendarDays className="h-3.5 w-3.5" /> La ficha y el escaparate usan los campos de {experience.collectionLabel.toLocaleLowerCase()} de este negocio.</div>
      </div>
    </section>
  );
}
