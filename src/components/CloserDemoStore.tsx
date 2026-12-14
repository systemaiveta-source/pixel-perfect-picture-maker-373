import { useState } from 'react';
import {
  LayoutDashboard, ClipboardList, Users, CreditCard, Crown, Megaphone,
  BookOpen, ShoppingCart, Store, Building2, Search, Bell, ChevronDown,
  Plus, MoreHorizontal, Eye, Package, TrendingUp, Wallet, ArrowUpRight,
  ArrowDownRight, CalendarDays, Filter, Download, LockKeyhole, Image,
  Settings, CircleHelp, Menu, X
} from 'lucide-react';

type DemoCategory = {
  id: string;
  name: string;
  intro: string;
  groups: string[];
  products: { name: string; price: string; detail: string }[];
};

type SectionId =
  | 'overview' | 'orders' | 'agents' | 'checkout' | 'membership'
  | 'advertising' | 'accounting' | 'pos' | 'editor' | 'team' | 'branches';

const navigation: { id: SectionId; label: string; icon: typeof LayoutDashboard; group: string }[] = [
  { id: 'overview', label: 'Resumen', icon: LayoutDashboard, group: 'Principal' },
  { id: 'orders', label: 'Pedidos', icon: ClipboardList, group: 'Principal' },
  { id: 'agents', label: 'Agentes', icon: Users, group: 'Principal' },
  { id: 'checkout', label: 'Pagos y checkout', icon: CreditCard, group: 'Administración' },
  { id: 'membership', label: 'Membresía', icon: Crown, group: 'Administración' },
  { id: 'advertising', label: 'Publicidad', icon: Megaphone, group: 'Administración' },
  { id: 'accounting', label: 'Contabilidad', icon: BookOpen, group: 'Administración' },
  { id: 'pos', label: 'Punto de venta (POS)', icon: ShoppingCart, group: 'Herramientas' },
  { id: 'editor', label: 'Editor de tienda', icon: Store, group: 'Herramientas' },
  { id: 'team', label: 'Equipo y permisos', icon: Users, group: 'Herramientas' },
  { id: 'branches', label: 'Sucursales', icon: Building2, group: 'Herramientas' },
];

const products = [
  { name: 'Producto destacado', sku: 'WS-001', category: 'Más vendidos', price: 'C$450.00', stock: '24 unidades', status: 'Publicado' },
  { name: 'Artículo de temporada', sku: 'WS-002', category: 'Novedades', price: 'C$320.00', stock: '18 unidades', status: 'Publicado' },
  { name: 'Producto de ejemplo', sku: 'WS-003', category: 'Promociones', price: 'C$185.00', stock: '7 unidades', status: 'Borrador' },
];

const orders = [
  { id: '#WS-1048', customer: 'María López', date: 'Hoy, 10:42 a. m.', amount: 'C$890.00', status: 'Pendiente', color: 'bg-amber-50 text-amber-700' },
  { id: '#WS-1047', customer: 'Carlos Ruiz', date: 'Hoy, 9:18 a. m.', amount: 'C$540.00', status: 'En preparación', color: 'bg-blue-50 text-blue-700' },
  { id: '#WS-1046', customer: 'Ana Martínez', date: 'Ayer, 4:35 p. m.', amount: 'C$1,250.00', status: 'Entregado', color: 'bg-emerald-50 text-emerald-700' },
];

