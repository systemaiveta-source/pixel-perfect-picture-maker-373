import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';

type InstallRow = {
  id: string;
  os: string;
  browser: string;
  app_scope: string;
  install_source: string;
  installed_at: string;
};

export function PwaInstallAnalytics() {
  const [rows, setRows] = useState<InstallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const pageSize = 1000;
      const all: InstallRow[] = [];
      let from = 0;
      while (true) {
        const { data, error: queryError } = await supabase
          .from('pwa_install_events')
          .select('id,os,browser,app_scope,install_source,installed_at')
          .order('installed_at', { ascending: false })
          .range(from, from + pageSize - 1);
        if (queryError) throw queryError;
        const page = (data || []) as InstallRow[];
        all.push(...page);
        if (page.length < pageSize) break;
        from += pageSize;
      }
      setRows(all);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las instalaciones.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const channel = supabase.channel('pwa-install-analytics')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'pwa_install_events' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const byOs = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((row) => counts.set(row.os, (counts.get(row.os) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  const byBrowser = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((row) => counts.set(row.browser, (counts.get(row.browser) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 bg-white p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-800"><Download className="h-5 w-5" /></span>
          <div><h2 className="text-sm font-semibold">Instalaciones de WhatsShop</h2><p className="text-xs text-[#5C5B57]">Registros únicos de aplicaciones instaladas y detectadas.</p></div>
        </div>
        <button type="button" onClick={() => { setLoading(true); void load(); }} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-black/15 px-3 text-xs font-medium"><RefreshCw className="h-3.5 w-3.5" />Actualizar</button>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-black/10 bg-white p-4"><p className="text-xs text-[#5C5B57]">Instalaciones registradas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{rows.length}</p></div>
        <div className="rounded-xl border border-black/10 bg-white p-4"><p className="text-xs text-[#5C5B57]">Android</p><p className="mt-1 text-2xl font-semibold tabular-nums">{rows.filter((row) => row.os === 'Android').length}</p></div>
        <div className="rounded-xl border border-black/10 bg-white p-4"><p className="text-xs text-[#5C5B57]">iOS</p><p className="mt-1 text-2xl font-semibold tabular-nums">{rows.filter((row) => row.os === 'iOS').length}</p></div>
        <div className="rounded-xl border border-black/10 bg-white p-4"><p className="text-xs text-[#5C5B57]">Otras plataformas</p><p className="mt-1 text-2xl font-semibold tabular-nums">{rows.filter((row) => !['Android','iOS'].includes(row.os)).length}</p></div>
      </div>
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
      {loading ? <p className="rounded-lg border border-black/10 bg-white p-5 text-xs text-[#5C5B57]">Cargando estadísticas…</p> : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-black/10 bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold">Instalaciones por sistema operativo</h3>
            {byOs.length ? <ul className="space-y-3">{byOs.map(([name, count]) => <li key={name} className="flex items-center justify-between gap-3 text-xs"><span>{name}</span><span className="font-semibold tabular-nums">{count} ({rows.length ? Math.round(count / rows.length * 100) : 0}%)</span></li>)}</ul> : <p className="text-xs text-[#5C5B57]">Todavía no hay instalaciones registradas.</p>}
          </div>
          <div className="rounded-xl border border-black/10 bg-white p-4">
            <h3 className="mb-3 text-sm font-semibold">Instalaciones por navegador</h3>
            {byBrowser.length ? <ul className="space-y-3">{byBrowser.map(([name, count]) => <li key={name} className="flex items-center justify-between gap-3 text-xs"><span>{name}</span><span className="font-semibold tabular-nums">{count}</span></li>)}</ul> : <p className="text-xs text-[#5C5B57]">Sin datos todavía.</p>}
          </div>
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-[#686761]">Las instalaciones anteriores se registran cuando la PWA ya instalada vuelve a abrirse. iOS no informa siempre la fecha exacta de instalación; esos casos se identifican como instalación detectada. No se recopilan nombres, correos ni números telefónicos.</p>
    </section>
  );
}
