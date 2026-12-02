import type { StorefrontLayoutId } from '../types/catalog';

interface Props { categoryId?: string | null; storeName: string; layout?: StorefrontLayoutId; heroImageUrl?: string; onQuickSearch: (query: string) => void; }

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

export function CategoryStorefrontSections({ categoryId, storeName, layout = 'auto', heroImageUrl, onQuickSearch }: Props) {
  const resolved = layout === 'auto' ? categoryLayout(categoryId) : layout;
  const base = copy[resolved as Exclude<StorefrontLayoutId, 'auto'>] || copy['classic-store'];
  const data = { ...base, ...categoryCopy[categoryId || 'otros'] };
  return (
    <section data-storefront-layout={resolved} data-storefront-category={categoryId || "otros"} className={`category-storefront category-storefront--${resolved} category-storefront--category-${(categoryId || "otros").replace(/[^a-z0-9-]/g, "")} mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-8`} aria-label={`Experiencia comercial de ${storeName}`}>
      <div className="category-storefront__hero">
        {resolved === 'restaurant-menu' ? (
          <div className="relative isolate min-h-[340px] overflow-hidden rounded-[28px] border border-white/10 bg-[#17241d] text-white shadow-[0_24px_70px_-30px_rgba(0,0,0,0.65)] sm:min-h-[390px]">
            <img
              src={heroImageUrl || 'https://eccdn.com.au/images/44D39AE4-482D-4C28-A98B-735EE9B78208/44D39AE4-482D-4C28-A98B-735EE9B78208_image_4_1779348821164.jpg'}
              alt={'Especialidades de ' + storeName}
              loading="eager"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#101a14]/95 via-[#101a14]/80 to-[#101a14]/25" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#101a14]/55 via-transparent to-transparent" />
            <div className="relative z-10 grid min-h-[340px] grid-cols-1 items-center gap-8 px-5 py-8 sm:min-h-[390px] sm:px-9 sm:py-10 lg:grid-cols-[1.15fr_.85fr] lg:px-12">
              <div className="max-w-2xl space-y-5">
                <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-emerald-200 sm:text-xs">{data.eyebrow}</p>
                <h2 className="max-w-xl text-3xl font-bold leading-[1.06] tracking-tight text-white sm:text-4xl lg:text-5xl">{data.title}</h2>
                <p className="max-w-xl text-sm leading-6 text-white/80 sm:text-base">{data.intro}</p>
                <div className="flex flex-wrap gap-2" aria-label={'Explorar el menú de ' + storeName}>
                  {data.chips.map((chip) => (
                    <button key={chip} type="button" onClick={() => onQuickSearch(chip)} className="min-h-10 rounded-full border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-emerald-200">{chip}</button>
                  ))}
                </div>
                <a href="#catalogo" className="inline-flex min-h-12 items-center gap-3 rounded-full bg-emerald-400 px-6 py-3 text-sm font-bold text-[#102017] shadow-lg transition hover:bg-emerald-300">
                  {data.action}<span aria-hidden="true">→</span>
                </a>
              </div>
              <div className="grid grid-cols-2 gap-3 self-end lg:self-center">
                <div className="rounded-2xl border border-white/15 bg-black/25 p-4 backdrop-blur-md sm:p-5">
                  <span className="text-2xl sm:text-3xl" aria-hidden="true">🍔</span>
                  <p className="mt-3 text-sm font-bold text-white">Favoritos de la casa</p>
                  <p className="mt-1 text-xs leading-5 text-white/70">Hamburguesas y platos preparados al momento</p>
                </div>
                <div className="rounded-2xl border border-white/15 bg-black/25 p-4 backdrop-blur-md sm:p-5">
                  <span className="text-2xl sm:text-3xl" aria-hidden="true">🍕</span>
                  <p className="mt-3 text-sm font-bold text-white">Arma tu pedido</p>
                  <p className="mt-1 text-xs leading-5 text-white/70">Elige tamaños y agrega tus extras favoritos</p>
                </div>
                <div className="col-span-2 flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-md">
                  <span className="text-xl" aria-hidden="true">🛵</span>
                  <div><p className="text-xs font-bold text-white">Entrega o retiro</p><p className="text-[11px] text-white/70">Selecciona cómo quieres recibir tu pedido al finalizar</p></div>
                </div>
              </div>
            </div>
          </div>
        ) : resolved === 'grocery-market' ? (
          <div className="relative isolate min-h-[300px] overflow-hidden rounded-[26px] border border-emerald-900/10 bg-[#123d2b] text-white shadow-[0_22px_60px_-32px_rgba(6,45,28,0.65)] sm:min-h-[350px]">
            <img
              src={heroImageUrl || 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=1800&q=85'}
              alt={'Productos frescos y departamentos de ' + storeName}
              loading="eager"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#092c1c]/95 via-[#0d3925]/82 to-[#0d3925]/15" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#092c1c]/45 via-transparent to-transparent" />
            <div className="relative z-10 grid min-h-[300px] items-center gap-7 px-5 py-8 sm:min-h-[350px] sm:px-9 lg:grid-cols-[1.2fr_.8fr] lg:px-12">
              <div className="max-w-2xl space-y-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-200 sm:text-xs">{data.eyebrow}</p>
                <h2 className="max-w-xl text-3xl font-bold leading-[1.05] tracking-tight text-white sm:text-4xl lg:text-5xl">{data.title}</h2>
                <p className="max-w-xl text-sm leading-6 text-white/85 sm:text-base">{data.intro}</p>
                <div className="flex flex-wrap gap-2" aria-label={'Departamentos de ' + storeName}>
                  {data.chips.map((chip) => (
                    <button key={chip} type="button" onClick={() => onQuickSearch(chip)} className="min-h-9 rounded-full border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-emerald-200">{chip}</button>
                  ))}
                </div>
                <a href="#catalogo" className="inline-flex min-h-11 items-center gap-3 rounded-full bg-lime-300 px-5 py-3 text-sm font-bold text-[#123522] shadow-lg transition hover:bg-lime-200">
                  {data.action}<span aria-hidden="true">→</span>
                </a>
              </div>
              <div className="grid grid-cols-2 gap-3 self-end lg:self-center">
                <div className="rounded-2xl border border-white/15 bg-black/25 p-4 backdrop-blur-md">
                  <span className="text-2xl" aria-hidden="true">🥬</span>
                  <p className="mt-2 text-sm font-bold text-white">Frescos del día</p>
                  <p className="mt-1 text-xs leading-5 text-white/75">Frutas, verduras y productos seleccionados</p>
                </div>
                <div className="rounded-2xl border border-white/15 bg-black/25 p-4 backdrop-blur-md">
                  <span className="text-2xl" aria-hidden="true">🏷️</span>
                  <p className="mt-2 text-sm font-bold text-white">Ofertas y ahorro</p>
                  <p className="mt-1 text-xs leading-5 text-white/75">Promociones visibles en cada producto</p>
                </div>
                <div className="col-span-2 flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-md">
                  <span className="text-xl" aria-hidden="true">🚚</span>
                  <div><p className="text-xs font-bold text-white">Entrega o retiro en tienda</p><p className="text-[11px] text-white/75">Elige la modalidad disponible al finalizar tu compra</p></div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="category-storefront__copy">
              <p className="category-storefront__eyebrow">{data.eyebrow}</p>
              <h2>{data.title}</h2>
              <p className="category-storefront__intro">{data.intro}</p>
              <div className="category-storefront__chips" aria-label={'Explorar secciones de ' + storeName}>{data.chips.map((chip) => <button key={chip} type="button" onClick={() => onQuickSearch(chip)} aria-label={'Buscar ' + chip}>{chip}</button>)}</div>
              <a href="#catalogo" className="category-storefront__action">{data.action}<span aria-hidden="true"> →</span></a>
            </div>
            <div className="category-storefront__symbol" aria-hidden="true">{data.symbol}</div>
          </>
        )}
      </div>
      <div className="category-storefront__trust"><span>{storeName}</span><span>Atención directa del comercio</span><span>Inventario y disponibilidad actualizados</span></div>
    </section>
  );
}
