import type { StorefrontLayoutId } from '../types/catalog';
import { StorefrontHeroSlideshow } from './StorefrontHeroSlideshow';
import { normalizeHeroSlides, normalizeHeroTransition } from '../utils/heroSlideshow';

interface Props { categoryId?: string | null; storeName: string; layout?: StorefrontLayoutId; heroImageUrl?: string; heroDesign?: import('../types/catalog').HeroDesignConfig; onQuickSearch: (query: string) => void; }

const categoryLayout = (id?: string | null): StorefrontLayoutId => {
  if (id === 'restaurante' || id === 'panaderia') return 'restaurant-menu';
  if (id === 'tienda') return 'variety-store';
  if (['supermercado','frutas-verduras','carniceria','bebidas','agropecuario'].includes(id || '')) return 'grocery-market';
  if (id === 'inmobiliaria') return 'property-portal';
  if (id === 'vehiculos') return 'vehicle-market';
  if (id === 'renta-autos') return 'rental-car-booking';
  if (id === 'viajes') return 'travel-booking';
  if (id === 'hoteles') return 'hotel-booking';
  if (['ropa','joyeria','belleza','fotografia'].includes(id || '')) return 'fashion-editorial';
  if (['servicios','clinicas','talleres','educacion','eventos','transporte','lavanderia','opticas','construccion'].includes(id || '')) return 'service-booking';
  return 'classic-store';
};

const copy: Record<Exclude<StorefrontLayoutId, 'auto'>, { eyebrow: string; title: string; intro: string; action: string; chips: string[]; symbol: string; }> = {
  'grocery-market': { eyebrow:'MERCADO EN LÍNEA · FRESCO Y LOCAL', title:'Todo fresco, directo a tu hogar', intro:'Explora frutas, verduras, carnes y productos por sección. Elige tus productos y prepara tu compra.', action:'Comprar productos frescos', chips:['Frutas','Verduras','Hortalizas','Productos de temporada'], symbol:'🥬' },
  'restaurant-menu': { eyebrow:'MENÚ DIGITAL · PEDIDOS DIRECTOS', title:'Sabores preparados para ti', intro:'Descubre el menú, revisa especialidades y adicionales y arma tu pedido para recoger o recibir.', action:'Explorar el menú', chips:['Entradas','Platos fuertes','Bebidas','Postres'], symbol:'🍽️' },
  'variety-store': { eyebrow:'TIENDA · NOVEDADES Y SELECCIÓN', title:'Encuentra algo que te encante', intro:'Explora novedades, favoritos y promociones en un catálogo organizado para descubrir fácilmente cada producto.', action:'Descubrir productos', chips:['Recién llegados','Más vendidos','Ofertas','Colecciones'], symbol:'🏪' },
  'property-portal': { eyebrow:'PORTAL INMOBILIARIO', title:'Encuentra tu próximo espacio', intro:'Explora casas, apartamentos, terrenos y locales en venta o alquiler. Revisa fotografías y características de cada propiedad.', action:'Explorar propiedades', chips:['Comprar','Alquilar','Casas','Apartamentos','Terrenos'], symbol:'🏡' },
  'vehicle-market': { eyebrow:'INVENTARIO DE VEHÍCULOS', title:'Encuentra el vehículo que buscas', intro:'Compara marcas, modelos, años, kilometraje y condiciones. Consulta disponibilidad y coordina una visita o prueba.', action:'Ver vehículos disponibles', chips:['Autos','SUV','Camionetas','Motos','Comerciales'], symbol:'🚘' },
  'rental-car-booking': { eyebrow:'RENTA DE AUTOS · FLOTA Y RESERVAS', title:'El auto ideal para tu próximo viaje', intro:'Compara vehículos, tarifas por día, capacidad y cobertura. Consulta disponibilidad para las fechas de tu alquiler.', action:'Consultar autos disponibles', chips:['Económicos','SUV','Familiares','Automáticos'], symbol:'🚗' },
  'travel-booking': { eyebrow:'AGENCIA DE VIAJES · DESTINOS Y PAQUETES', title:'Tu próxima aventura comienza aquí', intro:'Descubre destinos, compara paquetes, consulta fechas de salida y conoce qué incluye cada experiencia.', action:'Descubrir viajes', chips:['Playa','Aventura','Internacional','Escapadas'], symbol:'✈️' },
  'hotel-booking': { eyebrow:'HOSPEDAJE · HABITACIONES Y ESTADÍAS', title:'Encuentra dónde hospedarte', intro:'Conoce las habitaciones, compara comodidades y consulta disponibilidad para tus fechas de viaje.', action:'Ver habitaciones', chips:['Habitaciones','Suites','Familiares','Servicios'], symbol:'🏨' },
  'fashion-editorial': { eyebrow:'COLECCIÓN · ESTILO Y NOVEDADES', title:'Una selección hecha para ti', intro:'Descubre colecciones, novedades y piezas destacadas. Explora por estilo y encuentra tu próxima elección.', action:'Ver colección', chips:['Novedades','Colecciones','Destacados','Accesorios'], symbol:'✦' },
  'service-booking': { eyebrow:'SERVICIOS · ATENCIÓN PERSONALIZADA', title:'Soluciones y atención a tu medida', intro:'Conoce las especialidades, revisa los detalles de cada servicio y solicita información o una cita.', action:'Explorar servicios', chips:['Especialidades','Servicios','Paquetes','Citas'], symbol:'✳' },
  'classic-store': { eyebrow:'TIENDA EN LÍNEA', title:'Descubre nuestros productos', intro:'Explora las secciones y encuentra lo que necesitas con atención directa del comercio.', action:'Explorar tienda', chips:['Novedades','Destacados','Categorías'], symbol:'✦' },
};


