import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, MapPin, Navigation } from 'lucide-react';
import { supabase } from '../lib/supabase';

type SessionRow = { id: string; started_at: string; status: string; last_seen_at: string | null };

export function PromoterLocationTracker({ userId }: { userId: string }) {
  const [session, setSession] = useState<SessionRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Al iniciar tu sesión de agente, WhatsShop solicitará permiso para compartir tu ubicación GPS con administración.');
  const watchId = useRef<number | null>(null);
  const lastWriteAt = useRef(0);
  const starting = useRef(false);

  const stopWatch = useCallback(() => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
  }, []);

  const writePosition = useCallback(async (position: GeolocationPosition, activeSession: SessionRow) => {
    const now = Date.now();
    if (now - lastWriteAt.current < 8000) return;
    lastWriteAt.current = now;
    const { latitude, longitude, accuracy, speed, heading } = position.coords;
    const recordedAt = new Date(position.timestamp || now).toISOString();
    const { error: pointError } = await supabase.from('promoter_location_points').insert({
      session_id: activeSession.id,
      user_id: userId,
      latitude,
      longitude,
      accuracy_meters: Number.isFinite(accuracy) ? accuracy : null,
      speed_mps: speed == null ? null : speed,
      heading_degrees: heading == null ? null : heading,
      recorded_at: recordedAt,
    });
    if (pointError) {
      setMessage('No se pudo guardar la ubicación: ' + pointError.message);
      return;
    }
    await supabase.from('promoter_location_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', activeSession.id).eq('status', 'active');
    setMessage('Seguimiento GPS activo. Tu ubicación se comparte con administración mientras estés conectado como agente.');
  }, [userId]);

  const startWatch = useCallback((activeSession: SessionRow) => {
    if (!navigator.geolocation) {
      setMessage('Este dispositivo o navegador no ofrece geolocalización.');
      return;
    }
    stopWatch();
    watchId.current = navigator.geolocation.watchPosition(
      position => { void writePosition(position, activeSession); },
      error => setMessage(error.code === error.PERMISSION_DENIED
        ? 'Permiso GPS denegado. Debes permitir la ubicación del dispositivo para que administración pueda monitorear tu jornada.'
        : 'Se perdió temporalmente la señal GPS. Administración verá la última posición recibida.'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  }, [stopWatch, writePosition]);

  const beginTracking = useCallback(async () => {
    if (starting.current) return;
    if (!navigator.geolocation) {
      setMessage('Este dispositivo o navegador no ofrece geolocalización.');
      return;
    }
    starting.current = true;
    setBusy(true);
    setMessage('Solicitando permiso GPS y activando seguimiento…');
    navigator.geolocation.getCurrentPosition(async position => {
      try {
        const { data: agent, error: agentError } = await supabase.from('sales_agents')
          .select('id').eq('user_id', userId).eq('status', 'active').single();
        if (agentError || !agent) throw new Error('No se encontró una cuenta de agente activa para esta sesión.');
        const { error: closeError } = await supabase.from('promoter_location_sessions')
          .update({ status: 'completed', ended_at: new Date().toISOString(), last_seen_at: new Date().toISOString() })
          .eq('user_id', userId).eq('status', 'active');
        if (closeError) throw closeError;
        const { data: inserted, error } = await supabase.from('promoter_location_sessions')
          .insert({ user_id: userId, agent_id: agent.id, status: 'active', started_at: new Date().toISOString(), last_seen_at: new Date().toISOString() })
          .select('id,started_at,status,last_seen_at').single();
        if (error || !inserted) throw error || new Error('No se pudo iniciar el seguimiento GPS.');
        const activeSession = inserted as SessionRow;
        setSession(activeSession);
        await writePosition(position, activeSession);
        setMessage('Seguimiento GPS activo. Tu ubicación se comparte con administración mientras estés conectado como agente.');
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'No se pudo activar el seguimiento GPS.');
      } finally {
        starting.current = false;
        setBusy(false);
      }
    }, error => {
      setMessage(error.code === error.PERMISSION_DENIED
        ? 'Permiso GPS pendiente o denegado. Activa la ubicación del dispositivo y pulsa “Reintentar GPS”.'
        : 'No se pudo obtener la ubicación. Comprueba la señal GPS y pulsa “Reintentar GPS”.');
      starting.current = false;
      setBusy(false);
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  }, [userId, writePosition]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error } = await supabase.from('promoter_location_sessions')
        .select('id,started_at,status,last_seen_at')
        .eq('user_id', userId).eq('status', 'active')
        .order('started_at', { ascending: false }).limit(1).maybeSingle();
      if (cancelled) return;
      if (error) {
        setMessage('No se pudo consultar el estado del GPS: ' + error.message);
        return;
      }
      if (data) {
        const lastSeen = data.last_seen_at ? new Date(data.last_seen_at).getTime() : new Date(data.started_at).getTime();
        if (Date.now() - lastSeen <= 120000) {
          setSession(data as SessionRow);
          return;
        }
        await supabase.from('promoter_location_sessions')
          .update({ status: 'completed', ended_at: new Date().toISOString() }).eq('id', data.id);
      }
      if (!cancelled) void beginTracking();
    };
    void load();
    return () => { cancelled = true; stopWatch(); };
  }, [userId, beginTracking, stopWatch]);

  useEffect(() => {
    if (session?.status !== 'active') return;
    startWatch(session);
    const heartbeat = window.setInterval(() => {
      void supabase.from('promoter_location_sessions').update({ last_seen_at: new Date().toISOString() }).eq('id', session.id).eq('status', 'active');
    }, 30000);
    return () => { window.clearInterval(heartbeat); stopWatch(); };
  }, [session?.id, session?.status, startWatch, stopWatch]);

  return <section className="rounded-xl border border-emerald-800/20 bg-white p-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="inline-flex items-center gap-2 text-sm font-semibold"><Activity className="h-4 w-4 text-emerald-700"/>Seguimiento GPS obligatorio de agente</h2>
        <p className="mt-1 text-xs text-[#5C5B57]">{session ? 'Seguimiento activo · ubicación compartida con administración.' : 'Todos los agentes activos están incluidos en el monitoreo. Se requiere permiso de ubicación del dispositivo.'}</p></div>
      {!session && <button type="button" disabled={busy} onClick={() => void beginTracking()} className="inline-flex items-center gap-2 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Navigation className="h-3.5 w-3.5"/>{busy ? 'Activando…' : 'Reintentar GPS'}</button>}
    </div>
    {message && <p role="status" aria-live="polite" className="text-xs text-[#526452]"><MapPin className="mr-1 inline h-3.5 w-3.5"/>{message}</p>}
    <p className="text-[11px] text-[#788578]">El GPS se activa al abrir tu panel de agente, sujeto al permiso del navegador y a que el dispositivo mantenga la ubicación habilitada. Si se pierde la señal o se cierra el navegador, administración verá la última posición y el estado sin señal.</p>
  </section>;
}