function Metric({ label, value, note, icon: Icon, positive = true }: { label: string; value: string; note: string; icon: typeof Package; positive?: boolean }) {
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between text-sm text-slate-500"><span>{label}</span><span className="rounded-lg bg-emerald-50 p-2 text-emerald-700"><Icon className="h-4 w-4"/></span></div>
    <p className="mt-3 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">{positive ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600"/> : <ArrowDownRight className="h-3.5 w-3.5 text-amber-600"/>}{note}</p>
  </div>;
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-900">{title}</h2><p className="mt-1 text-sm text-slate-500">{description}</p></div><span className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500"><CalendarDays className="mr-2 inline h-4 w-4"/>Últimos 30 días</span></div>;
}

export function CloserDemoStore({ categoryId, categories, onCategoryChange }: { categoryId: string; categories: DemoCategory[]; onCategoryChange: (id: string) => void }) {
  const [section, setSection] = useState<SectionId>('overview');
  const [mobileNav, setMobileNav] = useState(false);
  const category = categories.find(item => item.id === categoryId) || categories[0];
  const current = navigation.find(item => item.id === section) || navigation[0];

  const mockButton = (label: string) => <button type="button" disabled title="Vista de demostración: función no activa" className="inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-400 opacity-90"><LockKeyhole className="h-3.5 w-3.5"/>{label}</button>;

  const table = (headers: string[], rows: string[][]) => <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="overflow-x-auto"><table className="w-full min-w-[620px] text-left text-xs"><thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500"><tr>{headers.map(h => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row,i)=><tr key={i} className="text-slate-600">{row.map((cell,j)=><td key={j} className="px-4 py-3">{cell}</td>)}</tr>)}</tbody></table></div></div>;

  const renderSection = () => {
    if (section === 'overview') return <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Ventas del período" value="C$48,520" note="+12.8% respecto al período anterior" icon={TrendingUp}/>
        <Metric label="Pedidos recibidos" value="126" note="18 pendientes de atención" icon={ClipboardList}/>
        <Metric label="Productos en inventario" value="248" note="12 con existencias bajas" icon={Package} positive={false}/>
        <Metric label="Saldo disponible" value="C$12,840" note="Resumen de cuenta de ejemplo" icon={Wallet}/>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between"><div><h3 className="font-semibold text-slate-900">Resumen de ventas</h3><p className="mt-1 text-xs text-slate-500">Comportamiento de ventas · datos ilustrativos</p></div><span className="text-xs text-slate-500">Esta semana</span></div><div className="mt-6 flex h-44 items-end gap-3 border-b border-slate-100 px-2">{[42,65,48,82,58,92,72].map((v,i)=><div key={i} className="flex flex-1 flex-col items-center gap-2"><div className="w-full rounded-t-md bg-emerald-600/80" style={{height:v+'%'}}/><span className="text-[10px] text-slate-400">{['L','M','M','J','V','S','D'][i]}</span></div>)}</div></section>
        <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-semibold text-slate-900">Actividad reciente</h3><div className="mt-4 space-y-4">{[['Pedido recibido','Pedido #WS-1048','Hace 12 minutos'],['Producto actualizado','Artículo de temporada','Hace 1 hora'],['Nueva venta POS','Factura de ejemplo #0042','Ayer']].map((item,i)=><div key={i} className="flex gap-3"><span className="mt-1 h-2 w-2 rounded-full bg-emerald-600"/><div className="min-w-0"><p className="text-xs font-semibold text-slate-800">{item[0]}</p><p className="text-xs text-slate-500">{item[1]}</p><p className="mt-1 text-[10px] text-slate-400">{item[2]}</p></div></div>)}</div></section>
      </div>
      <section><div className="mb-3 flex items-center justify-between"><h3 className="font-semibold text-slate-900">Pedidos recientes</h3><button type="button" onClick={()=>setSection('orders')} className="text-xs font-semibold text-emerald-700">Ver todos</button></div>{table(['Pedido','Cliente','Fecha','Total','Estado'],orders.map(o=>[o.id,o.customer,o.date,o.amount,o.status]))}</section>
    </div>;

    if (section === 'orders') return <div><SectionHeading title="Pedidos" description="Consulta y seguimiento de los pedidos recibidos por la tienda."/>{table(['Pedido','Cliente','Fecha','Total','Estado','Acción'],orders.map(o=>[o.id,o.customer,o.date,o.amount,o.status,'Ver detalle']))}</div>;
    if (section === 'agents') return <div><SectionHeading title="Agentes de la tienda" description="Usuarios que apoyan la atención y administración del comercio."/>{mockButton('Agregar agente')}{table(['Nombre','Correo','Rol','Estado'],[['Laura Gómez','laura@ejemplo.test','Vendedor','Activo'],['Pedro Díaz','pedro@ejemplo.test','Administrador','Activo']])}</div>;
    if (section === 'checkout') return <div><SectionHeading title="Pagos y checkout" description="Configuración de los medios de pago y las opciones de compra de la tienda."/><div className="grid gap-3 md:grid-cols-2"><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Métodos de pago</h3><p className="mt-2 text-sm text-slate-500">Efectivo · Transferencia bancaria</p><span className="mt-3 inline-flex rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-700">Configuración de ejemplo</span></div><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Opciones de checkout</h3><p className="mt-2 text-sm text-slate-500">Datos del comprador, entrega y confirmación del pedido.</p><span className="mt-3 inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs text-slate-600">Vista previa</span></div></div></div>;
    if (section === 'membership') return <div><SectionHeading title="Membresía" description="Plan contratado, vigencia y beneficios disponibles para el comercio."/><div className="max-w-xl rounded-2xl border border-emerald-200 bg-white p-6"><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Plan de ejemplo</span><h3 className="mt-4 text-2xl font-bold">WhatsShop Pro</h3><p className="mt-1 text-sm text-slate-500">Suscripción ilustrativa · no representa una cuenta real</p><p className="mt-5 text-3xl font-bold">US$15 <span className="text-sm font-normal text-slate-500">/ mes</span></p><div className="mt-5 space-y-2 text-sm text-slate-600">{['Herramientas administrativas','Catálogo y publicaciones','Punto de venta y contabilidad','Soporte de incorporación'].map(x=><p key={x}>✓ {x}</p>)}</div><div className="mt-5">{mockButton('Administrar membresía')}</div></div></div>;
    if (section === 'advertising') return <div><SectionHeading title="Publicidad y promociones" description="Herramientas para destacar productos y campañas del comercio."/><div className="grid gap-3 md:grid-cols-2"><div className="rounded-xl border bg-white p-5"><Megaphone className="h-6 w-6 text-emerald-700"/><h3 className="mt-3 font-semibold">Campañas publicitarias</h3><p className="mt-1 text-xs text-slate-500">Consulta campañas y espacios promocionales.</p>{mockButton('Crear campaña')}</div><div className="rounded-xl border bg-white p-5"><Image className="h-6 w-6 text-emerald-700"/><h3 className="mt-3 font-semibold">Promociones destacadas</h3><p className="mt-1 text-xs text-slate-500">Vista de ejemplo para promociones del catálogo.</p>{mockButton('Agregar promoción')}</div></div></div>;
    if (section === 'accounting') return <div><SectionHeading title="Contabilidad" description="Resumen de ingresos, gastos, movimientos y reportes del negocio."/><div className="grid gap-3 sm:grid-cols-3"><Metric label="Ingresos" value="C$48,520" note="Datos de ejemplo" icon={TrendingUp}/><Metric label="Gastos" value="C$18,240" note="Datos de ejemplo" icon={ArrowDownRight}/><Metric label="Balance" value="C$30,280" note="Balance ilustrativo" icon={Wallet}/></div><div className="mt-4">{table(['Fecha','Concepto','Tipo','Monto'],[['14/12/2026','Venta de mostrador','Ingreso','C$1,250.00'],['13/12/2026','Compra de suministros','Gasto','C$850.00'],['12/12/2026','Venta de catálogo','Ingreso','C$2,450.00']])}</div><div className="mt-4">{mockButton('Ver reportes contables')}</div></div>;
    if (section === 'pos') return <div><SectionHeading title="Punto de venta (POS)" description="Pantalla de referencia del proceso de venta en mostrador."/><div className="grid gap-4 xl:grid-cols-[1fr_320px]"><div className="rounded-xl border bg-white p-4"><div className="flex gap-2"><div className="flex-1 rounded-lg border bg-slate-50 px-3 py-2 text-xs text-slate-400"><Search className="mr-2 inline h-4 w-4"/>Buscar o escanear producto</div>{mockButton('Buscar')}</div><div className="mt-4 grid gap-2 sm:grid-cols-2">{(category.products.length?category.products.slice(0,4):[{name:'Producto de ejemplo',price:'C$250',detail:'Unidad'}]).map((p,i)=><div key={i} className="rounded-lg border p-3"><div className="flex h-16 items-center justify-center rounded-md bg-slate-50"><Package className="h-7 w-7 text-slate-300"/></div><p className="mt-2 text-xs font-semibold">{p.name}</p><p className="mt-1 text-xs text-slate-500">{p.price}</p></div>)}</div></div><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Factura actual</h3><p className="mt-6 text-center text-xs text-slate-400">Los productos agregados aparecerán aquí</p><div className="mt-6 border-t pt-3"><div className="flex justify-between text-sm font-bold"><span>Total</span><span>C$0.00</span></div><div className="mt-3">{mockButton('Cobrar factura')}</div></div></div></div></div>;
    if (section === 'editor') return <div><SectionHeading title="Editor de tienda" description="Personalización de la identidad y presentación pública del comercio."/><div className="grid gap-4 xl:grid-cols-2"><div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Identidad del negocio</h3><div className="mt-4 space-y-3">{['Nombre comercial','Descripción de la tienda','Teléfono de contacto','Ubicación','Horario de atención'].map(x=><div key={x}><p className="mb-1 text-xs font-medium text-slate-500">{x}</p><div className="rounded-lg border bg-slate-50 px-3 py-2 text-xs text-slate-400">Información de demostración</div></div>)}</div></div><div className="overflow-hidden rounded-xl border bg-white"><div className="flex h-36 items-center justify-center bg-emerald-50"><Store className="h-12 w-12 text-emerald-700/40"/></div><div className="p-4"><p className="text-xs text-emerald-700">VISTA PREVIA DE LA TIENDA</p><h3 className="mt-1 text-lg font-bold">{'Mi '+category.name}</h3><p className="mt-1 text-xs text-slate-500">{category.intro}</p><div className="mt-3 flex gap-2">{mockButton('Editar diseño')}</div></div></div></div></div>;
    if (section === 'team') return <div><SectionHeading title="Equipo y permisos" description="Organización de los usuarios y niveles de acceso del comercio."/>{mockButton('Invitar usuario')}{table(['Usuario','Correo','Rol','Permisos','Estado'],[['Laura Gómez','laura@ejemplo.test','Vendedor','Ventas y pedidos','Activo'],['Pedro Díaz','pedro@ejemplo.test','Encargado','Operación de tienda','Activo']])}</div>;
    return <div><SectionHeading title="Sucursales" description="Vista general de las ubicaciones asociadas al negocio."/><div className="grid gap-3 md:grid-cols-2"><div className="rounded-xl border bg-white p-4"><div className="flex items-center justify-between"><Building2 className="h-6 w-6 text-emerald-700"/><span className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-700">Principal</span></div><h3 className="mt-3 font-semibold">Sucursal central</h3><p className="mt-1 text-xs text-slate-500">Managua, Nicaragua · Ubicación de ejemplo</p></div>{mockButton('Agregar sucursal')}</div></div>;
  };

  return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 text-slate-800 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"><span className="font-semibold">MODO DEMOSTRACIÓN · PANEL VISUAL</span><span>Datos ficticios. Los botones de operación están desactivados y no se guardan cambios.</span></div>
    <div className="flex min-h-[720px]">
      <aside className={(mobileNav?'block':'hidden')+' w-64 shrink-0 border-r border-slate-200 bg-white p-4 lg:block'}>
        <div className="mb-7 flex items-center gap-2 px-2"><div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white"><Store className="h-5 w-5"/></div><div><p className="text-sm font-extrabold text-slate-900">WhatsShop</p><p className="text-[10px] text-slate-400">Panel del comercio</p></div><button type="button" onClick={()=>setMobileNav(false)} className="ml-auto lg:hidden"><X className="h-4 w-4"/></button></div>
        <div className="mb-5 rounded-xl bg-slate-50 p-3"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Tienda de ejemplo</p><p className="mt-1 truncate text-sm font-bold text-slate-800">Mi {category.name}</p><p className="mt-1 text-[10px] text-slate-500">Managua · Nicaragua</p></div>
        {['Principal','Administración','Herramientas'].map(group=><div key={group} className="mb-4"><p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">{group}</p><nav className="space-y-1">{navigation.filter(item=>item.group===group).map(item=>{const Icon=item.icon;return <button key={item.id} type="button" onClick={()=>{setSection(item.id);setMobileNav(false);}} className={'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-xs font-medium transition-colors '+(section===item.id?'bg-emerald-50 text-emerald-800':'text-slate-600 hover:bg-slate-50')}><Icon className="h-4 w-4"/>{item.label}</button>;})}</nav></div>)}
        <div className="mt-6 rounded-xl border border-slate-200 p-3"><div className="flex items-center gap-2 text-xs font-semibold text-slate-700"><CircleHelp className="h-4 w-4 text-emerald-700"/>Guía para el closer</div><p className="mt-2 text-[11px] leading-5 text-slate-500">Esta vista sirve para mostrar dónde se encuentra cada herramienta. Acompaña al comercio en su panel real cuando necesite realizar cambios.</p></div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6"><div className="flex min-w-0 items-center gap-3"><button type="button" onClick={()=>setMobileNav(!mobileNav)} className="rounded-lg border p-2 lg:hidden"><Menu className="h-4 w-4"/></button><div className="min-w-0"><p className="truncate text-xs text-slate-500">Comercios / {category.name}</p><p className="truncate text-sm font-semibold text-slate-800">{current.label}</p></div></div><div className="flex items-center gap-2"><button type="button" className="rounded-lg p-2 text-slate-400" disabled><Bell className="h-4 w-4"/></button><div className="hidden items-center gap-2 rounded-lg border px-2 py-1.5 sm:flex"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800">CD</span><span className="text-xs font-semibold">Cuenta demo</span><ChevronDown className="h-3 w-3 text-slate-400"/></div></div></header>
        <main className="p-4 sm:p-6"><div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-xl font-bold text-slate-900">{current.label}</h1><p className="mt-1 text-xs text-slate-500">Administra y consulta las herramientas de tu comercio desde un solo lugar.</p></div><div className="flex flex-wrap items-center gap-2"><label className="text-xs text-slate-500">Rubro de ejemplo</label><select aria-label="Rubro de ejemplo" value={category.id} onChange={e=>onCategoryChange(e.target.value)} className="max-w-48 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></div></div>{renderSection()}</main>
        <footer className="border-t border-slate-200 bg-white px-5 py-3 text-[10px] text-slate-400">WhatsShop · Panel de administración · Entorno visual de capacitación</footer>
      </div>
    </div>
  </div>;
}
