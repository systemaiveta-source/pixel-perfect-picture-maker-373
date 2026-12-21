import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Search, Store } from 'lucide-react';
import { getPublicStoresDirectory } from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import type { StoreRecord } from '../types/catalog';
import { STORE_CATEGORIES, getStoreCategoryLabel } from '../data/storeCategories';
import { ResilientImage } from './ResilientImage';
import { AdvertisingBannerCarousel } from './AdvertisingComponents';

type DirectoryOnlyBusiness = { id: string; name: string; category: string; description?: string; logoUrl?: string; phone?: string; whatsappNumber?: string; address?: string; city?: string; region?: string; latitude?: number | null; longitude?: number | null; googleMapsUrl?: string; hasStore?: boolean };

interface CategoryDirectoryPageProps {
  categoryId: string;
  onNavigate: (path: string) => void;
}

export function CategoryDirectoryPage({ categoryId, onNavigate }: CategoryDirectoryPageProps) {
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [directoryBusinesses, setDirectoryBusinesses] = useState<DirectoryOnlyBusiness[]>([]);
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(20);
  const [loading, setLoading] = useState(true);
  const categoryStripRef = useRef<HTMLDivElement | null>(null);
  const category = STORE_CATEGORIES.find((item) => item.id === categoryId);
  useEffect(() => {
    let active = true;
    let refreshTimer: number | undefined;
    const load = async (showLoader = false) => {
      if (showLoader) setLoading(true);
      try {
        const [rows, directoryResponse] = await Promise.all([
          getPublicStoresDirectory(),
          fetch('https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/ober-marketplace-directory?limit=100&category=' + encodeURIComponent(categoryId), { headers: { Accept: 'application/json' } }),
        ]);
        const directoryPayload = await directoryResponse.json().catch(() => ({})) as { stores?: DirectoryOnlyBusiness[] };
        if (active) {
          setStores(rows);
          setDirectoryBusinesses(Array.isArray(directoryPayload.stores) ? directoryPayload.stores.filter((item) => item.hasStore === false) : []);
        }
      } catch {
        if (active && showLoader) setStores([]);
      } finally {
        if (active && showLoader) setLoading(false);
      }
    };
    const scheduleRefresh = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => { void load(false); }, 250);
    };

    void load(true);
    const channel = supabase.channel('public-store-directory-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, scheduleRefresh)
      .subscribe((status, error) => {
        if (status === 'SUBSCRIBED') scheduleRefresh();
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          console.warn('WhatsShop public directory realtime disconnected:', status, error);
        }
      });
    // Keep a low-frequency fallback for browsers or networks where Realtime is unavailable.
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(false); }, 30000);
    return () => {
      active = false;
      window.clearTimeout(refreshTimer);
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [categoryId]);
  const filteredDirectory = useMemo(() => directoryBusinesses.filter((business) =>
    (!query.trim() || [business.name, business.description, business.city, business.address].some((value) => String(value || '').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())))
  ), [directoryBusinesses, query]);
  const filtered = useMemo(() => stores.filter((store) =>
    (store.storeCategory || 'tienda') === categoryId &&
    (!query.trim() || [store.storeName, store.tagline, store.slug].some((value) =>
      String(value || '').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    ))
  ), [stores, categoryId, query]);
  if (!category) return <main className="min-h-screen bg-[#F7F7F5] p-6"><button onClick={() => onNavigate('/')} className="text-sm font-bold text-[#267A45]">Volver a WhatsShop</button><p className="mt-8">Esta categoría no existe.</p></main>;
  return <main className="category-directory christmas-category-page min-h-screen bg-[#F7F7F5] pb-12 text-[#20251F]">
    <div className="christmas-category-ribbon" aria-label="Temporada navideña"><span aria-hidden="true">🎄</span><span>Especial de Navidad · Descubre comercios y regalos</span><span aria-hidden="true">✨</span></div>
    <header className="sticky top-0 z-30 border-b border-black/5 bg-white/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3">
        <button onClick={() => onNavigate('/')} aria-label="Volver" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#E3E8E1]"><ArrowLeft className="h-5 w-5"/></button>
        <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-widest text-[#267A45]">Explorar categoría</p><h1 className="truncate text-lg font-extrabold">{category.emoji} {category.label}</h1></div>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="py-5">
        <div className="relative min-w-0 px-0 md:px-10">
          <button type="button" aria-label="Categorías anteriores" onClick={() => { const el = categoryStripRef.current; if (el) el.scrollBy({ left: -Math.max(280, el.clientWidth * 0.8), behavior: 'smooth' }); }} className="absolute left-0 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[#DDE5DA] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronLeft className="h-5 w-5"/></button>
          <div ref={categoryStripRef} className="flex gap-2 overflow-x-auto overscroll-x-contain scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {STORE_CATEGORIES.map((item) => <a key={item.id} href={'/categoria/' + item.id} aria-current={item.id === categoryId ? 'page' : undefined} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-bold transition ${item.id === categoryId ? 'border-[#267A45] bg-[#267A45] text-white' : 'border-[#E1E7DF] bg-white text-[#526052] hover:border-[#267A45] hover:bg-[#F5F8F3]'}`}>{item.emoji} {item.label}</a>)}
          </div>
          <button type="button" aria-label="Siguientes categorías" onClick={() => { const el = categoryStripRef.current; if (el) el.scrollBy({ left: Math.max(280, el.clientWidth * 0.8), behavior: 'smooth' }); }} className="absolute right-0 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[#DDE5DA] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronRight className="h-5 w-5"/></button>
        </div>
      </section>
      <AdvertisingBannerCarousel placement="category" categoryId={categoryId} />
      <section className="rounded-3xl bg-[#EAF2E7] p-5 sm:p-7">
        <p className="text-xs font-bold uppercase tracking-widest text-[#267A45]">WhatsShop · Comercios</p>
        <h2 className="mt-1 text-2xl font-extrabold sm:text-3xl">Encuentra {category.label.toLocaleLowerCase()}</h2>
        <p className="mt-2 text-sm text-[#647365]">Explora negocios, compara opciones y abre sus catálogos.</p>
        <label className="mt-5 flex min-h-12 items-center gap-3 rounded-2xl border border-[#E0E8DD] bg-white px-4">
          <Search className="h-5 w-5 text-[#267A45]"/><input value={query} onChange={(event) => { setQuery(event.target.value); setVisibleCount(20); }} placeholder={`Buscar en ${category.label.toLocaleLowerCase()}...`} className="min-w-0 flex-1 bg-transparent text-sm outline-none" aria-label="Buscar comercios"/>
        </label>
      </section>
      <section className="py-6">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-extrabold">Comercios disponibles</h2><p className="text-xs text-[#7A847A]">{filtered.length} resultados · mostrando hasta {Math.min(visibleCount, filtered.length)}</p></div></div>
        {loading ? <p className="rounded-2xl bg-white p-8 text-center text-sm text-[#7A847A]">Cargando comercios...</p> : filtered.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.slice(0, visibleCount).map((store) => <a key={store.id} href={'/tienda/' + store.slug + '/'} className="flex min-h-28 items-center gap-3 rounded-2xl border border-[#E5EAE3] bg-white p-3 text-left transition hover:border-[#BFD4BC] hover:shadow-md">
            {store.logoUrl ? <ResilientImage src={store.logoUrl} alt={store.storeName} fallbackTitle={store.storeName} className="h-16 w-16 shrink-0 rounded-xl bg-[#F2F5F0] object-contain p-1"/> : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-[#EEF4EB]"><Store className="h-7 w-7 text-[#267A45]"/></span>}
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-extrabold">{store.storeName}</span><span className="mt-1 block text-[10px] font-bold uppercase text-[#267A45]">{getStoreCategoryLabel(store.storeCategory)}</span><span className="mt-1 block line-clamp-2 text-xs text-[#7A847A]">{store.tagline || 'Abre el catálogo para conocer sus productos.'}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-[#267A45]"/>
          </a>)}
        </div> : <div className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-10 text-center text-sm text-[#778078]">{query ? 'No encontramos comercios con ese nombre.' : 'Todavía no hay comercios publicados en esta categoría.'}</div>}
        {filtered.length > visibleCount && <div className="mt-5 text-center"><button onClick={() => setVisibleCount((count) => count + 20)} className="rounded-full bg-[#267A45] px-6 py-3 text-sm font-bold text-white">Ver 20 comercios más</button></div>}
      </section>
      {filteredDirectory.length > 0 && <section className="pb-6">
        <div className="mb-4"><h2 className="text-lg font-extrabold">Comercios del directorio</h2><p className="text-xs text-[#7A847A]">Negocios afiliados que todavía no tienen tienda virtual.</p></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredDirectory.map((business) => {
            const mapUrl = business.googleMapsUrl || (business.latitude != null && business.longitude != null
              ? `https://www.google.com/maps/search/?api=1&query=${business.latitude},${business.longitude}`
              : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((business.address || '') + ', ' + (business.city || ''))}`);
            const whatsapp = (business.whatsappNumber || business.phone || '').replace(/\\D/g, '');
            return <article key={business.id} className="flex min-h-28 items-center gap-3 rounded-2xl border border-[#E5EAE3] bg-white p-3">
              {business.logoUrl ? <ResilientImage src={business.logoUrl} alt={business.name} fallbackTitle={business.name} className="h-16 w-16 shrink-0 rounded-xl bg-[#F2F5F0] object-contain p-1"/> : <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-[#EEF4EB]"><Store className="h-7 w-7 text-[#267A45]"/></span>}
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-extrabold">{business.name}</span><span className="mt-1 block text-[10px] font-bold uppercase text-[#267A45]">Solo directorio</span><span className="mt-1 block line-clamp-2 text-xs text-[#7A847A]">{business.address}{business.city ? ', ' + business.city : ''}</span><span className="mt-2 flex flex-wrap gap-2">{mapUrl && <a href={mapUrl} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-[#267A45] underline">Ubicación</a>}{whatsapp && <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-[#267A45] underline">WhatsApp</a>}<a href={`https://oberr.app/delivery?business=${business.id}`} target="_blank" rel="noreferrer" className="text-[11px] font-bold text-[#267A45] underline">Ver en Ober</a></span></span>
            </article>;
          })}
        </div>
      </section>}
    </div>
  </main>;
}
