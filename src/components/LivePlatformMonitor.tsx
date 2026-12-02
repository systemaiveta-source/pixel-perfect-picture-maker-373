import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Activity, Globe2, Radio, Users, CreditCard, TrendingDown, Store, Eye } from 'lucide-react';
import { supabase } from '../lib/supabase';

type ActivityRow = {
  id: string;
  event_type: string;
  route: string | null;
  visitor_id: string | null;
  actor_uid?: string | null;
  country_code: string | null;
  entity_id?: string | null;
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
  membership_plan_selected: 'Seleccionó un plan de membresía',
  membership_checkout_started: 'Inició el proceso de membresía',
  membership_payment_submitted: 'Envió una solicitud de membresía',
  membership_paid: 'Membresía aprobada',
};

const countryNames: Record<string, string> = {
  '+505': 'Nicaragua', '+1': 'Estados Unidos / Canadá', '+506': 'Costa Rica',
  '+507': 'Panamá', '+504': 'Honduras', '+503': 'El Salvador',
  '+502': 'Guatemala', '+52': 'México', '+57': 'Colombia',
  '+58': 'Venezuela', '+34': 'España', '+44': 'Reino Unido',
  '+55': 'Brasil', '+54': 'Argentina', '+56': 'Chile', '+51': 'Perú',
  '+593': 'Ecuador', '+591': 'Bolivia', '+595': 'Paraguay',
  '+598': 'Uruguay', '+49': 'Alemania', '+33': 'Francia',
};

const asCount = (value: number) => value.toLocaleString('es-NI');

