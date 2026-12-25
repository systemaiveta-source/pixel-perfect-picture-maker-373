import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, MapPin, RefreshCw, Users, Wifi, WifiOff } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Agent = { id: string; user_id: string; name: string; email: string; phone: string | null; status: string };
type Point = { id: string; session_id: string; user_id: string; latitude: number; longitude: number; accuracy_meters: number | null; recorded_at: string };
type Session = { id: string; user_id: string; started_at: string; ended_at: string | null; status: string; last_seen_at: string | null };
type Entry = { agent: Agent; session: Session; point: Point; online: boolean };

const TILE = 256;
function project(lat: number, lon: number, zoom: number) {
  const scale = 2 ** zoom;
  const safeLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sin = Math.sin(safeLat * Math.PI / 180);
  return { x: ((lon + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}
function mapLayout(entries: Entry[]) {
  if (!entries.length) {
    const p = project(12.8654, -85.2072, 7);
    return { zoom: 7, minX: Math.floor(p.x) - 2, minY: Math.floor(p.y) - 1 };
  }
  let zoom = 14, minX = 0, minY = 0;
  for (; zoom >= 3; zoom--) {
    const points = entries.map(e => project(e.point.latitude, e.point.longitude, zoom));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    if (Math.max(...xs) - Math.min(...xs) <= 3.2 && Math.max(...ys) - Math.min(...ys) <= 1.25) {
      minX = Math.floor((Math.min(...xs) + Math.max(...xs)) / 2) - 2;
      minY = Math.floor((Math.min(...ys) + Math.max(...ys)) / 2) - 1;
      break;
    }
  }
  return { zoom: Math.max(3, zoom), minX, minY };
}
function NationalMap({ entries, selected, onSelect }: { entries: Entry[]; selected: string; onSelect: (id: string) => void }) {
  const layout = useMemo(() => mapLayout(entries), [entries]);
  const world = 2 ** layout.zoom;
  const tiles = Array.from({ length: 8 }, (_, i) => {
    const col = i % 4, row = Math.floor(i / 4), rawX = layout.minX + col;
    return { x: ((rawX % world) + world) % world, y: layout.minY + row, col, row };
  });
  return <div className="relative h-[420px] w-full overflow-hidden rounded-xl border border-[#D9E3DB] bg-[#E8EFE8] sm:h-[520px]">
    <svg viewBox="0 0 1024 512" preserveAspectRatio="xMidYMid meet" className="h-full w-full" role="img" aria-label="Mapa nacional con todos los agentes conectados">
      <rect width="1024" height="512" fill="#E8EFE8" />
      {tiles.filter(t => t.y >= 0 && t.y < world).map(t => <image key={t.col + '-' + t.row} href={`https://tile.openstreetmap.org/${layout.zoom}/${t.x}/${t.y}.png`} x={t.col * TILE} y={t.row * TILE} width={TILE} height={TILE} />)}
      {entries.map(e => {
        const p = project(e.point.latitude, e.point.longitude, layout.zoom);
        const x = (p.x - layout.minX) * TILE, y = (p.y - layout.minY) * TILE;
        const active = selected === e.agent.user_id;
        return <g key={e.agent.user_id} onClick={() => onSelect(e.agent.user_id)} className="cursor-pointer">
          <title>{e.agent.name} · {e.online ? 'En línea' : 'Sin señal reciente'}</title>
          <circle cx={x} cy={y} r={active ? 21 : 18} fill={e.online ? '#176B43' : '#64748B'} stroke="white" strokeWidth="4" />
          <image href="/whatsshop-app-icon.svg" x={x - 13} y={y - 13} width="26" height="26" />
          <rect x={x - 76} y={y + 23} width="152" height="24" rx="12" fill="white" stroke={active ? '#176B43' : '#CBD5D0'} strokeWidth={active ? 2 : 1} />
          <text x={x} y={y + 39} textAnchor="middle" fontSize="11" fontWeight="700" fill="#173B29">{e.agent.name.length > 22 ? e.agent.name.slice(0, 20) + '…' : e.agent.name}</text>
          <circle cx={x + 14} cy={y - 14} r="5" fill={e.online ? '#22C55E' : '#F59E0B'} stroke="white" strokeWidth="2" />
        </g>;
      })}
    </svg>
    <div className="absolute bottom-2 left-2 rounded bg-white/95 px-2 py-1 text-[10px] text-slate-600 shadow-sm">Mapa © OpenStreetMap</div>
    <div className="absolute right-2 top-2 flex gap-3 rounded-lg bg-white/95 px-3 py-2 text-[10px] shadow-sm"><span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-emerald-700" />En línea</span><span className="inline-flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-slate-500" />Sin señal</span></div>
    {!entries.length && <div className="absolute inset-0 flex items-center justify-center bg-white/35 text-sm text-slate-600">Esperando la primera ubicación GPS de hoy…</div>}
  </div>;
}

export function PromoterLocationTrackingAdmin() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setLoading(true); setError('');
    // A work shift remains active across midnight until the agent ends it.
    // Do not discard connected agents just because their shift began yesterday.
    const [a, s] = await Promise.all([
      supabase.from('sales_agents').select('id,user_id,name,email,phone,status').eq('status', 'active').order('name'),
      supabase.from('promoter_location_sessions').select('id,user_id,started_at,ended_at,status,last_seen_at').eq('status', 'active').order('started_at', { ascending: false }),
    ]);
    if (a.error || s.error) { setError(a.error?.message || s.error?.message || 'No se pudo cargar el seguimiento.'); setLoading(false); return; }
    const active = (s.data || []) as Session[];
    let nextPoints: Point[] = [];
    if (active.length) {
      // Fetch the latest points for active shifts regardless of calendar date.
      const p = await supabase.from('promoter_location_points').select('id,session_id,user_id,latitude,longitude,accuracy_meters,recorded_at').in('session_id', active.map(x => x.id)).order('recorded_at', { ascending: false }).limit(3000);
      if (p.error) { setError(p.error.message); setLoading(false); return; }
      nextPoints = (p.data || []) as Point[];
    }
    const nextAgents = (a.data || []) as Agent[];
    setAgents(nextAgents); setSessions(active); setPoints(nextPoints);
    setSelected(current => current && nextAgents.some(agent => agent.user_id === current) ? current : nextAgents[0]?.user_id || '');
    setNow(Date.now()); setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 20000);
    const channel = supabase.channel('sales-agent-national-live-map')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promoter_location_points' }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promoter_location_sessions' }, () => { void load(); })
      .subscribe();
    return () => { window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [load]);

  const entries = useMemo<Entry[]>(() => {
    const latest = new Map<string, Point>();
    for (const p of points) if (!latest.has(p.session_id)) latest.set(p.session_id, p);
    return sessions.flatMap(session => {
      const agent = agents.find(a => a.user_id === session.user_id);
      const point = latest.get(session.id);
      if (!agent || !point) return [];
      const heartbeat = session.last_seen_at || point.recorded_at;
      return [{ agent, session, point, online: now - new Date(heartbeat).getTime() < 120000 }];
    });
  }, [agents, sessions, points, now]);

  const chosen = entries.find(e => e.agent.user_id === selected);
  const history = useMemo(() => chosen ? points.filter(p => p.session_id === chosen.session.id).slice(0, 10) : [], [points, chosen?.session.id]);
  const online = entries.filter(e => e.online).length;
  const lost = entries.length - online;
  const waiting = Math.max(0, sessions.length - entries.length);

  return <section className="space-y-4 rounded-xl border border-emerald-800/20 bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="inline-flex items-center gap-2 text-sm font-semibold"><Activity className="h-4 w-4 text-emerald-700" />Mapa nacional de agentes en tiempo real</h3><p className="mt-1 text-xs text-[#5C5B57]">Todos los agentes con jornada GPS activa aparecen juntos, incluso si comenzaron su jornada otro día. Las posiciones se actualizan automáticamente.</p></div><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-xs disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />Actualizar</button></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div className="rounded-lg bg-[#F3F7F3] p-3"><p className="text-[11px] text-slate-500">Jornadas activas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{sessions.length}</p></div>
      <div className="rounded-lg bg-[#F3F7F3] p-3"><p className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Wifi className="h-3 w-3" />En línea</p><p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700">{online}</p></div>
      <div className="rounded-lg bg-[#F3F7F3] p-3"><p className="inline-flex items-center gap-1 text-[11px] text-slate-500"><WifiOff className="h-3 w-3" />Sin señal reciente</p><p className="mt-1 text-2xl font-semibold tabular-nums">{lost}</p></div>
      <div className="rounded-lg bg-[#F3F7F3] p-3"><p className="inline-flex items-center gap-1 text-[11px] text-slate-500"><Users className="h-3 w-3" />Esperando GPS</p><p className="mt-1 text-2xl font-semibold tabular-nums">{waiting}</p></div>
    </div>
    <NationalMap entries={entries} selected={selected} onSelect={setSelected} />
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="space-y-2"><div className="flex items-center justify-between"><h4 className="text-xs font-semibold">Agentes de la jornada ({sessions.length})</h4><span className="text-[10px] text-slate-500">Selecciona para ver detalles</span></div>
        {!sessions.length && <p className="rounded-lg bg-[#F7F7F5] p-3 text-xs text-[#5C5B57]">Todavía no hay agentes con jornada GPS activa hoy.</p>}
        {sessions.map(session => {
          const agent = agents.find(a => a.user_id === session.user_id);
          const entry = entries.find(e => e.session.id === session.id);
          if (!agent) return null;
          return <button key={session.id} type="button" onClick={() => setSelected(agent.user_id)} className={`flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left ${selected === agent.user_id ? 'border-emerald-700 bg-emerald-50' : 'border-black/10 bg-white'}`}>
            <span className="flex min-w-0 items-center gap-2"><img src="/whatsshop-app-icon.svg" alt="WhatsShop" className="h-9 w-9 shrink-0 rounded-full border border-emerald-800/15 bg-white p-1" /><span className="min-w-0"><span className="block truncate text-xs font-semibold">{agent.name}</span><span className="block truncate text-[10px] text-slate-500">{agent.email}</span></span></span>
            <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${entry?.online ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{entry ? (entry.online ? 'En línea' : 'Sin señal') : 'Esperando GPS'}</span>
          </button>;
        })}
      </div>
      <div className="space-y-3 rounded-lg border border-black/10 bg-[#FAFBFA] p-3"><h4 className="text-xs font-semibold">Información del agente seleccionado</h4>
        {chosen ? <><div className="flex items-center gap-3"><img src="/whatsshop-app-icon.svg" alt="WhatsShop" className="h-11 w-11 rounded-full border border-emerald-800/15 bg-white p-1" /><div className="min-w-0"><p className="truncate text-sm font-semibold">{chosen.agent.name}</p><p className="truncate text-xs text-slate-500">{chosen.agent.email}</p></div></div>
          <div className="grid grid-cols-2 gap-2 text-xs"><p><span className="text-slate-500">Teléfono:</span><br />{chosen.agent.phone || 'No registrado'}</p><p><span className="text-slate-500">Estado GPS:</span><br />{chosen.online ? 'En línea' : 'Sin señal reciente'}</p><p><span className="text-slate-500">Inicio jornada:</span><br />{new Date(chosen.session.started_at).toLocaleTimeString()}</p><p><span className="text-slate-500">Última señal:</span><br />{chosen.session.last_seen_at ? new Date(chosen.session.last_seen_at).toLocaleTimeString() : 'Sin señal'}</p><p><span className="text-slate-500">Precisión GPS:</span><br />{chosen.point.accuracy_meters == null ? 'No disponible' : '±' + Math.round(chosen.point.accuracy_meters) + ' m'}</p><p><span className="text-slate-500">Última posición:</span><br />{new Date(chosen.point.recorded_at).toLocaleTimeString()}</p></div>
          <a href={`https://www.google.com/maps/search/?api=1&query=${chosen.point.latitude},${chosen.point.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 underline"><MapPin className="h-3.5 w-3.5" />Abrir ubicación en Google Maps</a>
          {history.length > 0 && <div className="space-y-1 border-t border-black/10 pt-2"><p className="text-[11px] font-semibold">Últimos puntos de recorrido</p>{history.map(p => <p key={p.id} className="text-[10px] text-slate-600">{new Date(p.recorded_at).toLocaleTimeString()} · {p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</p>)}</div>}
        </> : <p className="text-xs text-slate-500">Selecciona un agente con ubicación disponible para consultar sus datos.</p>}
      </div>
    </div>
    {loading && <p className="text-[11px] text-slate-500">Sincronizando ubicaciones…</p>}
  </section>;
}
