import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, MapPin, MessageCircle, Search, Store } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Listing = {
  id: string;
  business_name: string;
  category: string;
  description: string;
  logo_url: string;
  phone: string;
  whatsapp_number: string;
  address: string;
  city: string;
  region: string;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string;
};

type Props = { onNavigate: (path: string) => void };

export function BusinessDiscoveryPage({ onNavigate }: Props) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const { data, error: loadError } = await supabase
        .from('local_business_listings')
        .select('id,business_name,category,description,logo_url,phone,whatsapp_number,address,city,region,latitude,longitude,google_maps_url')
        .eq('membership_status', 'active')
        .gt('membership_expires_at', new Date().toISOString())
        .order('business_name', { ascending: true })
        .limit(500);
      if (!active) return;
      if (loadError) setError('No pudimos cargar los comercios. Intenta nuevamente.');
      else setListings((data || []) as Listing[]);
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    if (!term) return listings;
    return listings.filter((item) =>
      [item.business_name, item.category, item.description, item.address, item.city, item.region]
        .some((value) => String(value || '').toLocaleLowerCase().includes(term))
    );
  }, [listings, query]);

  return (
    <main className="min-h-screen bg-[#F7F8F5] text-[#20251F]">
      <header className="bg-[#004B3C] px-4 pb-8 pt-5 text-white sm:px-6">
        <div className="mx-auto max-w-5xl">
          <button type="button" onClick={() => onNavigate('/')} className="mb-6 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-white/90 hover:text-white">
            <ArrowLeft className="h-4 w-4" /> Volver a WhatsShop
          </button>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-100">WhatsShop · Comercios</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Encuentra negocios cerca de ti</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-50/85">Descubre establecimientos, consulta su ubicación y comunícate directamente con ellos.</p>
          <label className="mt-6 flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 text-[#344139] shadow-lg">
            <Search className="h-5 w-5 shrink-0 text-[#267A45]" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por nombre, ciudad o actividad…" className="w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-[#8A938B]" />
          </label>
        </div>
      </header>
      <section className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold">Comercios afiliados</h2>
          <span className="text-xs text-[#778078]">{filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'}</span>
        </div>
        {loading ? <div className="rounded-2xl border border-[#E3E9E1] bg-white p-8 text-center text-sm text-[#778078]">Cargando comercios…</div>
          : error ? <div className="rounded-2xl border border-red-200 bg-white p-8 text-center text-sm text-red-700">{error}</div>
          : filtered.length === 0 ? <div className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-10 text-center"><Store className="mx-auto h-9 w-9 text-[#9BA99A]" /><p className="mt-3 text-sm font-bold text-[#536257]">{query ? 'No encontramos comercios con esa búsqueda.' : 'Todavía no hay comercios afiliados.'}</p><p className="mt-1 text-xs text-[#8A938B]">Prueba con otro nombre o vuelve más adelante.</p></div>
          : <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((item) => {
              const whatsapp = (item.whatsapp_number || item.phone || '').replace(/\D/g, '');
              const mapUrl = item.google_maps_url || (item.latitude != null && item.longitude != null
                ? `https://www.google.com/maps/search/?api=1&query=${item.latitude},${item.longitude}`
                : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(item.address + ', ' + item.city)}`);
              return <article key={item.id} className="flex min-w-0 gap-3 rounded-2xl border border-[#E4EAE2] bg-white p-4 shadow-[0_3px_14px_rgba(25,48,28,0.04)]">
                {item.logo_url ? <img src={item.logo_url} alt={`Logo de ${item.business_name}`} className="h-16 w-16 shrink-0 rounded-xl border border-[#EDF1EB] bg-white object-contain p-1" loading="lazy" /> : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-[#EEF4EB] text-[#267A45]"><Store className="h-7 w-7" /></span>}
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-extrabold text-[#273128]">{item.business_name}</h3>
                  <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-[#267A45]">{item.category}</p>
                  {item.description && <p className="mt-2 line-clamp-2 text-xs leading-5 text-[#69756B]">{item.description}</p>}
                  <p className="mt-2 flex items-start gap-1 text-xs text-[#778078]"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{[item.address,item.city,item.region].filter(Boolean).join(', ')}</span></p>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <a href={mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-[#267A45] underline"><MapPin className="h-3.5 w-3.5" />Ubicación</a>
                    {whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-[#267A45] underline"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a>}
                  </div>
                </div>
              </article>;
            })}
          </div>}
      </section>
    </main>
  );
}
