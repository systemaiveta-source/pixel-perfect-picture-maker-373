import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, MapPin, MessageCircle, Search, Store } from 'lucide-react';
import { STORE_CATEGORIES, getStoreCategoryLabel } from '../data/storeCategories';
import { getPublicStoresDirectory } from '../lib/catalogService';
import type { StoreRecord } from '../types/catalog';
import { ResilientImage } from './ResilientImage';
import { supabase } from '../lib/supabase';

type DirectoryBusiness = {
  id: string;
  business_name: string;
  slug: string;
  category: string;
  description: string;
  logo_url: string;
  phone: string;
  whatsapp_number: string;
  address: string;
  city: string;
  region: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string;
};

interface NationalBusinessDirectoryPageProps {
  onNavigate: (path: string) => void;
  slug?: string;
}

function fromStore(store: StoreRecord): DirectoryBusiness {
  return {
    id: `store:${store.id}`,
    business_name: store.storeName,
    slug: store.slug,
    category: store.storeCategory || 'tienda',
    description: store.tagline || '',
    logo_url: store.logoUrl || '',
    phone: store.whatsappNumber || '',
    whatsapp_number: store.whatsappNumber || '',
    address: store.storeAddress || '',
    city: store.city || '',
    region: store.region || '',
    country_code: store.storeCountryCode || store.countryCode || '+505',
    latitude: store.latitude ?? null,
    longitude: store.longitude ?? null,
    google_maps_url: '',
  };
}

function mapLink(business: DirectoryBusiness) {
  if (business.google_maps_url) return business.google_maps_url;
  if (business.latitude != null && business.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${business.latitude},${business.longitude}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([business.address, business.city, business.region].filter(Boolean).join(', '))}`;
}

function whatsappLink(business: DirectoryBusiness) {
  const number = (business.whatsapp_number || business.phone || '').replace(/\\D/g, '');
  return number ? `https://wa.me/${number}` : '';
}

