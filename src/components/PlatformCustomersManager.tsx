import { Download, Search, Users, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

interface PlatformCustomer {
  id: string; normalized_phone: string; phone: string; customer_name: string;
  first_seen_at: string; last_seen_at: string; total_orders: number; last_store_id: string | null;
}

export function PlatformCustomersManager() {
  const [customers, setCustomers] = useState<PlatformCustomer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const { data, error: queryError } = await supabase.from('platform_customers')
      .select('id,normalized_phone,phone,customer_name,first_seen_at,last_seen_at,total_orders,last_store_id')
      .order('last_seen_at', { ascending: false });
    if (queryError) setError('No se pudo cargar la base de clientes: ' + queryError.message);
    else setCustomers((data || []) as PlatformCustomer[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
    const channel = supabase.channel('platform-customers-admin')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_customers' }, () => void load())
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return customers;
    return customers.filter(item => item.customer_name.toLocaleLowerCase().includes(term) ||
      item.phone.toLocaleLowerCase().includes(term) || item.normalized_phone.includes(term.replace(/\\D/g, '')));
  }, [customers, search]);

  const exportCsv = () => {
    const quote = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const rows = [['Nombre', 'Teléfono', 'Primer registro', 'Última compra', 'Compras'],
      ...filtered.map(item => [item.customer_name, item.phone, item.first_seen_at, item.last_seen_at, item.total_orders])];
    const csv = '\uFEFF' + rows.map(row => row.map(quote).join(';')).join('\\r\\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'whatsshop-clientes.csv'; anchor.click();
    URL.revokeObjectURL(url);
  };
  const date = (value: string) => new Date(value).toLocaleString('es-NI', { dateStyle: 'medium', timeStyle: 'short' });

  return <section className="rounded-xl border border-black/10 bg-white p-4 sm:p-5 space-y-4">
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div><h2 className="text-sm font-semibold">Base de datos global de clientes</h2>
        <p className="mt-1 text-xs text-[#5C5B57]">Números registrados automáticamente al completar pedidos en cualquier tienda WhatsShop.</p></div>
      <div className="flex gap-2">
        <button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-xs"><RefreshCw className="h-4 w-4" />Actualizar</button>
        <button type="button" onClick={exportCsv} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"><Download className="h-4 w-4" />Exportar Excel/CSV</button>
      </div>
    </div>
    <div className="grid grid-cols-2 gap-3">
      <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-xs text-[#5C5B57]">Clientes registrados</p><p className="text-2xl font-semibold tabular-nums">{customers.length}</p></div>
      <div className="rounded-lg bg-[#FAF9F6] p-3"><p className="text-xs text-[#5C5B57]">Resultados</p><p className="text-2xl font-semibold tabular-nums">{filtered.length}</p></div>
    </div>
    <label className="relative block"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777]" />
      <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar por nombre o teléfono…" className="w-full rounded-lg border border-black/15 py-2.5 pl-9 pr-3 text-sm" /></label>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-800">{error}</p>}
    {loading ? <p className="py-8 text-center text-xs text-[#5C5B57]">Cargando clientes…</p> : filtered.length === 0 ?
      <div className="py-10 text-center"><Users className="mx-auto mb-2 h-8 w-8 text-[#777]" /><p className="text-xs text-[#5C5B57]">Todavía no hay clientes con teléfono registrado.</p></div> :
      <div className="overflow-x-auto rounded-lg border border-black/10"><table className="w-full min-w-[720px] text-left text-xs">
        <thead className="bg-[#FAF9F6] text-[#5C5B57]"><tr><th className="p-3">Cliente</th><th className="p-3">Teléfono</th><th className="p-3">Primer registro</th><th className="p-3">Última compra</th><th className="p-3 text-right">Compras</th></tr></thead>
        <tbody>{filtered.map(item => <tr key={item.id} className="border-t border-black/5"><td className="p-3 font-medium">{item.customer_name || 'Sin nombre'}</td><td className="p-3 font-mono-num">{item.phone}</td><td className="p-3">{date(item.first_seen_at)}</td><td className="p-3">{date(item.last_seen_at)}</td><td className="p-3 text-right tabular-nums">{item.total_orders}</td></tr>)}</tbody>
      </table></div>}
    <p className="text-[11px] text-[#777]">Acceso exclusivo del Admin General. Los números se consolidan por su versión normalizada para evitar duplicados por espacios o símbolos.</p>
  </section>;
}
