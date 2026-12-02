import type { StorefrontLayoutId } from '../types/catalog';

interface Props { categoryId?: string | null; storeName: string; layout?: StorefrontLayoutId; }

const categoryLayout = (id?: string | null): StorefrontLayoutId => {
  if (id === 'restaurante' || id === 'panaderia') return 'restaurant-menu';
  if (['supermercado','frutas-verduras','carniceria','bebidas','agropecuario'].includes(id || '')) return 'grocery-market';
  if (id === 'inmobiliaria') return 'property-portal';
  if (id === 'vehiculos') return 'vehicle-market';
  if (id === 'viajes') return 'travel-booking';
  if (id === 'hoteles') return 'hotel-booking';
  if (['ropa','joyeria','belleza','fotografia'].includes(id || '')) return 'fashion-editorial';
  if (['servicios','clinicas','talleres','educacion','eventos','transporte','lavanderia','opticas','construccion'].includes(id || '')) return 'service-booking';
  return 'classic-store';
};

const copy: Record<Exclude<StorefrontLayoutId, 'auto'>, { eyebrow: string; title: string; intro: string; action: string; chips: string[]; symbol: string; }> = {
  'grocery-market': { eyebrow:'MERCADO EN LÍNEA · FRESCO Y LOCAL', title:'Todo fresco, directo a tu hogar', intro:'Explora frutas, verduras, carnes y productos por sección. Elige tus productos y prepara tu compra.', action:'Comprar productos frescos', chips:['Frutas','Verduras','Hortalizas','Productos de temporada'], symbol:'🥬' },
  'restaurant-menu': { eyebrow:'MENÚ DIGITAL · PEDIDOS DIRECTOS', title:'Sabores preparados para ti', intro:'Descubre el menú, revisa especialidades y adicionales y arma tu pedido para recoger o recibir.', action:'Explorar el menú', chips:['Entradas','Platos fuertes','Bebidas','Postres'], symbol:'🍽️' },
  'property-portal': { eyebrow:'PORTAL INMOBILIARIO', title:'Encuentra tu próximo espacio', intro:'Explora casas, apartamentos, terrenos y locales en venta o alquiler. Revisa fotografías y características de cada propiedad.', action:'Explorar propiedades', chips:['Comprar','Alquilar','Casas','Apartamentos','Terrenos'], symbol:'🏡' },
  'vehicle-market': { eyebrow:'INVENTARIO DE VEHÍCULOS', title:'Encuentra el vehículo que buscas', intro:'Compara marcas, modelos, años, kilometraje y condiciones. Consulta disponibilidad y coordina una visita o prueba.', action:'Ver vehículos disponibles', chips:['Autos','SUV','Camionetas','Motos','Comerciales'], symbol:'🚘' },
  'travel-booking': { eyebrow:'AGENCIA DE VIAJES · DESTINOS Y PAQUETES', title:'Tu próxima aventura comienza aquí', intro:'Descubre destinos, compara paquetes, consulta fechas de salida y conoce qué incluye cada experiencia.', action:'Descubrir viajes', chips:['Playa','Aventura','Internacional','Escapadas'], symbol:'✈️' },
  'hotel-booking': { eyebrow:'HOSPEDAJE · HABITACIONES Y ESTADÍAS', title:'Encuentra dónde hospedarte', intro:'Conoce las habitaciones, compara comodidades y consulta disponibilidad para tus fechas de viaje.', action:'Ver habitaciones', chips:['Habitaciones','Suites','Familiares','Servicios'], symbol:'🏨' },
  'fashion-editorial': { eyebrow:'COLECCIÓN · ESTILO Y NOVEDADES', title:'Una selección hecha para ti', intro:'Descubre colecciones, novedades y piezas destacadas. Explora por estilo y encuentra tu próxima elección.', action:'Ver colección', chips:['Novedades','Colecciones','Destacados','Accesorios'], symbol:'✦' },
  'service-booking': { eyebrow:'SERVICIOS · ATENCIÓN PERSONALIZADA', title:'Soluciones y atención a tu medida', intro:'Conoce las especialidades, revisa los detalles de cada servicio y solicita información o una cita.', action:'Explorar servicios', chips:['Especialidades','Servicios','Paquetes','Citas'], symbol:'✳' },
  'classic-store': { eyebrow:'TIENDA EN LÍNEA', title:'Descubre nuestros productos', intro:'Explora las secciones y encuentra lo que necesitas con atención directa del comercio.', action:'Explorar tienda', chips:['Novedades','Destacados','Categorías'], symbol:'✦' },
};

export function CategoryStorefrontSections({ categoryId, storeName, layout = 'auto' }: Props) {
  const resolved = layout === 'auto' ? categoryLayout(categoryId) : layout;
  const data = copy[resolved as Exclude<StorefrontLayoutId, 'auto'>] || copy['classic-store'];
  return (
    <section data-storefront-layout={resolved} data-storefront-category={categoryId || "otros"} className={`category-storefront category-storefront--${resolved} category-storefront--category-${(categoryId || "otros").replace(/[^a-z0-9-]/g, "")} mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8`} aria-label={`Experiencia comercial de ${storeName}`}>
      <div className="category-storefront__hero">
        <div className="category-storefront__copy">
          <p className="category-storefront__eyebrow">{data.eyebrow}</p>
          <h2>{data.title}</h2>
          <p className="category-storefront__intro">{data.intro}</p>
          <div className="category-storefront__chips">{data.chips.map((chip) => <span key={chip}>{chip}</span>)}</div>
          <a href="#catalogo" className="category-storefront__action">{data.action}<span aria-hidden="true"> →</span></a>
        </div>
        <div className="category-storefront__symbol" aria-hidden="true">{data.symbol}</div>
      </div>
      <div className="category-storefront__trust"><span>{storeName}</span><span>Atención directa del comercio</span><span>Inventario y disponibilidad actualizados</span></div>
    </section>
  );
}