export function NationalBusinessDirectoryPage({ onNavigate, slug }: NationalBusinessDirectoryPageProps) {
  const [businesses, setBusinesses] = useState<DirectoryBusiness[]>([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const [directoryResponse, storesResponse] = await Promise.allSettled([
        supabase.functions.invoke('whatsshop-business-directory', { body: slug ? { slug } : {} }),
        getPublicStoresDirectory(),
      ]);
      if (!active) return;

      const directoryFailed = directoryResponse.status === 'rejected' ||
        (directoryResponse.status === 'fulfilled' && Boolean(directoryResponse.value.error));
      const storeFailed = storesResponse.status === 'rejected';
      const directoryRows = directoryResponse.status === 'fulfilled' && !directoryResponse.value.error &&
        Array.isArray(directoryResponse.value.data?.businesses)
        ? directoryResponse.value.data.businesses as DirectoryBusiness[]
        : [];
      const storeRows = storesResponse.status === 'fulfilled'
        ? storesResponse.value.map(fromStore)
        : [];

      // A store can also have a directory membership row. The store's canonical
      // public profile wins so the same business never appears twice.
      const storeSlugs = new Set(storeRows.map((item) => item.slug));
      const standaloneRows = directoryRows.filter((item) => !storeSlugs.has(item.slug));
      setBusinesses([...storeRows, ...standaloneRows]);

      if (directoryFailed && storeFailed) {
        setError('No pudimos cargar el directorio. Intenta nuevamente.');
      } else {
        setError('');
      }
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [slug]);

  const selectedBusiness = useMemo(() => slug ? businesses.find((item) => item.slug === slug) || null : null, [businesses, slug]);
  const filteredBusinesses = useMemo(() => businesses.filter((business) =>
    (category === 'all' || business.category === category) &&
    (!query.trim() || [business.business_name, business.description, business.category, business.address, business.city, business.region]
      .some((value) => String(value || '').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())))
  ), [businesses, category, query]);

  if (slug) {
    return (
      <main className="min-h-screen bg-[#F7F8F5] text-[#202820]">
        <header className="sticky top-0 z-20 border-b border-[#E5EAE3] bg-white/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <button onClick={() => onNavigate('/directorio')} aria-label="Volver al directorio" className="grid h-10 w-10 place-items-center rounded-full border border-[#E2E8E0]"><ArrowLeft className="h-5 w-5" /></button>
            <img src="/whatsshop-logo.svg" alt="WhatsShop" className="h-8 w-auto" />
            <span className="text-sm font-extrabold text-[#1B5E3A]">Directorio</span>
          </div>
        </header>
        <div className="mx-auto max-w-5xl px-4 py-6 sm:py-10">
          {loading ? <div className="rounded-3xl bg-white p-10 text-center text-sm text-[#738073]">Cargando información del comercio…</div>
            : error ? <div className="rounded-3xl bg-white p-10 text-center text-sm text-[#738073]">{error}</div>
            : !selectedBusiness ? <div className="rounded-3xl bg-white p-10 text-center"><h1 className="text-xl font-extrabold">Este comercio no está disponible</h1><button onClick={() => onNavigate('/directorio')} className="mt-4 rounded-full bg-[#1B5E3A] px-5 py-3 text-sm font-bold text-white">Volver al directorio</button></div>
            : <article className="overflow-hidden rounded-[2rem] border border-[#E4EAE2] bg-white shadow-sm">
              {selectedBusiness.logo_url
                ? <ResilientImage src={selectedBusiness.logo_url} alt={selectedBusiness.business_name} fallbackTitle={selectedBusiness.business_name} className="h-64 w-full bg-[#EEF3EC] object-cover sm:h-[420px]" />
                : <div className="grid h-64 place-items-center bg-[#EAF2E7] sm:h-[420px]"><Store className="h-20 w-20 text-[#8AA58B]" /></div>}
              <div className="space-y-5 p-5 sm:p-9">
                <div><p className="text-xs font-extrabold uppercase tracking-[.18em] text-[#267A45]">{getStoreCategoryLabel(selectedBusiness.category)}</p><h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">{selectedBusiness.business_name}</h1></div>
                {selectedBusiness.description && <p className="max-w-3xl text-base leading-7 text-[#647064]">{selectedBusiness.description}</p>}
                <div className="flex items-start gap-3 rounded-2xl bg-[#F5F8F3] p-4"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#267A45]" /><div><p className="text-sm font-bold">Dirección</p><p className="mt-1 text-sm text-[#647064]">{[selectedBusiness.address, selectedBusiness.city, selectedBusiness.region].filter(Boolean).join(', ')}</p><a href={mapLink(selectedBusiness)} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#267A45] underline">Ver ubicación en el mapa <ExternalLink className="h-3 w-3" /></a></div></div>
                <div className="flex flex-wrap gap-3">
                  {whatsappLink(selectedBusiness) && <a href={whatsappLink(selectedBusiness)} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#16834A] px-7 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#116D3D]"><MessageCircle className="h-5 w-5" />Contactar por WhatsApp</a>}
                  {selectedBusiness.phone && <a href={`tel:${selectedBusiness.phone.replace(/[^+0-9]/g, '')}`} className="inline-flex min-h-12 items-center justify-center rounded-full border border-[#DDE6DB] px-6 py-3 text-sm font-bold text-[#31543B]">Llamar al comercio</a>}
                </div>
                <p className="text-xs text-[#899389]">Información comercial publicada en el Directorio de WhatsShop.</p>
              </div>
            </article>}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#F7F8F5] pb-14 text-[#202820]">
      <header className="border-b border-[#E5EAE3] bg-white px-4 py-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <button onClick={() => onNavigate('/')} className="flex items-center gap-2"><img src="/whatsshop-logo.svg" alt="WhatsShop" className="h-8 w-auto" /><span className="hidden text-xs font-bold text-[#6B786B] sm:inline">Directorio comercial</span></button>
          <button onClick={() => onNavigate('/')} className="rounded-full border border-[#DDE6DB] px-4 py-2 text-xs font-bold text-[#31543B]">Volver a WhatsShop</button>
        </div>
      </header>
      <section className="relative overflow-hidden bg-[#064B3B] px-4 py-12 text-white sm:py-16">
        <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full border-[35px] border-white/5" />
        <div className="relative mx-auto max-w-6xl">
          <p className="text-xs font-extrabold uppercase tracking-[.24em] text-[#B8DCC2]">WhatsShop · Directorio Nacional</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-black leading-tight tracking-tight sm:text-6xl">Encuentra el lugar que estás buscando.</h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-white/75 sm:text-base">Descubre comercios, conoce dónde están y comunícate directamente con ellos por WhatsApp.</p>
          <label className="mt-7 flex min-h-14 max-w-2xl items-center gap-3 rounded-2xl bg-white px-4 text-[#244A36] shadow-xl">
            <Search className="h-5 w-5 shrink-0 text-[#267A45]" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar farmacia, restaurante, hotel…" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#929C92]" aria-label="Buscar comercios en el directorio" />
          </label>
        </div>
      </section>
      <div className="mx-auto max-w-6xl px-4">
        <section className="py-7">
          <div className="mb-4 flex items-center justify-between gap-3"><div><h2 className="text-xl font-black">Explora por categoría</h2><p className="mt-1 text-xs text-[#778477]">Encuentra negocios por tipo de servicio.</p></div><span className="text-xs font-semibold text-[#778477]">{filteredBusinesses.length} comercios</span></div>
          <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <button onClick={() => setCategory('all')} className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold ${category === 'all' ? 'border-[#1B5E3A] bg-[#1B5E3A] text-white' : 'border-[#DDE6DB] bg-white text-[#526452]'}`}>Todos</button>
            {STORE_CATEGORIES.map((item) => <button key={item.id} onClick={() => setCategory(item.id)} className={`shrink-0 rounded-full border px-4 py-2 text-xs font-bold ${category === item.id ? 'border-[#1B5E3A] bg-[#1B5E3A] text-white' : 'border-[#DDE6DB] bg-white text-[#526452]'}`}>{item.emoji} {item.label}</button>)}
          </div>
        </section>
        <section>
          {loading ? <div className="rounded-3xl bg-white p-12 text-center text-sm text-[#778477]">Cargando directorio…</div>
            : error ? <div className="rounded-3xl bg-white p-12 text-center text-sm text-[#778477]">{error}</div>
            : filteredBusinesses.length === 0 ? <div className="rounded-3xl border border-dashed border-[#D9E4D6] bg-white p-12 text-center"><Store className="mx-auto h-10 w-10 text-[#A5B7A2]" /><h3 className="mt-3 text-lg font-extrabold">Todavía no hay comercios publicados</h3><p className="mt-1 text-sm text-[#778477]">Pronto encontrarás más negocios en el Directorio de WhatsShop.</p></div>
            : <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredBusinesses.map((business) => <button key={business.id} onClick={() => onNavigate(`/directorio/${business.slug}`)} className="group overflow-hidden rounded-3xl border border-[#E2E9DF] bg-white text-left shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                {business.logo_url ? <ResilientImage src={business.logo_url} alt={business.business_name} fallbackTitle={business.business_name} className="h-48 w-full bg-[#EDF3EA] object-cover transition duration-500 group-hover:scale-[1.02]" /> : <div className="grid h-48 place-items-center bg-[#EAF2E7]"><Store className="h-14 w-14 text-[#8AA58B]" /></div>}
                <div className="p-5"><p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#267A45]">{getStoreCategoryLabel(business.category)}</p><h3 className="mt-2 text-lg font-black">{business.business_name}</h3><p className="mt-2 line-clamp-2 min-h-10 text-xs leading-5 text-[#778477]">{business.description || 'Conoce este comercio y comunícate directamente.'}</p><p className="mt-4 flex items-start gap-2 text-xs font-semibold text-[#586858]"><MapPin className="h-4 w-4 shrink-0 text-[#267A45]" />{[business.city, business.region].filter(Boolean).join(', ') || business.address}</p><span className="mt-5 inline-flex items-center gap-2 text-xs font-extrabold text-[#267A45]">Ver información <ArrowRight className="h-4 w-4" /></span></div>
              </button>)}
            </div>}
        </section>
      </div>
    </main>
  );
}
