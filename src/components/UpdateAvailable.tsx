import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

type ReleaseNote = { version: string; date: string; title: string; changes: string[] };

export function UpdateAvailable() {
  const [open, setOpen] = useState(false);
  const [releases, setReleases] = useState<ReleaseNote[]>([]);
  const [loading, setLoading] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      setLoading(true);
      try {
        const response = await fetch('/updates.json', { cache: 'no-store' });
        if (!response.ok) throw new Error('No se pudo cargar el historial.');
        const data = await response.json() as ReleaseNote[];
        if (active) setReleases(Array.isArray(data) ? data : []);
      } catch (error) {
        console.warn('WhatsShop update history unavailable:', error);
      } finally {
        if (active) setLoading(false);
      }
    };
    const inspect = async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration('/');
        if (registration && active && registration.waiting && navigator.serviceWorker.controller) setWaitingWorker(registration.waiting);
      } catch (error) { console.warn('WhatsShop update inspection failed:', error); }
    };
    };
    const verifyAdmin = async () => {
      try {
        const { data, error } = await supabase.rpc('is_platform_admin');
        const allowed = !error && data === true;
        if (!active) return;
        setIsPlatformAdmin(allowed);
        if (!allowed) { setReleases([]); setOpen(false); return; }
        await loadHistory();
        if ('serviceWorker' in navigator) await inspect();
      } catch {
        if (active) { setIsPlatformAdmin(false); setReleases([]); setOpen(false); }
      }
    };
    const handleControllerChange = () => { setWaitingWorker(null); setUpdating(false); };
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    const { data: authListener } = supabase.auth.onAuthStateChange(() => {
      queueMicrotask(() => { void verifyAdmin(); });
    });
    void verifyAdmin();
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  const applyUpdate = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    waitingWorker.postMessage({ type: 'WHATSSHOP_SKIP_WAITING' });
  };

  if (!isPlatformAdmin) return null;

  return (
    <>
      <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}
        aria-label="Ver historial de actualizaciones de WhatsShop"
        className="fixed bottom-3 left-3 z-[70] min-h-10 rounded-full border border-[#DCE8DA] bg-white/95 px-4 text-xs font-bold text-[#263329] shadow-lg backdrop-blur dark:border-white/15 dark:bg-[#18221d]/95 dark:text-[#F2F5F2]">
        Novedades{releases.length ? ' · ' + releases.length : ''}
      </button>
      {open && (
        <section role="dialog" aria-modal="false" aria-label="Historial de actualizaciones"
          className="fixed bottom-16 left-3 z-[80] max-h-[min(70vh,36rem)] w-[min(24rem,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl border border-[#DCE8DA] bg-white p-4 shadow-2xl dark:border-white/15 dark:bg-[#18221d]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-[#263329] dark:text-[#F2F5F2]">Actualizaciones de WhatsShop</h2>
              <p className="mt-1 text-xs text-[#68746A] dark:text-[#B7C2BA]">Historial de mejoras registradas. Las apps se actualizan automáticamente; no necesitas borrar la caché.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar historial" className="min-h-8 min-w-8 rounded-lg text-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10">×</button>
          </div>
          {waitingWorker && <div className="mt-3 rounded-xl bg-emerald-50 p-3 dark:bg-emerald-900/20">
            <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">Hay una actualización lista</p>
            <button type="button" onClick={applyUpdate} disabled={updating} className="mt-2 min-h-9 w-full rounded-lg bg-[#267A45] px-3 text-sm font-bold text-white disabled:opacity-60">{updating ? 'Actualizando…' : 'Actualizar ahora'}</button>
          </div>}
          {loading ? <p className="py-5 text-sm text-slate-500">Cargando historial…</p> : releases.length === 0 ? <p className="py-5 text-sm text-slate-500">Aún no hay actualizaciones registradas.</p> : (
            <ol className="mt-4 space-y-4">{releases.map(release => <li key={release.version} className="border-l-2 border-emerald-500 pl-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">{release.date} · {release.version}</p>
              <h3 className="mt-1 text-sm font-bold text-[#263329] dark:text-[#F2F5F2]">{release.title}</h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-5 text-[#68746A] dark:text-[#B7C2BA]">{release.changes.map(change => <li key={change}>{change}</li>)}</ul>
            </li>)}</ol>
          )}
        </section>
      )}
    </>
  );
}