export function LivePlatformMonitor() {
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [events, setEvents] = useState<ActivityRow[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<7 | 30 | 90>(30);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const since = new Date(Date.now() - 90 * 86400000).toISOString();
      const { data, error } = await supabase
        .from('platform_activity')
        .select('id,event_type,route,visitor_id,actor_uid,country_code,entity_id,created_at')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(10000);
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
        setEvents((current) => [row, ...current.filter((item) => item.id !== row.id)].slice(0, 10000));
      })
      .subscribe((status) => {
        if (active) setConnected(status === 'SUBSCRIBED');
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  const since = useMemo(() => Date.now() - period * 86400000, [period, events.length]);
  const periodEvents = useMemo(() => events.filter((event) => new Date(event.created_at).getTime() >= since), [events, since]);
  const pageViews = periodEvents.filter((event) => event.event_type === 'route_view');
  const uniqueVisitors = new Set(pageViews.map((event) => event.visitor_id).filter(Boolean)).size;
  const selectedPlans = periodEvents.filter((event) => event.event_type === 'membership_plan_selected');
  const checkoutStarts = periodEvents.filter((event) => event.event_type === 'membership_checkout_started');
  const paymentSubmissions = periodEvents.filter((event) => event.event_type === 'membership_payment_submitted');
  const paidMemberships = periodEvents.filter((event) => event.event_type === 'membership_paid');
  const submittedSessions = new Set(paymentSubmissions.map((event) => event.visitor_id).filter(Boolean));
  const startedSessions = new Set(checkoutStarts.map((event) => event.visitor_id).filter(Boolean));
  const abandoned = [...startedSessions].filter((id) => !submittedSessions.has(id)).length;
  const abandonRate = startedSessions.size ? Math.round((abandoned / startedSessions.size) * 100) : 0;
  const countryStats = new Map<string, { visitors: Set<string>; stores: Set<string> }>();
  const ensureCountry = (code: string) => {
    if (!countryStats.has(code)) countryStats.set(code, { visitors: new Set(), stores: new Set() });
    return countryStats.get(code)!;
  };
  pageViews.forEach((event) => {
    const stats = ensureCountry(event.country_code || 'unknown');
    if (event.visitor_id) stats.visitors.add(event.visitor_id);
  });
  periodEvents.filter((event) => event.event_type === 'store' && event.entity_id).forEach((event) => {
    ensureCountry(event.country_code || 'unknown').stores.add(event.entity_id!);
  });
  const countries = [...countryStats.entries()]
    .map(([code, stats]) => ({ code, name: code === 'unknown' ? 'País no identificado' : (countryNames[code] || code), visitors: stats.visitors.size, stores: stats.stores.size }))
    .sort((a, b) => b.visitors - a.visitors || b.stores - a.stores);
  const storeEvents = periodEvents.filter((event) => event.event_type === 'store');
  const formatTime = (value: string) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const metricCard = (title: string, value: number | string, detail: string, icon: ReactNode) => (
    <div className="rounded-xl border border-black/10 bg-white p-4">
      <div className="flex items-center gap-2 text-xs text-[#5C5B57]">{icon}{title}</div>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{typeof value === 'number' ? asCount(value) : value}</p>
      <p className="mt-1 text-[11px] text-[#777]">{detail}</p>
    </div>
  );

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Analítica global de WhatsShop</h2>
          <p className="mt-1 text-xs text-[#5C5B57]">Tráfico, países, comercios y conversión de membresías de toda la plataforma.</p>
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Período de analítica" value={period} onChange={(event) => setPeriod(Number(event.target.value) as 7 | 30 | 90)} className="min-h-9 rounded-lg border border-black/15 bg-white px-3 text-xs">
            <option value={7}>Últimos 7 días</option><option value={30}>Últimos 30 días</option><option value={90}>Últimos 90 días</option>
          </select>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium ${connected ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
            <Radio className="h-3.5 w-3.5" /> {connected ? 'En vivo' : 'Conectando…'}
          </span>
        </div>
      </div>

      {loading ? <p className="rounded-xl border border-black/10 bg-white p-5 text-sm text-[#777]">Cargando analítica global…</p> : <>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {metricCard('Visitas de página', pageViews.length, 'Vistas registradas en el período', <Eye className="h-4 w-4" />)}
          {metricCard('Visitantes únicos', uniqueVisitors, 'Sesiones distintas identificadas', <Users className="h-4 w-4" />)}
          {metricCard('Visitantes ahora', visitors.length, 'Sesiones conectadas en tiempo real', <Radio className="h-4 w-4" />)}
          {metricCard('Eventos de comercios', storeEvents.length, 'Altas y modificaciones registradas', <Store className="h-4 w-4" />)}
        </div>

        <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><CreditCard className="h-4 w-4" /> Embudo de membresías</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-[11px] text-[#666]">Planes seleccionados</p><p className="mt-1 text-xl font-semibold">{asCount(selectedPlans.length)}</p></div>
            <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-[11px] text-[#666]">Checkout iniciado</p><p className="mt-1 text-xl font-semibold">{asCount(startedSessions.size)}</p></div>
            <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-[11px] text-[#666]">Solicitudes enviadas</p><p className="mt-1 text-xl font-semibold">{asCount(paymentSubmissions.length)}</p></div>
            <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-[11px] text-[#666]">Membresías aprobadas</p><p className="mt-1 text-xl font-semibold">{asCount(paidMemberships.length)}</p></div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-3 text-xs">
            <span className="inline-flex items-center gap-2 text-[#5C5B57]"><TrendingDown className="h-4 w-4" /> Posibles abandonos del proceso</span>
            <strong>{asCount(abandoned)} · {abandonRate}% de sesiones que iniciaron el checkout</strong>
          </div>
          <p className="text-[10px] text-[#888]">El abandono se estima por sesión: inicio de checkout sin envío de solicitud. No equivale a un pago rechazado ni a un carrito de productos.</p>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2"><Globe2 className="h-4 w-4" /> Visitantes por país</h3>
            {countries.length === 0 ? <p className="py-4 text-xs text-[#777]">Todavía no hay datos por país en este período.</p> : <>
              <div className="grid grid-cols-[1fr_72px_72px] gap-2 border-b border-black/10 pb-2 text-[10px] font-semibold text-[#777]"><span>País</span><span className="text-right">Visitantes</span><span className="text-right">Tiendas</span></div>
              <div className="space-y-2 max-h-[360px] overflow-y-auto">
                {countries.map((country) => <div key={country.code} className="grid grid-cols-[1fr_72px_72px] gap-2 border-b border-black/5 pb-2 text-xs"><span>{country.name}</span><strong className="text-right tabular-nums">{asCount(country.visitors)}</strong><strong className="text-right tabular-nums">{asCount(country.stores)}</strong></div>)}
              </div>
            </>}
            <p className="text-[10px] text-[#888]">El país se identifica con el código telefónico declarado por la cuenta o tienda cuando está disponible. Las visitas anónimas pueden figurar como no identificadas. Las tiendas se cuentan de forma única.</p>
          </div>
          <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2"><Activity className="h-4 w-4" /> Personas navegando ahora</h3>
            {visitors.length === 0 ? <p className="text-xs text-[#777] py-4">No hay visitantes conectados en este momento.</p> : <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {visitors.map((visitor, index) => <div key={visitor.visitor_id || index} className="flex items-center justify-between gap-3 border-b border-black/5 pb-2 text-xs"><span className="min-w-0 truncate">{visitor.route || '/'}</span><span className="shrink-0 text-[#777]">{visitor.role === 'merchant' ? 'Comercio' : visitor.role === 'agent' ? 'Agente' : 'Visitante'}</span></div>)}
            </div>}
          </div>
        </div>

        <div className="rounded-xl border border-black/10 bg-white p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><Activity className="h-4 w-4" /> Registro global en tiempo real</h3>
          {periodEvents.length === 0 ? <p className="text-xs text-[#777] py-4">Todavía no hay eventos registrados.</p> : <div className="space-y-2 max-h-[420px] overflow-y-auto">
            {periodEvents.slice(0, 100).map((event) => <div key={event.id} className="flex items-start justify-between gap-3 border-b border-black/5 pb-2 text-xs"><div className="min-w-0"><p className="font-medium">{labels[event.event_type] || event.event_type}</p>{event.route && <p className="mt-0.5 text-[#777] truncate">{event.route}</p>}</div><time className="shrink-0 text-[#777] tabular-nums">{formatTime(event.created_at)}</time></div>)}
          </div>}
        </div>
      </>}
    </section>
  );
}
