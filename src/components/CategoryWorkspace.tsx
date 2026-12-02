import { Building2, CalendarDays, ClipboardList, Package, ShoppingBag, Stethoscope, Utensils, Wrench } from 'lucide-react';

type Props = {
  categoryId: string;
  storeName: string;
  productCount: number;
  activeOrders: number;
  onOpenProducts: () => void;
  onOpenOrders: () => void;
};

const workspaces: Record<string, { title: string; intro: string; inventory: string; operations: string; icon: typeof Package; tasks: string[] }> = {
  restaurante: { title: 'Centro de operaciones del restaurante', intro: 'Organiza el menú, las preparaciones y los pedidos de tus clientes.', inventory: 'Platos y bebidas', operations: 'Comandas y pedidos', icon: Utensils, tasks: ['Menú y categorías', 'Ingredientes y preparación', 'Extras y acompañamientos'] },
  inmobiliaria: { title: 'Gestión inmobiliaria', intro: 'Presenta propiedades para venta o alquiler y administra las consultas de interesados.', inventory: 'Propiedades publicadas', operations: 'Consultas de clientes', icon: Building2, tasks: ['Venta y alquiler', 'Tipo, ubicación y superficie', 'Habitaciones, baños y características'] },
  clinicas: { title: 'Administración de clínica', intro: 'Organiza servicios de salud, especialidades y la información de atención.', inventory: 'Servicios y especialidades', operations: 'Solicitudes de atención', icon: Stethoscope, tasks: ['Especialidades y profesionales', 'Servicios y tarifas', 'Información para citas'] },
  hoteles: { title: 'Administración de hospedaje', intro: 'Presenta habitaciones, capacidades, servicios incluidos y disponibilidad.', inventory: 'Habitaciones y servicios', operations: 'Solicitudes de reserva', icon: CalendarDays, tasks: ['Tipos de habitación', 'Capacidad y amenidades', 'Entrada y salida'] },
  talleres: { title: 'Gestión del taller', intro: 'Muestra servicios de reparación, equipos atendidos y condiciones de trabajo.', inventory: 'Servicios y repuestos', operations: 'Solicitudes de servicio', icon: Wrench, tasks: ['Diagnóstico y reparación', 'Equipos y compatibilidad', 'Tiempo y garantía'] },
  servicios: { title: 'Gestión de servicios', intro: 'Publica servicios, modalidades, duración y requisitos para tus clientes.', inventory: 'Servicios publicados', operations: 'Solicitudes recibidas', icon: ClipboardList, tasks: ['Modalidad y duración', 'Requisitos y cobertura', 'Tarifas y descripción'] },
};
const defaultWorkspace = { title: 'Administración de tu comercio', intro: 'Gestiona la oferta de tu negocio, organiza tus artículos y atiende a tus clientes.', inventory: 'Artículos publicados', operations: 'Pedidos activos', icon: Package, tasks: ['Información especializada', 'Categorías y organización', 'Precios y disponibilidad'] };

export function CategoryWorkspace({ categoryId, storeName, productCount, activeOrders, onOpenProducts, onOpenOrders }: Props) {
  const workspace = workspaces[categoryId] || defaultWorkspace;
  const Icon = workspace.icon;
  return (
    <section className="overflow-hidden rounded-2xl border border-black/10 bg-white">
      <div className="flex flex-col gap-4 bg-gradient-to-br from-[#17251D] to-[#294B38] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/65">Espacio de trabajo especializado</p>
          <h2 className="mt-1 text-xl font-semibold">{workspace.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-white/75">{workspace.intro}</p>
          <p className="mt-3 text-xs text-white/65">{storeName}</p>
        </div>
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10"><Icon className="h-7 w-7" /></div>
      </div>
      <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
        <button type="button" onClick={onOpenProducts} className="rounded-xl border border-black/10 p-4 text-left transition-colors hover:border-[#1B5E3A]/40 hover:bg-[#F5F8F5]">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-[#5C5B57]">{workspace.inventory}</span><Package className="h-4 w-4 text-[#1B5E3A]" /></div>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{productCount}</p>
          <span className="mt-2 inline-flex text-xs font-semibold text-[#1B5E3A]">Administrar oferta →</span>
        </button>
        <button type="button" onClick={onOpenOrders} className="rounded-xl border border-black/10 p-4 text-left transition-colors hover:border-[#1B5E3A]/40 hover:bg-[#F5F8F5]">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-medium text-[#5C5B57]">{workspace.operations}</span><ShoppingBag className="h-4 w-4 text-[#1B5E3A]" /></div>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{activeOrders}</p>
          <span className="mt-2 inline-flex text-xs font-semibold text-[#1B5E3A]">Ver actividad →</span>
        </button>
      </div>
      <div className="flex flex-wrap gap-2 px-4 pb-5 sm:px-5">
        {workspace.tasks.map((task) => <span key={task} className="rounded-full bg-[#F3F4F1] px-3 py-1.5 text-[11px] text-[#555A53]">{task}</span>)}
      </div>
    </section>
  );
}
