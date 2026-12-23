import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ExternalLink, MapPin, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Agent = { id: string; user_id: string; name: string; email: string; status: string };
type Point = { id: string; session_id: string; user_id: string; latitude: number; longitude: number; accuracy_meters: number | null; recorded_at: string };
type Session = { id: string; user_id: string; started_at: string; ended_at: string | null; status: string; last_seen_at: string | null };

export function PromoterLocationTrackingAdmin() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [points, setPoints] = useState<Point[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const [a, s, p] = await Promise.all([
      supabase.from('sales_agents').select('id,user_id,name,email,status').order('name'),
      supabase.from('promoter_location_sessions').select('id,user_id,started_at,ended_at,status,last_seen_at').order('started_at', { ascending: false }).limit(300),
      supabase.from('promoter_location_points').select('id,session_id,user_id,latitude,longitude,accuracy_meters,recorded_at').order('recorded_at', { ascending: false }).limit(1000),
    ]);
    if (a.error || s.error || p.error) setError(a.error?.message || s.error?.message || p.error?.message || 'No se pudo cargar el seguimiento.');
    else {
      setAgents((a.data || []) as Agent[]);
      setSessions((s.data || []) as Session[]);
      setPoints((p.data || []) as Point[]);
      if ((!selected || !a.data?.some(agent => agent.user_id === selected)) && a.data?.length) setSelected(a.data[0].user_id);
    }
    setLoading(false);
  }, [selected]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const channel = supabase.channel('sales-agent-location-admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promoter_location_points' }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'promoter_location_sessions' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const selectedAgent = agents.find(agent => agent.user_id === selected);
  const activeSession = sessions.find(item => item.user_id === selected && item.status === 'active');
  const latest = useMemo(() => points.find(point => point.user_id === selected && (!activeSession || point.session_id === activeSession.id)), [points, selected, activeSession?.id]);
  const selectedPoints = points.filter(point => point.user_id === selected && (!activeSession || point.session_id === activeSession.id));
  const heartbeatAt = activeSession?.last_seen_at || latest?.recorded_at || null;
  const isFresh = heartbeatAt ? now - new Date(heartbeatAt).getTime() < 120000 : false;
  const mapUrl = latest ? 'https://maps.google.com/maps?q=' + latest.latitude + ',' + latest.longitude + '&z=16&output=embed' : '';
  const mapsLink = latest ? 'https://www.google.com/maps/search/?api=1&query=' + latest.latitude + ',' + latest.longitude : '';

  return <section className="rounded-xl border border-emerald-800/20 bg-white p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold inline-flex items-center gap-2"><Activity className="h-4 w-4 text-emerald-700"/>Seguimiento GPS de todos los agentes</h3><p className="mt-1 text-xs text-[#5C5B57]">Todos los agentes registrados aparecen aquí. La ubicación se actualiza cuando el agente está conectado y autorizó el GPS del dispositivo.</p></div><button type="button" onClick={() => void load()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button></div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p>}
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="space-y-2">
        <label className="block text-xs font-semibold">Seleccionar agente
          <select value={selected} onChange={e => setSelected(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm">
            {agents.map(agent => <option key={agent.user_id} value={agent.user_id}>{agent.name} · {agent.status}</option>)}
          </select>
        </label>
        {!agents.length && <p className="rounded-lg bg-[#F7F7F5] p-3 text-xs text-[#5C5B57]">Todavía no hay agentes registrados.</p>}
        {selectedAgent && <div className="rounded-lg bg-[#F7F7F5] p-3 text-xs space-y-1"><p className="font-semibold">{selectedAgent.name}</p><p>{selectedAgent.email}</p><p>Estado de cuenta: {selectedAgent.status}</p><p>Seguimiento GPS: {activeSession ? (isFresh ? 'En línea' : 'Sin señal reciente') : latest ? 'Última ubicación recibida; sin sesión activa' : 'Sin señal GPS (permiso pendiente o agente desconectado)'}</p><p>Última señal del dispositivo: {heartbeatAt ? new Date(heartbeatAt).toLocaleString() : 'Sin registros'}</p><p>Última posición GPS: {latest ? new Date(latest.recorded_at).toLocaleString() : 'Sin registros'}</p><p>Precisión GPS: {latest?.accuracy_meters == null ? 'No disponible' : '±' + Math.round(latest.accuracy_meters) + ' m'}</p><p>Puntos de recorrido: {selectedPoints.length}</p></div>}
        {mapsLink && <a href={mapsLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-800 underline">Abrir ubicación en Google Maps <ExternalLink className="h-3.5 w-3.5"/></a>}
      </div>
      <div className="min-h-64 overflow-hidden rounded-lg border bg-slate-50">
        {mapUrl ? <iframe title="Ubicación GPS del agente en Google Maps" src={mapUrl} className="h-72 w-full border-0" loading="lazy" referrerPolicy="no-referrer"/> : <div className="flex h-72 items-center justify-center text-xs text-slate-500"><MapPin className="mr-2 h-4 w-4"/>Este agente todavía no ha compartido su ubicación.</div>}
      </div>
    </div>
    {selectedPoints.length > 0 && <section className="rounded-lg border border-black/10 p-3 space-y-2"><h4 className="text-xs font-semibold">Recorrido reciente ({selectedPoints.length} puntos recibidos)</h4><ol className="space-y-1">{selectedPoints.slice(0, 10).map((point, index) => <li key={point.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-black/5 pt-2 text-[11px]"><span>{index + 1}. {new Date(point.recorded_at).toLocaleString()} · {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}{point.accuracy_meters == null ? '' : ' · ±' + Math.round(point.accuracy_meters) + ' m'}</span><a href={'https://www.google.com/maps/search/?api=1&query=' + point.latitude + ',' + point.longitude} target="_blank" rel="noreferrer" className="font-semibold text-emerald-800 underline">Ver punto</a></li>)}</ol></section>}
    {loading && <p className="text-xs text-slate-500">Actualizando posiciones…</p>}
  </section>;
}
