import { useEffect, useMemo, useState } from 'react';
import { Store, GraduationCap, ClipboardCheck, Users, Copy, CheckCircle2, ChevronRight, Search, Package, ShoppingBag, CreditCard, BarChart3, Share2, HelpCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { ClosersCRM } from './ClosersCRM';
import { STORE_CATEGORIES } from '../data/storeCategories';

type Tab = 'inicio' | 'academia' | 'asistente' | 'demo' | 'crm';
type Lesson = { title: string; body: string; practice: string };
type DemoProduct = { id: string; name: string; price: string; detail: string; published: boolean };
type Module = { title: string; summary: string; lessons: Lesson[]; quiz: string; answer: string };

const modules: Module[] = [
  { title: 'Conoce WhatsShop', summary: 'Qué resuelve la plataforma y cómo explicarla con claridad.', lessons: [
    { title: 'Qué es WhatsShop', body: 'WhatsShop permite que un comercio tenga una tienda digital, organice su catálogo y reciba pedidos por WhatsApp. El comercio administra su operación desde su propio panel.', practice: 'Explica en tus palabras cómo WhatsShop ayuda a un negocio a presentar sus productos y recibir pedidos.' },
    { title: 'La propuesta de valor', body: 'La oferta comercial destaca más de diez herramientas desde tan solo US$5 al mes, según el plan contratado. No se cobra comisión por cada venta.', practice: 'Presenta el beneficio principal en una explicación de 20 segundos, sin prometer ventas garantizadas.' },
    { title: 'Planes y límites', body: 'Los planes determinan beneficios y límites de publicación del catálogo. El inventario interno es independiente y puede crecer sin límite por el plan. No confundas productos guardados en inventario con publicaciones visibles.', practice: 'Explica la diferencia entre inventario y publicaciones del catálogo.' },
    { title: 'Hablar con transparencia', body: 'Verifica siempre el plan vigente antes de ofrecer una función. No prometas automatizaciones de WhatsApp Business API, ventas garantizadas ni funciones que no estén incluidas.', practice: 'Menciona dos promesas que nunca debes hacer a un comercio.' },
  ], quiz: '¿Qué limita el plan: el inventario interno o las publicaciones del catálogo?', answer: 'Las publicaciones del catálogo. El inventario interno es independiente.' },
  { title: 'Registro y creación de tienda', summary: 'Acompaña al comercio desde el primer acceso hasta su tienda creada.', lessons: [
    { title: 'Preparar el registro', body: 'Solicita al cliente que abra el enlace oficial de registro, use un correo al que tenga acceso y cree su propia contraseña. El cliente debe mantener el control de sus credenciales.', practice: 'Comparte el enlace de registro y confirma que el cliente puede abrir su correo.' },
    { title: 'Crear la cuenta', body: 'Guía al cliente en el formulario de registro. Si ya tiene cuenta, debe iniciar sesión en lugar de crear otra. Nunca pidas ni guardes su contraseña.', practice: 'Explica cómo distinguir entre registro de una cuenta nueva e inicio de sesión.' },
    { title: 'Crear la tienda', body: 'Ayuda a elegir el nombre comercial, categoría, ubicación y datos de contacto. Revisa la escritura y confirma la información antes de guardar.', practice: 'Usa la tienda de demostración para mostrar cómo se verá el negocio.' },
    { title: 'Completar el perfil', body: 'Recomienda agregar logo, descripción, horarios, ubicación y medios de contacto disponibles. La información debe ser real y autorizada por el propietario.', practice: 'Haz una lista de los datos que el cliente debe tener preparados.' },
  ], quiz: '¿Quién debe crear y conservar la contraseña de la cuenta?', answer: 'El propio cliente. El Closer guía, pero no solicita ni guarda credenciales.' },
  { title: 'Catálogo e inventario', summary: 'Enseña a registrar productos y publicarlos correctamente.', lessons: [
    { title: 'Diferencia entre inventario y catálogo', body: 'El inventario es la base interna de productos del comercio. Publicar un producto en el catálogo es una acción distinta y está sujeta a los límites y beneficios del plan.', practice: 'Explica por qué un producto puede existir en inventario sin estar publicado.' },
    { title: 'Crear y editar productos', body: 'Desde el inventario se puede registrar o editar la información del producto: nombre, descripción, categoría, precio, existencias y demás campos disponibles.', practice: 'Abre la demostración y practica editar el nombre, precio y descripción de un artículo.' },
    { title: 'Fotografías y publicaciones', body: 'Usa imágenes claras y propias o autorizadas. Revisa los beneficios del plan para conocer cuántas publicaciones e imágenes puede mostrar el comercio.', practice: 'Selecciona un producto de ejemplo y explica cómo se prepara para publicarlo.' },
    { title: 'Organizar categorías', body: 'Agrupa los productos con categorías comprensibles para que el cliente encuentre lo que busca. Adapta los nombres al rubro del negocio.', practice: 'Crea mentalmente tres categorías para la tienda que estás asesorando.' },
  ], quiz: '¿El inventario interno consume el límite de publicaciones del catálogo?', answer: 'No. El inventario es independiente; los límites aplican a las publicaciones del catálogo.' },
  { title: 'Pedidos, POS y ventas', summary: 'Acompaña al comercio en el flujo de atención y registro de ventas.', lessons: [
    { title: 'Recibir pedidos', body: 'El comprador explora el catálogo, agrega productos al carrito y envía el pedido al comercio por WhatsApp. El comercio confirma y coordina la atención.', practice: 'Recorre la tienda demo y explica el camino desde el catálogo hasta el pedido.' },
    { title: 'Punto de venta', body: 'El POS ayuda a registrar ventas del comercio desde su operación diaria. Enseña a localizar productos y revisar la información antes de ejecutar una factura.', practice: 'Describe cómo sería una venta atendida directamente en el local.' },
    { title: 'Comprobantes y control', body: 'Explica al cliente que debe revisar los datos y el resultado de cada operación antes de confirmarla. No afirmes que WhatsShop sustituye obligaciones fiscales específicas sin verificar la normativa aplicable.', practice: 'Enumera qué datos revisarías antes de cerrar una venta.' },
    { title: 'Atención al cliente', body: 'Recomienda confirmar disponibilidad, precio, entrega y forma de pago antes de finalizar el pedido. Mantén una comunicación clara y respetuosa.', practice: 'Simula una respuesta breve a un cliente que pregunta por la disponibilidad.' },
  ], quiz: '¿Qué debe confirmar el comercio antes de aceptar un pedido?', answer: 'Disponibilidad, precio, entrega y forma de pago.' },
  { title: 'Contabilidad y administración', summary: 'Conoce las herramientas de control y cómo orientar al comercio.', lessons: [
    { title: 'Registros y reportes', body: 'Las herramientas administrativas ayudan a organizar ventas, movimientos y reportes. La disponibilidad concreta puede depender de la configuración y del plan vigente.', practice: 'Explica al cliente por qué debe registrar sus operaciones de forma consistente.' },
    { title: 'Inventario y existencias', body: 'Recomienda mantener cantidades y precios actualizados para evitar ofrecer productos agotados o información incorrecta.', practice: 'Explica cómo un inventario actualizado mejora la atención.' },
    { title: 'Usuarios y permisos', body: 'Cuando existan usuarios o roles disponibles, el propietario debe asignar únicamente los permisos necesarios. No compartas cuentas administrativas.', practice: 'Describe qué acceso debería tener un cajero frente al propietario.' },
    { title: 'Privacidad y soporte', body: 'No solicites contraseñas, códigos de acceso, datos bancarios completos ni información privada que no sea necesaria. Si encuentras un error técnico, registra el caso y escálalo.', practice: 'Explica cómo reportarías un problema sin pedir la contraseña del cliente.' },
  ], quiz: '¿Qué debes hacer si el cliente reporta un error que no puedes resolver?', answer: 'Registrar los detalles y escalarlo por el canal de soporte, sin pedir credenciales.' },
  { title: 'Venta consultiva y cierre', summary: 'Convierte una conversación en una incorporación bien acompañada.', lessons: [
    { title: 'Descubrir la necesidad', body: 'Pregunta qué vende, cómo comparte hoy sus productos, cómo recibe pedidos y qué le cuesta más tiempo. Escucha antes de presentar funciones.', practice: 'Escribe tres preguntas abiertas para un comercio.' },
    { title: 'Demostrar con su categoría', body: 'Cambia la tienda de demostración al rubro del cliente y enseña ejemplos relevantes. Evita mostrar una tienda genérica si puedes adaptar la explicación.', practice: 'Haz una demostración de 60 segundos para una farmacia o restaurante.' },
    { title: 'Presentar la membresía', body: 'Enfoca la conversación en el valor de las herramientas desde US$5 al mes y explica el plan vigente, sus beneficios y límites sin ocultar condiciones.', practice: 'Presenta el plan adecuado sin prometer beneficios no incluidos.' },
    { title: 'Acompañar después del cierre', body: 'Guía al cliente hasta que pueda entrar, crear su tienda, registrar inventario y comprender cómo publicar y recibir pedidos. Registra el avance y los pendientes.', practice: 'Define los pasos de seguimiento para las primeras 48 horas.' },
  ], quiz: '¿Cuál es el objetivo después de vender una membresía?', answer: 'Acompañar al cliente para que complete correctamente el registro y ponga su tienda en funcionamiento.' },
];

const categoryExamples: Record<string, { intro: string; products: {name:string;price:string;detail:string}[]; groups: string[] }> = {
  farmacia: { intro:'Medicamentos, cuidado personal y productos de salud.', products:[{name:'Vitamina C',price:'C$180',detail:'Frasco · ejemplo'},{name:'Alcohol 70%',price:'C$65',detail:'Botella · ejemplo'},{name:'Jabón antibacterial',price:'C$48',detail:'Unidad · ejemplo'}], groups:['Medicamentos','Cuidado personal','Primeros auxilios'] },
  ferreteria: { intro:'Herramientas, materiales y suministros para construcción.', products:[{name:'Martillo',price:'C$250',detail:'Unidad · ejemplo'},{name:'Pintura blanca',price:'C$620',detail:'Galón · ejemplo'},{name:'Tornillos',price:'C$35',detail:'Paquete · ejemplo'}], groups:['Herramientas','Pinturas','Materiales'] },
  restaurante: { intro:'Menú de comidas, bebidas y complementos.', products:[{name:'Hamburguesa clásica',price:'C$190',detail:'Platillo · ejemplo'},{name:'Limonada',price:'C$55',detail:'Bebida · ejemplo'},{name:'Papas fritas',price:'C$75',detail:'Complemento · ejemplo'}], groups:['Comidas','Bebidas','Complementos'] },
  ropa: { intro:'Prendas, tallas, colores y colecciones.', products:[{name:'Camiseta básica',price:'C$280',detail:'Tallas S–XL · ejemplo'},{name:'Jeans',price:'C$650',detail:'Varios tamaños · ejemplo'},{name:'Vestido casual',price:'C$520',detail:'Varios colores · ejemplo'}], groups:['Camisas','Pantalones','Vestidos'] },
  supermercado: { intro:'Alimentos, bebidas y artículos de uso diario.', products:[{name:'Arroz',price:'C$42',detail:'Libra · ejemplo'},{name:'Aceite',price:'C$95',detail:'Botella · ejemplo'},{name:'Frijoles',price:'C$38',detail:'Libra · ejemplo'}], groups:['Granos básicos','Bebidas','Limpieza'] },
  belleza: { intro:'Maquillaje, cuidado de piel y cabello.', products:[{name:'Crema facial',price:'C$320',detail:'Unidad · ejemplo'},{name:'Shampoo',price:'C$180',detail:'Botella · ejemplo'},{name:'Labial',price:'C$150',detail:'Unidad · ejemplo'}], groups:['Maquillaje','Cabello','Cuidado de piel'] },
  tecnologia: { intro:'Accesorios, equipos y dispositivos electrónicos.', products:[{name:'Audífonos',price:'C$450',detail:'Unidad · ejemplo'},{name:'Cargador USB',price:'C$220',detail:'Unidad · ejemplo'},{name:'Mouse inalámbrico',price:'C$390',detail:'Unidad · ejemplo'}], groups:['Accesorios','Computación','Dispositivos'] },
  libreria: { intro:'Útiles escolares, papelería y suministros de oficina.', products:[{name:'Cuaderno',price:'C$65',detail:'Unidad · ejemplo'},{name:'Lapicero',price:'C$12',detail:'Unidad · ejemplo'},{name:'Resma de papel',price:'C$210',detail:'Paquete · ejemplo'}], groups:['Escolar','Oficina','Arte'] },
  automotriz: { intro:'Repuestos y accesorios para vehículos y motos.', products:[{name:'Filtro de aceite',price:'C$380',detail:'Unidad · ejemplo'},{name:'Bujía',price:'C$160',detail:'Unidad · ejemplo'},{name:'Aceite 20W50',price:'C$420',detail:'Litro · ejemplo'}], groups:['Motor','Filtros','Accesorios'] },
  mascotas: { intro:'Alimento, higiene y accesorios para mascotas.', products:[{name:'Alimento para perro',price:'C$260',detail:'Bolsa · ejemplo'},{name:'Arena para gato',price:'C$190',detail:'Bolsa · ejemplo'},{name:'Correa',price:'C$140',detail:'Unidad · ejemplo'}], groups:['Alimentos','Higiene','Accesorios'] },
  joyeria: { intro:'Joyas, relojes y accesorios personales.', products:[{name:'Collar',price:'C$350',detail:'Unidad · ejemplo'},{name:'Pulsera',price:'C$220',detail:'Unidad · ejemplo'},{name:'Reloj',price:'C$780',detail:'Unidad · ejemplo'}], groups:['Collares','Pulseras','Relojes'] },
  servicios: { intro:'Servicios profesionales, reservas y paquetes.', products:[{name:'Consulta inicial',price:'C$500',detail:'Servicio · ejemplo'},{name:'Paquete básico',price:'C$850',detail:'Servicio · ejemplo'},{name:'Servicio premium',price:'C$1,400',detail:'Servicio · ejemplo'}], groups:['Consultas','Paquetes','Promociones'] },
};

const categories = STORE_CATEGORIES.map(item => ({
  id: item.id,
  name: item.label,
  ...(categoryExamples[item.id] || {
    intro: 'Ejemplos de productos, servicios y ofertas para ' + item.label.toLocaleLowerCase() + '. Personaliza la demostración con el comercio.',
    products: [
      {name: item.label + ' destacado',price:'C$250',detail:'Producto o servicio · ejemplo'},
      {name:'Opción popular',price:'C$180',detail:'Producto o servicio · ejemplo'},
      {name:'Oferta del mes',price:'C$320',detail:'Producto o servicio · ejemplo'},
    ],
    groups: [item.label, 'Novedades', 'Promociones'],
  }),
}));

const guides = [
  { area: 'Registro y cuenta', icon: ClipboardCheck, steps: ['Abre el enlace de registro oficial y verifica que sea whatsshop.app.', 'El cliente registra su correo y crea personalmente su contraseña.', 'Si ya tiene cuenta, inicia sesión; evita crear cuentas duplicadas.', 'Confirma que pudo entrar y que conserva acceso a su correo.'] },
  { area: 'Crear la tienda', icon: Store, steps: ['Selecciona “Crear tienda” desde el flujo de incorporación.', 'Escribe el nombre comercial tal como debe aparecer al público.', 'Elige la categoría correcta y completa ubicación y contacto.', 'Revisa los datos con el propietario antes de guardar.'] },
  { area: 'Perfil y presentación', icon: Share2, steps: ['Agrega el logo o imagen autorizada del negocio.', 'Redacta una descripción breve y precisa.', 'Completa horarios, ubicación y medios de contacto disponibles.', 'Abre la vista pública y revisa cómo se presenta la tienda.'] },
  { area: 'Inventario', icon: Package, steps: ['Entra al panel de la tienda y abre Inventario.', 'Agrega nombre, descripción, categoría, precio y existencias.', 'Sube una fotografía clara desde el dispositivo.', 'Guarda y verifica que el producto aparezca en el inventario. Recuerda: inventario y publicaciones son independientes.'] },
  { area: 'Catálogo y publicaciones', icon: ShoppingBag, steps: ['Selecciona los productos que el comercio quiere mostrar.', 'Revisa el límite de publicaciones e imágenes del plan vigente.', 'Publica y abre el catálogo como si fueras un comprador.', 'Comprueba nombres, fotos, precios y categorías.'] },
  { area: 'Pedidos por WhatsApp', icon: HelpCircle, steps: ['Abre la tienda pública y agrega un producto al carrito.', 'Completa el flujo de pedido de prueba con datos ficticios.', 'Explica cómo el pedido llega al comercio por WhatsApp.', 'Aconseja confirmar disponibilidad, entrega y forma de pago con el comprador.'] },
  { area: 'POS y ventas', icon: CreditCard, steps: ['Entra a la sección POS desde el panel del comercio.', 'Ubica o escanea un producto si el dispositivo y la configuración lo permiten.', 'Revisa cantidades, precios y datos antes de ejecutar la factura.', 'Realiza prácticas con datos de prueba, nunca con una venta real sin autorización.'] },
  { area: 'Contabilidad y reportes', icon: BarChart3, steps: ['Ubica las secciones de registros, libros y reportes disponibles.', 'Explica qué información debe registrar el comercio.', 'Revisa los reportes con datos de prueba y valida los periodos.', 'No ofrezcas asesoría fiscal ni prometas funciones no incluidas en su plan.'] },
];

export function CloserWorkspace({ onNavigate, adminView = false }: { onNavigate: (path: string) => void; adminView?: boolean }) {
  const [tab, setTab] = useState<Tab>('inicio');
  const [closerName, setCloserName] = useState('Closer');
  const [closerOptions, setCloserOptions] = useState<{id:string;user_id:string;display_name:string;status:string}[]>([]);
  const [selectedCloserId, setSelectedCloserId] = useState(() => new URLSearchParams(window.location.search).get('closer') || '');
  const [referralUrl, setReferralUrl] = useState('');
  const [categoryId, setCategoryId] = useState('farmacia');
  const [guideIndex, setGuideIndex] = useState(0);
  const [completed, setCompleted] = useState<string[]>([]);
  const [expandedModule, setExpandedModule] = useState(0);
  const [quizAnswer, setQuizAnswer] = useState('');
  const [quizFeedback, setQuizFeedback] = useState('');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);
  const [demoProducts, setDemoProducts] = useState<DemoProduct[]>(categories[0].products.map((item,index)=>({id:String(index),...item,published:index<2})));
  const [newDemoName, setNewDemoName] = useState('');
  const [newDemoPrice, setNewDemoPrice] = useState('');
  const [demoCart, setDemoCart] = useState<string[]>([]);

  const category = categories.find(item => item.id === categoryId) || categories[0];
  const progress = Math.round((completed.length / modules.length) * 100);
  const visibleGuides = useMemo(() => guides.filter(item => item.area.toLowerCase().includes(search.toLowerCase())), [search]);
  const categoryCoach = categoryId === 'farmacia'
    ? { title: 'Asesoría para farmacia', detail: 'Organiza el catálogo por tipo de producto y presenta información clara sin dar recomendaciones médicas.', checklist: ['Clasifica por medicamentos, cuidado personal y primeros auxilios.', 'Registra presentación, contenido, marca, precio y existencias.', 'Verifica fechas de vencimiento y condiciones de almacenamiento con el comercio.', 'No recomiendes tratamientos ni sustituyas la orientación de un profesional de salud.'] }
    : categoryId === 'ferreteria'
    ? { title: 'Asesoría para ferretería', detail: 'Ayuda al cliente a describir cada artículo con datos técnicos que faciliten encontrar la pieza correcta.', checklist: ['Organiza herramientas, pinturas, electricidad, plomería y materiales.', 'Incluye medidas, material, marca, unidad de venta y compatibilidad.', 'Aclara si el precio es por unidad, metro, galón, paquete o pieza.', 'Mantén existencias actualizadas para evitar ofrecer materiales agotados.'] }
    : categoryId === 'restaurante'
    ? { title: 'Asesoría para restaurante', detail: 'Convierte el menú en un catálogo fácil de recorrer y pedir.', checklist: ['Separa comidas, bebidas, acompañamientos y promociones.', 'Agrega descripción, tamaño o porción y precio de cada platillo.', 'Aclara extras, complementos, disponibilidad y posibles alérgenos con el comercio.', 'Practica un pedido completo y confirma cómo el negocio lo recibe por WhatsApp.'] }
    : categoryId === 'ropa'
    ? { title: 'Asesoría para tienda de ropa', detail: 'Presenta prendas con variantes claras para reducir preguntas antes de comprar.', checklist: ['Organiza por tipo de prenda, colección o temporada.', 'Detalla tallas, colores, material y disponibilidad.', 'Usa fotografías propias y consistentes.', 'Explica cómo actualizar existencias cuando cambia una talla o color.'] }
    : { title: 'Asesoría para ' + category.name, detail: category.intro + ' Adapta el catálogo al lenguaje y a la forma de compra de este rubro.', checklist: ['Define las categorías que el comprador espera encontrar.', 'Registra nombre, descripción, precio, unidad y disponibilidad.', 'Usa fotografías claras y datos reales del comercio.', 'Practica el recorrido desde el catálogo hasta el pedido por WhatsApp.'] };

  useEffect(() => {
    setDemoProducts(category.products.map((item,index)=>({id:category.id+'-'+index,...item,published:index<2})));
    setDemoCart([]);
  }, [categoryId]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !active) return;
      if (adminView) {
        const { data: closers, error } = await supabase.from('whatsapp_closers').select('id,user_id,display_name,status').order('display_name');
        if (error) throw error;
        if (!active) return;
        const available = closers || [];
        setCloserOptions(available);
        const selected = available.find(item => item.id === selectedCloserId) || available[0];
        if (selected) {
          setSelectedCloserId(selected.id);
          setCloserName(selected.display_name || 'Closer');
          const { data: agent } = await supabase.from('sales_agents').select('referral_code').eq('user_id', selected.user_id).maybeSingle();
          if (!active) return;
          const origin = window.location.origin;
          setReferralUrl(origin + '/crear' + (agent?.referral_code ? '?ref=' + encodeURIComponent(agent.referral_code) : ''));
        } else {
          setCloserName('Sin closers registrados');
          setReferralUrl(window.location.origin + '/crear');
        }
        return;
      }
      const saved = window.localStorage.getItem('whatsshop:closer-academy:' + user.id);
      if (saved) { try { setCompleted(JSON.parse(saved)); } catch { /* Ignore an invalid local progress snapshot. */ } }
      const [{ data: closer }, { data: agent }] = await Promise.all([
        supabase.from('whatsapp_closers').select('display_name').eq('user_id', user.id).maybeSingle(),
        supabase.from('sales_agents').select('referral_code').eq('user_id', user.id).maybeSingle(),
      ]);
      if (!active) return;
      if (closer?.display_name) setCloserName(closer.display_name);
      const origin = window.location.origin;
      setReferralUrl(origin + '/crear' + (agent?.referral_code ? '?ref=' + encodeURIComponent(agent.referral_code) : ''));
    };
    void init();
    return () => { active = false; };
  }, [adminView, selectedCloserId]);

  useEffect(() => {
    if (!adminView || !selectedCloserId) return;
    let active = true;
    const loadSelected = async () => {
      const selected = closerOptions.find(item => item.id === selectedCloserId);
      if (!selected) return;
      setCloserName(selected.display_name || 'Closer');
      const { data: agent } = await supabase.from('sales_agents').select('referral_code').eq('user_id', selected.user_id).maybeSingle();
      if (!active) return;
      setReferralUrl(window.location.origin + '/crear' + (agent?.referral_code ? '?ref=' + encodeURIComponent(agent.referral_code) : ''));
    };
    void loadSelected();
    return () => { active = false; };
  }, [adminView, selectedCloserId, closerOptions]);

  const saveProgress = (next: string[]) => {
    setCompleted(next);
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) window.localStorage.setItem('whatsshop:closer-academy:' + data.user.id, JSON.stringify(next));
    });
  };

  const copyReferral = async () => {
    if (!referralUrl) return;
    try { await navigator.clipboard.writeText(referralUrl); setCopied(true); window.setTimeout(() => setCopied(false), 1800); }
    catch { setCopied(false); }
  };

  return (
    <main className="min-h-screen bg-[#F6F7F4] text-[#171716]">
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#174F32] p-5 text-white sm:p-7">
          <div><p className="text-xs font-semibold uppercase tracking-wider text-white/70">WhatsShop · Centro de formación y acompañamiento</p><h1 className="mt-1 text-2xl font-bold sm:text-3xl">Hola, {closerName}</h1><p className="mt-2 max-w-2xl text-sm text-white/80">Aprende, demuestra y acompaña al comercio desde su registro hasta su primera tienda lista.</p></div>
          <div className="flex flex-wrap items-center gap-2">{adminView && <span className="rounded-lg bg-white/15 px-3 py-2 text-xs font-semibold">Vista de administrador · solo supervisión</span>}<button onClick={() => onNavigate(adminView ? '/admin' : '/')} className="rounded-lg border border-white/30 px-4 py-2 text-xs font-semibold hover:bg-white/10">{adminView ? 'Volver al administrador' : 'Ir a WhatsShop'}</button></div>
        </header>

        <section className="flex flex-col gap-3 rounded-xl border border-[#1B5E3A]/20 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0"><p className="text-xs font-bold text-[#1B5E3A]">Panel de asesoría por rubro</p><p className="mt-1 text-sm font-semibold">{categoryCoach.title}</p><p className="mt-1 text-xs leading-5 text-[#666]">{categoryCoach.detail}</p></div>
          <label className="shrink-0 text-xs font-semibold">Categoría del comercio<select value={categoryId} onChange={event=>setCategoryId(event.target.value)} className="mt-1 block min-w-56 rounded-lg border bg-white px-3 py-2 text-xs">{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <ul className="grid gap-1 text-xs text-[#4F5D52] sm:max-w-sm">{categoryCoach.checklist.slice(0,3).map(item=><li key={item} className="flex gap-2"><span className="text-[#1B5E3A]">✓</span><span>{item}</span></li>)}</ul>
        </section>

        {adminView && <section className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-4"><div className="min-w-0 flex-1"><p className="text-xs font-semibold text-[#1B5E3A]">Supervisión del equipo</p><p className="text-xs text-[#666]">Selecciona un closer para revisar su espacio de trabajo y su enlace de referido. No se inicia sesión como ese usuario.</p></div><select aria-label="Seleccionar closer" value={selectedCloserId} onChange={event=>{setSelectedCloserId(event.target.value);const url=new URL(window.location.href);url.searchParams.set('closer',event.target.value);window.history.replaceState({},'',url.toString());}} className="min-w-52 rounded-lg border bg-white px-3 py-2 text-xs">{closerOptions.map(item=><option key={item.id} value={item.id}>{item.display_name} · {item.status}</option>)}</select></section>}

        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {([{id:'inicio',label:'Mi espacio',icon:Store},{id:'academia',label:'Academia',icon:GraduationCap},{id:'asistente',label:'Asistente paso a paso',icon:ClipboardCheck},{id:'demo',label:'Tienda demo',icon:ShoppingBag},{id:'crm',label:'Mis clientes y ventas',icon:Users}] as const).map(item => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => setTab(item.id)} className={'flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ' + (tab === item.id ? 'border-[#1B5E3A] bg-white text-[#1B5E3A] shadow-sm' : 'border-black/10 bg-white/70 text-[#555] hover:bg-white')}><Icon className="h-4 w-4"/>{item.label}</button>;
          })}
        </nav>

        {tab === 'inicio' && <div className="grid gap-4 lg:grid-cols-[1.3fr_.7fr]">
          <section className="rounded-2xl border bg-white p-5 space-y-4"><div className="flex items-center gap-3"><div className="rounded-xl bg-[#EAF2EC] p-3 text-[#1B5E3A]"><GraduationCap className="h-6 w-6"/></div><div><h2 className="text-lg font-bold">Tu ruta para dominar WhatsShop</h2><p className="text-xs text-[#666]">Completa los módulos y practica antes de asesorar.</p></div></div><div className="h-3 overflow-hidden rounded-full bg-[#E9ECE8]"><div className="h-full rounded-full bg-[#1B5E3A] transition-all" style={{width: progress + '%'}}/></div>{!adminView && <div className="flex justify-between text-xs"><span>{completed.length} de {modules.length} módulos aprobados</span><strong>{progress}%</strong></div>}{adminView && <p className="text-xs text-[#666]">Vista administrativa de contenido. El progreso individual no está disponible en el almacenamiento local de cada closer.</p>}<div className="grid gap-2 sm:grid-cols-2">{modules.map((item,index)=><button key={item.title} onClick={()=>{setExpandedModule(index);setQuizAnswer('');setQuizFeedback('');setTab('academia');}} className="flex items-center justify-between rounded-xl border p-3 text-left hover:bg-[#F8FAF8]"><span><strong className="block text-xs">{index+1}. {item.title}</strong><span className="mt-1 block text-[11px] text-[#666]">{item.summary}</span></span>{completed.includes(item.title)?<CheckCircle2 className="h-5 w-5 text-[#1B5E3A]"/>:<ChevronRight className="h-4 w-4 text-[#888]"/>}</button>)}</div></section>
          <section className="rounded-2xl border bg-white p-5 space-y-3"><h2 className="font-bold">Invita y acompaña a tu cliente</h2><p className="text-xs leading-5 text-[#666]">Comparte el enlace de registro. El cliente crea su propia cuenta y contraseña; tú lo acompañas durante cada paso.</p><div className="break-all rounded-lg bg-[#F5F6F3] p-3 text-xs">{referralUrl || 'Preparando tu enlace…'}</div><button onClick={()=>void copyReferral()} disabled={!referralUrl} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] px-4 py-3 text-xs font-semibold text-white disabled:opacity-50">{copied?<CheckCircle2 className="h-4 w-4"/>:<Copy className="h-4 w-4"/>}{copied?'Enlace copiado':'Copiar enlace de registro'}</button><button onClick={()=>setTab('asistente')} className="w-full rounded-lg border px-4 py-3 text-xs font-semibold">Abrir guía de incorporación</button></section>
        </div>}

        {tab === 'academia' && <section className="rounded-2xl border bg-white p-5 space-y-4"><div><p className="text-xs font-semibold uppercase tracking-wide text-[#1B5E3A]">Formación interna</p><h2 className="text-xl font-bold">WhatsShop Academy</h2><p className="mt-1 text-sm text-[#666]">Lee cada lección, realiza la práctica y responde la evaluación del módulo.</p></div><div className="grid gap-2 md:grid-cols-3">{modules.map((item,index)=><button key={item.title} onClick={()=>{setExpandedModule(index);setQuizAnswer('');setQuizFeedback('');}} className={'rounded-lg border p-3 text-left text-xs ' + (expandedModule===index?'border-[#1B5E3A] bg-[#F2F7F3]':'')}>{index+1}. {item.title}{completed.includes(item.title)&&<span className="ml-2 text-[#1B5E3A]">✓</span>}</button>)}</div><article className="rounded-xl border p-4 space-y-3"><h3 className="text-lg font-bold">{modules[expandedModule].title}</h3><p className="text-xs text-[#666]">{modules[expandedModule].summary}</p>{modules[expandedModule].lessons.map((lesson,index)=><div key={lesson.title} className="border-t pt-3"><p className="text-sm font-semibold">{index+1}. {lesson.title}</p><p className="mt-1 text-sm leading-6 text-[#555]">{lesson.body}</p><p className="mt-2 rounded-lg bg-[#F5F7F4] p-3 text-xs"><strong>Práctica:</strong> {lesson.practice}</p></div>)}<div className="rounded-xl bg-[#F5F7F4] p-4 space-y-3"><p className="text-sm font-bold">Evaluación del módulo</p><p className="text-sm">{modules[expandedModule].quiz}</p><select value={quizAnswer} onChange={e=>{setQuizAnswer(e.target.value);setQuizFeedback('');}} className="w-full rounded-lg border bg-white px-3 py-2 text-xs"><option value="">Selecciona tu respuesta</option>{[modules[expandedModule].answer,'El cliente debe compartir sus contraseñas con el Closer.','Todas las funciones están incluidas en cualquier plan.'].filter((value,index,array)=>array.indexOf(value)===index).sort((a,b)=>a===modules[expandedModule].answer?-1:b===modules[expandedModule].answer?1:0).map(option=><option key={option} value={option}>{option}</option>)}</select>{quizFeedback&&<p role="status" className="text-xs font-semibold">{quizFeedback}</p>}<button disabled={!quizAnswer} onClick={()=>{if(quizAnswer===modules[expandedModule].answer){saveProgress(completed.includes(modules[expandedModule].title)?completed:[...completed,modules[expandedModule].title]);setQuizFeedback('¡Correcto! Módulo aprobado.');}else setQuizFeedback('Esa no es la respuesta correcta. Revisa las lecciones e inténtalo de nuevo.');}} className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{completed.includes(modules[expandedModule].title)?'Módulo aprobado':'Comprobar respuesta y aprobar módulo'}</button></div></article></section>}

        {tab === 'asistente' && <div className="grid gap-4 lg:grid-cols-[280px_1fr]"><aside className="rounded-2xl border bg-white p-4 space-y-3"><div><h2 className="font-bold">Centro de asistencia</h2><p className="text-xs text-[#666]">Busca el área sobre la que pregunta el cliente.</p></div><div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-[#888]"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar herramienta…" className="w-full rounded-lg border py-2 pl-9 pr-3 text-xs"/></div><div className="space-y-1">{visibleGuides.map((guide,index)=>{const actual=guides.indexOf(guide);return <button key={guide.area} onClick={()=>setGuideIndex(actual)} className={'w-full rounded-lg px-3 py-3 text-left text-xs ' + (guideIndex===actual?'bg-[#EAF2EC] font-semibold text-[#1B5E3A]':'hover:bg-[#F6F7F4]')}>{guide.area}</button>;})}</div></aside><section className="rounded-2xl border bg-white p-5 space-y-4"><div><p className="text-xs font-semibold text-[#1B5E3A]">Guía de atención · {category.name}</p><h2 className="text-xl font-bold">{guides[guideIndex].area}</h2><p className="mt-1 text-xs text-[#666]">Sigue el orden con el cliente y confirma cada paso antes de continuar. Los ejemplos de tu guía se adaptan al rubro seleccionado.</p><label className="mt-3 block text-xs font-semibold">Categoría del comercio<select value={categoryId} onChange={e=>setCategoryId(e.target.value)} className="mt-1 block w-full max-w-sm rounded-lg border bg-white px-3 py-2 text-xs">{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><p className="mt-2 rounded-lg bg-[#F5F7F4] p-3 text-xs">Ejemplo para {category.name}: {category.intro} Categorías sugeridas: {category.groups.join(', ')}.</p></div><ol className="space-y-3">{guides[guideIndex].steps.map((step,index)=><li key={step} className="flex gap-3 rounded-xl border p-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EAF2EC] text-xs font-bold text-[#1B5E3A]">{index+1}</span><span className="text-sm leading-6">{step}</span></li>)}</ol><div className="rounded-xl bg-[#FFF8E8] p-4 text-xs leading-5 text-[#75551B]"><strong>Regla de seguridad:</strong> el cliente conserva sus credenciales y autoriza cada acción. No solicites contraseñas, códigos ni datos privados.</div><button onClick={()=>{setTab('demo');}} className="rounded-lg bg-[#1B5E3A] px-4 py-3 text-xs font-semibold text-white">Practicar en tienda de demostración</button></section></div>}

        {tab === 'demo' && <section className="space-y-4"><div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border bg-white p-5"><div><p className="text-xs font-semibold uppercase tracking-wide text-[#1B5E3A]">Entorno de práctica independiente</p><h2 className="text-xl font-bold">Tienda de demostración</h2><p className="mt-1 text-xs text-[#666]">Cambia de rubro para enseñar ejemplos. Estos productos son ficticios y no afectan tiendas reales.</p></div><label className="text-xs font-semibold">Tipo de negocio<select value={categoryId} onChange={e=>setCategoryId(e.target.value)} className="mt-1 block min-w-56 rounded-lg border bg-white px-3 py-2 text-xs">{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div><div className="overflow-hidden rounded-2xl border bg-white"><div className="bg-[#174F32] p-6 text-white"><p className="text-xs text-white/70">TIENDA DE PRÁCTICA · WhatsShop</p><h3 className="mt-1 text-2xl font-bold">Mi {category.name}</h3><p className="mt-2 text-sm text-white/80">{category.intro}</p><div className="mt-4 flex flex-wrap gap-2">{category.groups.map(group=><span key={group} className="rounded-full bg-white/15 px-3 py-1 text-xs">{group}</span>)}</div></div><div className="grid gap-3 border-b bg-[#F8FAF8] p-4 sm:grid-cols-3"><div className="rounded-lg bg-white p-3"><p className="text-xs text-[#666]">Productos en inventario</p><p className="text-2xl font-bold">{demoProducts.length}</p></div><div className="rounded-lg bg-white p-3"><p className="text-xs text-[#666]">Publicados en catálogo demo</p><p className="text-2xl font-bold">{demoProducts.filter(item=>item.published).length}</p></div><div className="rounded-lg bg-white p-3"><p className="text-xs text-[#666]">Productos en carrito de práctica</p><p className="text-2xl font-bold">{demoCart.length}</p></div></div><form onSubmit={event=>{event.preventDefault();if(!newDemoName.trim()||!newDemoPrice.trim())return;setDemoProducts(items=>[...items,{id:Date.now().toString(),name:newDemoName.trim(),price:newDemoPrice.trim(),detail:'Agregado durante la práctica',published:false}]);setNewDemoName('');setNewDemoPrice('');}} className="grid gap-2 border-b p-4 sm:grid-cols-[1fr_150px_auto]"><input value={newDemoName} onChange={event=>setNewDemoName(event.target.value)} placeholder="Nombre del producto para practicar" className="rounded-lg border px-3 py-2 text-xs"/><input value={newDemoPrice} onChange={event=>setNewDemoPrice(event.target.value)} placeholder="Precio (ej. C$150)" className="rounded-lg border px-3 py-2 text-xs"/><button type="submit" className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white">Agregar al inventario demo</button></form><div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">{demoProducts.map((product,index)=><article key={product.id} className="rounded-xl border p-4"><div className="flex h-24 items-center justify-center rounded-lg bg-[#F1F3EF]"><Package className="h-10 w-10 text-[#8B968B]"/></div><label className="mt-3 block text-[11px] font-semibold text-[#666]">Nombre<input value={product.name} onChange={event=>setDemoProducts(items=>items.map(item=>item.id===product.id?{...item,name:event.target.value}:item))} className="mt-1 w-full rounded border px-2 py-2 text-xs font-normal text-[#171716]"/></label><label className="mt-2 block text-[11px] font-semibold text-[#666]">Precio<input value={product.price} onChange={event=>setDemoProducts(items=>items.map(item=>item.id===product.id?{...item,price:event.target.value}:item))} className="mt-1 w-full rounded border px-2 py-2 text-xs font-normal text-[#171716]"/></label><div className="mt-3 flex items-center justify-between gap-2"><label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={product.published} onChange={event=>setDemoProducts(items=>items.map(item=>item.id===product.id?{...item,published:event.target.checked}:item))}/>Visible en catálogo demo</label><button onClick={()=>setDemoProducts(items=>items.filter(item=>item.id!==product.id))} className="text-[11px] text-red-700 underline">Eliminar</button></div><button onClick={()=>setDemoCart(items=>[...items,product.id])} disabled={!product.published} className="mt-3 w-full rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-40">Agregar al carrito de práctica</button><span className="mt-2 block text-[10px] text-[#777]">Ejemplo {index+1} · no es un producto real</span></article>)}</div><div className="border-t p-4"><h4 className="text-sm font-bold">Simulación de pedido</h4>{demoCart.length?<><p className="mt-1 text-xs text-[#666]">{demoCart.map(id=>demoProducts.find(item=>item.id===id)?.name).filter(Boolean).join(' · ')}</p><button onClick={()=>setDemoCart([])} className="mt-2 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white">Finalizar práctica y limpiar carrito</button></>:<p className="mt-1 text-xs text-[#666]">Publica un producto demo y agrégalo al carrito para practicar el flujo de compra.</p>}</div><div className="border-t p-4 text-xs text-[#666]">Entorno de práctica interactivo: puedes agregar, editar, publicar y quitar productos y simular un pedido. Los cambios se mantienen solo mientras practicas y nunca afectan tiendas, inventarios, ventas, pagos ni pedidos reales.</div></div></section>}

        {tab === 'crm' && <section className="overflow-hidden rounded-2xl border bg-white"><ClosersCRM mode={adminView ? 'admin' : 'closer'} previewCloserId={adminView ? selectedCloserId : undefined} onNavigate={onNavigate}/></section>}
      </div>
    </main>
  );
}