type CategoryCopy = Partial<{ eyebrow: string; title: string; intro: string; action: string; chips: string[]; symbol: string }>;
const categoryCopy: Record<string, CategoryCopy> = {
  restaurante:{eyebrow:'RESTAURANTE · MENÚ Y PEDIDOS EN LÍNEA',title:'Pide tus favoritos sin complicaciones',intro:'Explora combos, hamburguesas, pizzas, platos preparados, bebidas y postres. Personaliza tu pedido y elige entrega o retiro.',action:'Ver el menú',chips:['Combos','Hamburguesas','Pizzas','Bebidas'],symbol:'🍲'},
  supermercado:{eyebrow:'SUPERMERCADO EN LÍNEA · FRESCURA Y BUENOS PRECIOS',title:'Todo lo que tu hogar necesita, en una sola compra',intro:'Compra frutas, verduras, carnes, lácteos, abarrotes y productos del hogar. Revisa presentaciones, precios y disponibilidad; agrega cada artículo a tu carrito y elige entrega o retiro.',action:'Empezar mi compra',chips:['Frutas y verduras','Carnes','Lácteos','Abarrotes','Bebidas','Limpieza','Cuidado personal','Hogar'],symbol:'🛒'},
  tienda:{eyebrow:'TIENDA · NOVEDADES Y VARIEDADES',title:'Encuentra eso que estabas buscando',intro:'Descubre novedades, artículos destacados y productos organizados por categorías para encontrar todo fácilmente.',action:'Descubrir productos',chips:['Novedades','Más vendidos','Ofertas','Colecciones'],symbol:'🏪'},
  farmacia:{eyebrow:'FARMACIA · SALUD Y BIENESTAR',title:'Productos para cuidar de ti',intro:'Consulta presentaciones, concentraciones y disponibilidad. Revisa las indicaciones de venta y solicita orientación al establecimiento.',action:'Consultar productos',chips:['Medicamentos','Cuidado personal','Primeros auxilios','Bienestar'],symbol:'💊'},
  ropa:{eyebrow:'MODA · PRENDAS Y COLECCIONES',title:'Viste tu estilo, a tu manera',intro:'Explora prendas por colección, talla y color. Encuentra combinaciones para cada ocasión y consulta las opciones disponibles.',action:'Ver colección',chips:['Novedades','Mujer','Hombre','Accesorios'],symbol:'👗'},
  tecnologia:{eyebrow:'TECNOLOGÍA · EQUIPOS Y ACCESORIOS',title:'Tecnología para trabajar, crear y disfrutar',intro:'Compara equipos por marca, modelo y especificaciones. Consulta garantía, disponibilidad y accesorios compatibles.',action:'Explorar tecnología',chips:['Celulares','Computación','Audio','Accesorios'],symbol:'📱'},
  belleza:{eyebrow:'BELLEZA · CUIDADO Y COSMÉTICA',title:'Tu rutina de cuidado empieza aquí',intro:'Encuentra productos por tipo de piel, cabello, tono y presentación. Descubre líneas de cuidado y novedades.',action:'Explorar productos',chips:['Maquillaje','Skincare','Cabello','Fragancias'],symbol:'💄'},
  hogar:{eyebrow:'HOGAR · MUEBLES Y DECORACIÓN',title:'Ideas para hacer tu espacio tuyo',intro:'Explora muebles, decoración y artículos funcionales. Consulta dimensiones, materiales y acabados antes de elegir.',action:'Renovar mi hogar',chips:['Sala','Dormitorio','Cocina','Decoración'],symbol:'🛋️'},
  libreria:{eyebrow:'LIBRERÍA · LECTURA Y PAPELERÍA',title:'Ideas, historias y herramientas para aprender',intro:'Busca libros por autor y editorial, y encuentra materiales escolares y de oficina organizados por secciones.',action:'Explorar librería',chips:['Libros','Escolar','Oficina','Arte'],symbol:'📚'},
  ferreteria:{eyebrow:'FERRETERÍA · HERRAMIENTAS Y MATERIALES',title:'Todo para construir y reparar',intro:'Encuentra herramientas, fijaciones, electricidad, plomería y materiales por departamento, medida y marca.',action:'Ver departamentos',chips:['Herramientas','Electricidad','Plomería','Construcción'],symbol:'🧰'},
  mascotas:{eyebrow:'MUNDO MASCOTA · PRODUCTOS Y CUIDADOS',title:'Todo para quienes son parte de tu familia',intro:'Explora alimentos, accesorios e higiene por especie y necesidad. Consulta también los servicios de atención disponibles.',action:'Cuidar a mi mascota',chips:['Perros','Gatos','Alimentos','Accesorios'],symbol:'🐾'},
  automotriz:{eyebrow:'AUTOPARTES · REPUESTOS Y COMPATIBILIDAD',title:'La pieza correcta para tu vehículo',intro:'Busca repuestos por marca, modelo, año y número de parte. Comprueba compatibilidad y condición antes de consultar.',action:'Buscar repuestos',chips:['Motor','Frenos','Suspensión','Accesorios'],symbol:'🔩'},
  vehiculos:{eyebrow:'CONCESIONARIO · INVENTARIO DISPONIBLE',title:'Tu próximo vehículo te está esperando',intro:'Compara vehículos por marca, año, kilometraje, transmisión y combustible. Solicita información o coordina una visita.',action:'Ver inventario',chips:['Sedanes','SUV','Camionetas','Motocicletas'],symbol:'🚘'},
  'renta-autos':{eyebrow:'RENTA DE AUTOS · FLOTA Y RESERVAS',title:'Muévete a tu ritmo, elige tu próximo auto',intro:'Explora autos disponibles, compara tarifas por día, transmisión, capacidad y requisitos. Consulta fechas y lugar de entrega.',action:'Ver autos para rentar',chips:['Económicos','SUV','Familiares','Automáticos'],symbol:'🚗'},
  servicios:{eyebrow:'SERVICIOS PROFESIONALES · SOLUCIONES',title:'Expertos listos para ayudarte',intro:'Conoce especialidades, modalidades de atención, cobertura y duración. Contacta al profesional para solicitar una propuesta.',action:'Ver servicios',chips:['Consultoría','Asesoría','A domicilio','En línea'],symbol:'🧑‍💼'},
  panaderia:{eyebrow:'PANADERÍA · HORNEADO DEL DÍA',title:'Recién hecho para compartir',intro:'Descubre panes, pasteles y repostería. Consulta tamaños, sabores y opciones de personalización para tus celebraciones.',action:'Ver productos horneados',chips:['Pan dulce','Pan salado','Pasteles','Repostería'],symbol:'🥐'},
  carniceria:{eyebrow:'CARNICERÍA · CORTES Y PRODUCTOS FRESCOS',title:'Calidad y frescura para tu mesa',intro:'Consulta cortes, procedencia y presentaciones por libra o kilogramo. Elige cómo deseas preparar cada producto.',action:'Ver cortes disponibles',chips:['Res','Cerdo','Pollo','Pescados'],symbol:'🥩'},
  'frutas-verduras':{eyebrow:'MERCADO DE FRESCOS · FRUTAS Y VERDURAS',title:'Del campo a tu cocina',intro:'Encuentra frutas, verduras y hortalizas de temporada. Consulta origen, unidad de venta y estado de madurez.',action:'Comprar frescos',chips:['Frutas','Verduras','Hortalizas','Temporada'],symbol:'🥑'},
  bebidas:{eyebrow:'BEBIDAS · SABORES Y PRESENTACIONES',title:'La bebida ideal para cada momento',intro:'Explora bebidas por tipo, marca, sabor y tamaño. Compara presentaciones individuales, paquetes y cajas.',action:'Explorar bebidas',chips:['Agua','Jugos','Gaseosas','Energéticas'],symbol:'🥤'},
  joyeria:{eyebrow:'JOYERÍA · PIEZAS Y COLECCIONES',title:'Detalles que cuentan historias',intro:'Descubre piezas por material, pureza y estilo. Consulta medidas, acabados y condiciones de garantía.',action:'Ver piezas',chips:['Anillos','Collares','Pulseras','Relojes'],symbol:'💍'},
  deportes:{eyebrow:'DEPORTES · EQUIPO Y RENDIMIENTO',title:'Prepárate para superar tus metas',intro:'Encuentra equipo y accesorios por disciplina, talla y características. Equípate para entrenar, competir o disfrutar.',action:'Explorar equipo',chips:['Fútbol','Fitness','Ciclismo','Outdoor'],symbol:'⚽'},
  jugueteria:{eyebrow:'JUGUETERÍA · JUEGO Y APRENDIZAJE',title:'Grandes momentos empiezan jugando',intro:'Explora juguetes por edad, etapa y tipo de juego. Consulta materiales, medidas y recomendaciones de seguridad.',action:'Descubrir juguetes',chips:['Primera infancia','Didácticos','Juegos','Aire libre'],symbol:'🧸'},
  floreria:{eyebrow:'FLORERÍA · FLORES Y DETALLES',title:'Regala un momento inolvidable',intro:'Elige arreglos por ocasión, tamaño y flores disponibles. Consulta personalización y tiempo de preparación.',action:'Elegir un arreglo',chips:['Cumpleaños','Aniversarios','Ramos','Regalos'],symbol:'💐'},
  hoteles:{eyebrow:'HOTEL · HABITACIONES Y ESTADÍAS',title:'Tu lugar para descansar y descubrir',intro:'Compara habitaciones por capacidad, camas y servicios. Consulta fechas, políticas y disponibilidad directamente con el hotel.',action:'Ver habitaciones',chips:['Estándar','Suites','Familiares','Servicios'],symbol:'🏨'},
  viajes:{eyebrow:'VIAJES · DESTINOS Y PAQUETES',title:'Hay un destino esperando por ti',intro:'Explora circuitos, escapadas y paquetes. Revisa duración, salidas, transporte y lo que incluye cada experiencia.',action:'Descubrir destinos',chips:['Playa','Aventura','Cultura','Internacional'],symbol:'✈️'},
  transporte:{eyebrow:'TRANSPORTE · RUTAS Y LOGÍSTICA',title:'Conectamos tu origen con tu destino',intro:'Consulta rutas, cobertura, capacidad y horarios para pasajeros, paquetes o carga. Solicita disponibilidad y tarifa.',action:'Consultar rutas',chips:['Pasajeros','Encomiendas','Carga','Mensajería'],symbol:'🚚'},
  educacion:{eyebrow:'EDUCACIÓN · CURSOS Y FORMACIÓN',title:'Aprende algo que te impulse',intro:'Encuentra cursos por área, nivel y modalidad. Consulta duración, requisitos y certificaciones disponibles.',action:'Explorar cursos',chips:['Idiomas','Tecnología','Negocios','Oficios'],symbol:'🎓'},
  inmobiliaria:{eyebrow:'INMOBILIARIA · VENTA Y ALQUILER',title:'El espacio indicado para tu próximo capítulo',intro:'Explora propiedades por ubicación, operación, tipo, área y características. Solicita información y coordina una visita.',action:'Buscar propiedades',chips:['Casas','Apartamentos','Terrenos','Locales'],symbol:'🏡'},
  agropecuario:{eyebrow:'AGROPECUARIA · CAMPO Y PRODUCCIÓN',title:'Soluciones para hacer crecer tu producción',intro:'Encuentra semillas, herramientas, alimentos e insumos por cultivo, especie y ficha técnica.',action:'Ver suministros',chips:['Semillas','Cultivos','Ganadería','Herramientas'],symbol:'🌱'},
  industrial:{eyebrow:'INDUSTRIA · EQUIPOS Y SUMINISTROS',title:'Componentes para operaciones que no se detienen',intro:'Consulta equipos y suministros por fabricante, modelo y especificación técnica. Solicita cotizaciones para tu operación.',action:'Ver catálogo industrial',chips:['Maquinaria','Seguridad','Eléctrico','Suministros'],symbol:'🏭'},
  imprenta:{eyebrow:'IMPRENTA · PRODUCCIÓN Y PUBLICIDAD',title:'Tus ideas, listas para imprimirse',intro:'Explora impresión, rotulación y material promocional. Define medidas, materiales, acabados y tiempos de entrega.',action:'Ver soluciones de impresión',chips:['Gran formato','Papelería','Vinil','Promocionales'],symbol:'🖨️'},
  fotografia:{eyebrow:'FOTOGRAFÍA · IMAGEN Y PRODUCCIÓN',title:'Historias que merecen quedarse',intro:'Conoce paquetes de fotografía y video, cobertura, entregables y tiempos de edición para cada ocasión.',action:'Ver paquetes',chips:['Eventos','Retrato','Producto','Video'],symbol:'📷'},
  talleres:{eyebrow:'TALLER · DIAGNÓSTICO Y REPARACIÓN',title:'Dale nueva vida a tus equipos',intro:'Consulta servicios por tipo de equipo, diagnóstico, tiempo estimado y garantía del trabajo.',action:'Ver servicios del taller',chips:['Mecánica','Electricidad','Mantenimiento','Repuestos'],symbol:'🔧'},
  construccion:{eyebrow:'CONSTRUCCIÓN · DISEÑO Y OBRA',title:'De la idea al proyecto terminado',intro:'Explora especialidades de diseño, remodelación y construcción. Consulta alcance, materiales, área y plazos estimados.',action:'Conocer especialidades',chips:['Diseño','Remodelación','Obra nueva','Acabados'],symbol:'🏗️'},
  clinicas:{eyebrow:'CLÍNICA · ESPECIALIDADES Y ATENCIÓN',title:'Atención profesional para tu bienestar',intro:'Conoce especialidades, profesionales y modalidades de consulta. Solicita información para coordinar una cita.',action:'Ver especialidades',chips:['Consulta','Diagnóstico','Especialidades','Citas'],symbol:'🩺'},
  opticas:{eyebrow:'ÓPTICA · SALUD VISUAL Y ESTILO',title:'Mira el mundo con claridad',intro:'Explora monturas, lentes y accesorios. Consulta tipos de lente, graduaciones y opciones de adaptación.',action:'Explorar óptica',chips:['Monturas','Lentes','Sol','Accesorios'],symbol:'👓'},
  lavanderia:{eyebrow:'LAVANDERÍA · CUIDADO TEXTIL',title:'Tu ropa limpia, cuidada y lista',intro:'Consulta lavado, planchado y limpieza por prenda o peso. Revisa tiempos y zonas de retiro y entrega.',action:'Ver servicios',chips:['Lavado','Planchado','Tintorería','A domicilio'],symbol:'🧺'},
  eventos:{eyebrow:'EVENTOS · EXPERIENCIAS Y CELEBRACIONES',title:'Hagamos que tu fecha sea especial',intro:'Explora paquetes y servicios por capacidad, duración y lo que incluyen. Consulta fechas y disponibilidad.',action:'Ver paquetes',chips:['Bodas','Cumpleaños','Corporativos','Entretenimiento'],symbol:'🎟️'},
  artesanias:{eyebrow:'ARTESANÍAS · HECHO A MANO',title:'Piezas únicas con identidad propia',intro:'Descubre creaciones por artesano, materiales y técnica. Cada pieza cuenta una historia y tiene detalles propios.',action:'Ver artesanías',chips:['Decoración','Textil','Madera','Regalos'],symbol:'🧵'},
  'segunda-mano':{eyebrow:'SEGUNDA MANO · OPORTUNIDADES',title:'Una nueva oportunidad para encontrar lo que buscas',intro:'Explora artículos usados por condición, antigüedad y detalles de uso. Revisa fotografías y consulta el estado real.',action:'Ver oportunidades',chips:['Como nuevos','Hogar','Tecnología','Moda'],symbol:'♻️'},
  mayorista:{eyebrow:'MAYORISTA · VENTA POR VOLUMEN',title:'Abastece tu negocio con mejores cantidades',intro:'Consulta mínimos de compra, lotes, presentaciones y precios por volumen. Solicita cotizaciones para distribución.',action:'Ver productos por volumen',chips:['Cajas','Lotes','Distribución','Precios especiales'],symbol:'📦'},
  otros:{eyebrow:'COMERCIO · PRODUCTOS Y SERVICIOS',title:'Descubre lo que este comercio tiene para ti',intro:'Explora la oferta del negocio, consulta detalles y contacta directamente para resolver tus dudas.',action:'Explorar oferta',chips:['Novedades','Destacados','Categorías'],symbol:'✨'}
};

