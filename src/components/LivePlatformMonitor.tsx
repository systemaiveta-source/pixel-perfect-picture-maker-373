import { useEffect, useState } from 'react';
import { Activity, Globe2, Radio, Users } from 'lucide-react';
import { supabase } from '../lib/supabase';

type ActivityRow = {
  id: string;
  event_type: string;
  route: string | null;
  visitor_id: string | null;
  created_at: string;
};

type Visitor = {
  visitor_id: string;
  route: string;
  role: string;
  last_seen: string;
};

const labels: Record<string, string> = {
  route_view: 'Visitó una página',
  consultation: 'Consultó un producto',
  whatsapp_click: 'Abrió WhatsApp desde un producto',
  order: 'Se registró un pedido',
  store: 'Se modificó una tienda',
  product: 'Se modificó un producto',
  profile: 'Se registró actividad de cuenta',
};

export function LivePlatformMonitor() {
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [events, setEvents] = useState<ActivityRow[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data, error } = await supabase
        .from('platform_activity')
        .select('id,event_type,route,visitor_id,created_at')
        .order('created_at', { ascending: false })
        .limit(80);
      if (active && !error) setEvents((data || []) as ActivityRow[]);
      if (active) setLoading(false);
    };
    void load();

    const channel = supabase
      .channel('whatsshop-live-platform-monitor')
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<Visitor>();
        const current = Object.values(state).flat().filter((item) => item.role !== 'admin');
        if (active) setVisitors(current);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'platform_activity' }, (payload) => {
        if (!active) return;
        const row = payload.new as ActivityRow;
        setEvents((current) => [row, ...current.filter((item) => item.id !== row.id)].slice(0, 80));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'consultations' }, () => {
        if (active) setEvents((current) => [{ id: crypto.randomUUID(), event_type: 'consultation', route: 'Actividad de catálogo', visitor_id: null, created_at: new Date().toISOString() }, ...current].slice(0, 80));
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, () => {
        if (active) setEvents((current) => [{ id: crypto.randomUUID(), event_type: 'order', route: 'Nuevo pedido', visitor_id: null, created_at: new Date().toISOString() }, ...current].slice(0, 80));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => {
        if (active) setEvents((current) => [{ id: crypto.randomUUID(), event_type: 'store', route: 'Actualización de tienda', visitor_id: null, created_at: new Date().toISOString() }, ...current].slice(0, 80));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        if (active) setEvents((current) => [{ id: crypto.randomUUID(), event_type: 'product', route: 'Actualización de producto', visitor_id: null, created_at: new Date().toISOString() }, ...current].slice(0, 80));
      })
      .subscribe((status) => {
        if (active) setConnected(status === 'SUBSCRIBED');
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  const formatTime = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Actividad global en tiempo real</h2>
          <p className="mt-1 text-xs text-[#5C5B57]">Visitas y movimientos observables de toda la plataforma, sin mezclar información privada de los clientes.</p>
        </div>
        <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
          <Radio className="h-3.5 w-3.5" /> {connected ? 'Conexión en vivo' : 'Conectando…'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-black/10 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#5C5B57]"><Users className="h-4 w-4" /> Visitantes activos</div>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{visitors.length}</p>
          <p className="mt-1 text-[11px] text-[#777]">Sesiones conectadas ahora, excluyendo administradores.</p>
        </div>
        <div className="rounded-xl border border-black/10 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#5C5B57]"><Activity className="h-4 w-4" /> Eventos recientes</div>
          <p className="mt-2 text-3xl font-semibold tabular-nums">{events.length}</p>
          <p className="mt-1 text-[11px] text-[#777]">Últimos eventos recibidos o guardados.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><Globe2 className="h-4 w-4" /> Usuarios navegando ahora</h3>
          {visitors.length === 0 ? <p className="text-xs text-[#777] py-4">No hay visitantes conectados en este momento.</p> : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {visitors.map((visitor, index) => <div key={visitor.visitor_id || index} className="flex items-center justify-between gap-3 border-b border-black/5 pb-2 text-xs">
                <span className="min-w-0 truncate">{visitor.route || '/'}</span>
                <span className="shrink-0 text-[#777]">{visitor.role === 'merchant' ? 'Comercio' : visitor.role === 'agent' ? 'Agente' : 'Visitante'}</span>
              </div>)}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><Activity className="h-4 w-4" /> Flujo de actividad</h3>
          {loading ? <p className="text-xs text-[#777] py-4">Cargando actividad…</p> : events.length === 0 ? <p className="text-xs text-[#777] py-4">Todavía no hay eventos registrados.</p> : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {events.map((event) => <div key={event.id} className="flex items-start justify-between gap-3 border-b border-black/5 pb-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium">{labels[event.event_type] || event.event_type}</p>
                  {event.route && <p className="mt-0.5 text-[#777] truncate">{event.route}</p>}
                </div>
                <time className="shrink-0 text-[#777] tabular-nums">{formatTime(event.created_at)}</time>
              </div>)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