export function CategoryStorefrontSections({ categoryId, storeName, layout = 'auto', heroImageUrl, heroDesign = {}, onQuickSearch }: Props) {
  const resolved = layout === 'auto' ? categoryLayout(categoryId) : layout;
  const base = copy[resolved as Exclude<StorefrontLayoutId, 'auto'>] || copy['classic-store'];
  const defaults = { ...base, ...categoryCopy[categoryId || 'otros'] };
  const data = {
    eyebrow: heroDesign.eyebrow ?? defaults.eyebrow,
    title: heroDesign.title ?? defaults.title,
    intro: heroDesign.description ?? defaults.intro,
    action: heroDesign.ctaLabel ?? defaults.action,
    chips: heroDesign.chips ?? defaults.chips,
  };
  const defaultCards = categoryId === 'tienda'
    ? [{ icon: '✨', title: 'Recién llegados', description: 'Descubre los productos que acaban de llegar a la tienda' }, { icon: '⭐', title: 'Favoritos de clientes', description: 'Una selección de artículos populares y recomendados' }, { icon: '🏷️', title: 'Ofertas especiales', description: 'Encuentra promociones y oportunidades de temporada' }]
    : resolved === 'restaurant-menu'
    ? [{ icon: '🍔', title: 'Favoritos de la casa', description: 'Hamburguesas y platos preparados al momento' }, { icon: '🍕', title: 'Arma tu pedido', description: 'Elige tamaños y agrega tus extras favoritos' }, { icon: '🛵', title: 'Entrega o retiro', description: 'Selecciona cómo quieres recibir tu pedido al finalizar' }]
    : resolved === 'grocery-market'
      ? [{ icon: '🥬', title: 'Frescos del día', description: 'Frutas, verduras y productos seleccionados' }, { icon: '🏷️', title: 'Ofertas y ahorro', description: 'Promociones visibles en cada producto' }, { icon: '🚚', title: 'Entrega o retiro', description: 'Elige la modalidad disponible al finalizar tu compra' }]
      : [{ icon: defaults.symbol, title: 'Productos destacados', description: 'Conoce las novedades y selecciones de este comercio' }, { icon: '✦', title: 'Atención personalizada', description: 'Resuelve tus dudas directamente con el negocio' }, { icon: '✓', title: 'Compra con confianza', description: 'Consulta disponibilidad y detalles de cada artículo' }];
  const cards = heroDesign.cards ?? defaultCards;
  const height = heroDesign.height === 'small' ? 250 : heroDesign.height === 'medium' ? 320 : heroDesign.height === 'full' ? 'min(78vh, 760px)' : resolved === 'restaurant-menu' ? 320 : 300;
  const radius = heroDesign.radius === 'small' ? 8 : heroDesign.radius === 'medium' ? 14 : heroDesign.radius === 'large' ? 22 : 0;
  // The merchant edits the original outer hero frame (the gap around the banner),
  // not a second border drawn inside the banner panel.
  const frameWidth = heroDesign.frameEnabled === false ? 0 : Math.min(40, Math.max(0, heroDesign.frameWidth ?? 4));
  const frameColor = heroDesign.frameColor || '#8B5E3C';
  const frameEndColor = heroDesign.frameEndColor || '#D6B38A';
  const frameStyle = heroDesign.frameStyle || 'gradient';
  const frameBackground = frameStyle === 'gradient'
    ? `linear-gradient(135deg, ${frameColor} 0%, ${frameEndColor} 48%, ${frameColor} 100%)`
    : frameColor;
  const width = heroDesign.width === 'standard' ? '960px' : heroDesign.width === 'full' ? '100%' : '1280px';
  const textAlign = heroDesign.alignment || 'left';
  const bannerImage = heroImageUrl || (resolved === 'restaurant-menu' ? 'https://eccdn.com.au/images/44D39AE4-482D-4C28-A98B-735EE9B78208/44D39AE4-482D-4C28-A98B-735EE9B78208_image_4_1779348821164.jpg' : resolved === 'grocery-market' ? 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1800&q=85' : '');
  const overlay = bannerImage ? Math.min(90, Math.max(0, heroDesign.overlay ?? 30)) : 0;
  const bannerTextColor = heroDesign.textColor || (bannerImage ? '#ffffff' : 'var(--ink)');
  const bannerBackgroundColor = heroDesign.backgroundColor || 'var(--surface)';
  const cardPosition = heroDesign.cardPosition || 'right';
  const imagePosition = heroDesign.imagePosition || 'center';
  const imageX = imagePosition === 'left' ? '25%' : imagePosition === 'right' ? '75%' : '50%';
  const imageY = imagePosition === 'top' ? '20%' : imagePosition === 'bottom' ? '80%' : '50%';
  return (
    <section data-storefront-layout={resolved} data-storefront-category={categoryId || "otros"} className={`category-storefront category-storefront--${resolved} category-storefront--category-${(categoryId || "otros").replace(/[^a-z0-9-]/g, "")} mx-auto w-full px-4 pb-8 sm:px-6 lg:px-8`} aria-label={`Experiencia comercial de ${storeName}`}>
      <div className="category-storefront__hero mx-auto w-full" style={{ maxWidth: width, padding: frameWidth, border: 0, borderRadius: radius, background: frameWidth > 0 ? frameBackground : 'transparent', boxSizing: 'border-box' }}>
        <div className="category-storefront__hero-panel relative isolate grid w-full min-w-0 max-w-full grid-cols-1 items-center gap-4 overflow-hidden border-0 p-3 sm:gap-5 sm:p-7 lg:grid-cols-[1.15fr_.85fr] lg:gap-8 lg:p-9" style={{ minHeight: height, border: 0, borderRadius: Math.max(0, radius - frameWidth), background: bannerBackgroundColor, color: bannerTextColor, textAlign, alignItems: heroDesign.verticalPosition === 'top' ? 'start' : heroDesign.verticalPosition === 'bottom' ? 'end' : 'center' }}>
          {bannerImage && (() => {
            const slides = (heroDesign.images?.length ? heroDesign.images : [bannerImage]).filter(Boolean).slice(0, 10);
            const transition = heroDesign.transition || 'fade';
            const interval = Math.max(3, Math.min(10, heroDesign.intervalSeconds || 5));
            const cycle = slides.length * interval;
            const slot = 100 / slides.length;
            const enter = (slot * 0.08).toFixed(3);
            const holdStart = (slot * 0.16).toFixed(3);
            const holdEnd = (slot * 0.84).toFixed(3);
            const leave = (slot * 0.92).toFixed(3);
            return slides.length > 1 ? <>
              <style>{`
                @keyframes hero-fade { 0%, ${enter}% { opacity: 0; } ${holdStart}%, ${holdEnd}% { opacity: 1; } ${leave}%, 100% { opacity: 0; } }
                @keyframes hero-slide { 0%, ${enter}% { opacity: 0; transform: translateX(5%); } ${holdStart}%, ${holdEnd}% { opacity: 1; transform: translateX(0); } ${leave}%, 100% { opacity: 0; transform: translateX(-3%); } }
                @keyframes hero-crossfade { 0%, ${enter}% { opacity: 0; } ${holdStart}%, ${holdEnd}% { opacity: 1; } ${leave}%, 100% { opacity: 0; } }
                @keyframes hero-zoom { 0%, ${enter}% { opacity: 0; transform: scale(1.06); } ${holdStart}%, ${holdEnd}% { opacity: 1; transform: scale(1); } ${leave}%, 100% { opacity: 0; transform: scale(.99); } }
              `}</style>
              {slides.map((src,index)=><img key={src+index} src={src} alt={index===0?`Imagen principal de ${storeName}`:`Imagen de portada ${index+1} de ${storeName}`} loading={index===0?'eager':'lazy'} className="absolute inset-0 h-full w-full object-cover" style={{objectPosition:`${imageX} ${imageY}`,filter:`brightness(${1-overlay/100})`,animationName:`hero-${transition}`,animationDuration:`${cycle}s`,animationDelay:`-${index*interval}s`,animationTimingFunction:'ease-in-out',animationIterationCount:'infinite'}} />)}
            </> : <img src={slides[0]} alt={`Imagen principal de ${storeName}`} loading="eager" className="absolute inset-0 h-full w-full object-cover" style={{objectPosition:`${imageX} ${imageY}`,filter:`brightness(${1-overlay/100})`}}/>;
          })()}
          {bannerImage && <div className="absolute inset-0" aria-hidden="true" style={{ background: `linear-gradient(90deg, rgba(0,0,0,${overlay / 100}) 0%, rgba(0,0,0,${overlay / 100 * .82}) 55%, rgba(0,0,0,${overlay / 100 * .22}) 100%)` }} />}
          <div className={`relative z-10 min-w-0 max-w-full space-y-3 sm:space-y-4 ${cardPosition === 'left' ? 'lg:col-start-2' : 'lg:col-start-1'}`}>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] opacity-85 sm:text-xs">{data.eyebrow}</p>
            <h2 className="max-w-2xl text-2xl font-bold leading-[1.08] tracking-tight break-words sm:text-4xl lg:text-5xl">{data.title}</h2>
            <p className="max-w-2xl text-sm leading-6 opacity-85 sm:text-base">{data.intro}</p>
            {heroDesign.showChips !== false && data.chips.length > 0 && <div className="flex flex-wrap gap-2" aria-label={`Secciones de ${storeName}`}>{data.chips.map((chip) => <button key={chip} type="button" onClick={() => onQuickSearch(chip)} style={{ borderColor: bannerImage ? 'rgba(255,255,255,.35)' : 'var(--hairline)', backgroundColor: bannerImage ? 'rgba(255,255,255,.12)' : 'var(--surface-muted)', color: bannerTextColor }} className="min-h-9 rounded-full border px-3.5 py-2 text-xs font-semibold backdrop-blur transition hover:opacity-85">{chip}</button>)}</div>}
            {heroDesign.showCta !== false && <a href="#catalogo" style={{ backgroundColor: heroDesign.accentColor || 'var(--accent)', color: 'var(--accent-ink)' }} className="inline-flex min-h-11 items-center gap-3 rounded-full px-5 py-3 text-sm font-bold shadow-sm transition hover:brightness-105">{data.action}<span aria-hidden="true">→</span></a>}
          </div>
          {heroDesign.showCards !== false && cards.length > 0 && <div className={`relative z-10 grid min-w-0 grid-cols-2 gap-2 self-stretch content-center sm:gap-3 ${cardPosition === 'left' ? 'lg:col-start-1 lg:row-start-1' : 'lg:col-start-2'}`}>
            {cards.slice(0, 4).map((card, index) => <div key={index} style={{ backgroundColor: heroDesign.cardBackgroundColor || (bannerImage ? 'rgba(0,0,0,.30)' : 'var(--surface-muted)'), borderColor: bannerImage ? 'rgba(255,255,255,.22)' : 'var(--hairline)', color: bannerTextColor }} className="min-w-0 rounded-xl border p-2.5 backdrop-blur-md sm:p-5">
              <span className="text-2xl sm:text-3xl" aria-hidden="true">{card.icon || '✦'}</span>
              <p className="mt-2 break-words text-xs font-bold sm:text-sm">{card.title}</p>
              <p className="mt-1 break-words text-[10px] leading-4 opacity-80 sm:text-xs sm:leading-5">{card.description}</p>
            </div>)}
          </div>}
        </div>
      </div>
      <div className="category-storefront__trust"><span>{storeName}</span><span>Atención directa del comercio</span><span>Inventario y disponibilidad actualizados</span></div>
    </section>
  );
}
