import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Search, Store, Moon, Sun } from 'lucide-react';
import { getPublicStoresDirectory } from '../lib/catalogService';
import type { StoreRecord } from '../types/catalog';
import { STORE_CATEGORIES, getStoreCategoryLabel } from '../data/storeCategories';
import { ResilientImage } from './ResilientImage';
import { AdvertisingBannerCarousel } from './AdvertisingComponents';

interface CategoryDirectoryPageProps {
  categoryId: string;
  onNavigate: (path: string) => void;
}

export function CategoryDirectoryPage({ categoryId, onNavigate }: CategoryDirectoryPageProps) {
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(20);
  const [loading, setLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(() => document.documentElement.classList.contains('dark'));
  const category = STORE_CATEGORIES.find((item) => item.id === categoryId);
  useEffect(() => {
    const root = document.documentElement;
    const savedTheme = window.localStorage.getItem('whatsshop-theme');
    const enabled = savedTheme ? savedTheme === 'dark' : root.classList.contains('dark');
    root.classList.toggle('dark', enabled);
    setDarkMode(enabled);
    const syncTheme = () => setDarkMode(root.classList.contains('dark'));
    window.addEventListener('storage', syncTheme);
    return () => window.removeEventListener('storage', syncTheme);
  }, []);
  const toggleTheme = () => {
    const next = !document.documentElement.classList.contains('dark');
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('whatsshop-theme', next ? 'dark' : 'light');
    setDarkMode(next);
  };
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const rows = await getPublicStoresDirectory();
        if (active) setStores(rows);
      } catch {
        if (active) setStores([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const filtered = useMemo(() => stores.filter((store) =>
    (store.storeCategory || 'tienda') === categoryId &&
    (!query.trim() || [store.storeName, store.tagline, store.slug].some((value) =>
      String(value || '').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())
    ))
  ), [stores, categoryId, query]);
  if (!category) return <main className="min-h-screen bg-[#F7F7F5] p-6"><button onClick={() => onNavigate('/')} className="text-sm font-bold text-[#267A45]">Volver a WhatsShop</button><p className="mt-8">Esta categoría no existe.</p></main>;
  return <main className="category-directory min-h-screen bg-[#F7F7F5] pb-12 text-[#20251F]">
    <header className="sticky top-0 z-30 border-b border-black/5 bg-white/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3">
        <button onClick={() => onNavigate('/')} aria-label="Volver" className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#E3E8E1]"><ArrowLeft className="h-5 w-5"/></button>
        <div className="min-w-0 flex-1"><p className="text-[10px] font-bold uppercase tracking-widest text-[#267A45]">Explorar categoría</p><h1 className="truncate text-lg font-extrabold">{category.emoji} {category.label}</h1></div><button type="button" onClick={toggleTheme} aria-label={darkMode ? "Activar modo claro" : "Activar modo oscuro"} aria-pressed={darkMode} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[#E3E8E1] bg-white px-3 text-xs font-bold text-[#273128] shadow-sm"><span className="grid h-6 w-6 place-items-center rounded-full bg-[#EAF2E7] text-[#267A45]">{darkMode ? <Sun className="h-4 w-4"/> : <Moon className="h-4 w-4"/>}</span><span className="hidden sm:inline">{darkMode ? "Modo claro" : "Modo oscuro"}</span></button>
      </div>
    </header>
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="py-5">
        <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {STORE_CATEGORIES.map((item) => <a key={item.id} href={'/categoria/' + item.id} className={`shrink-0 rounded-full border px-3 py-2 text-xs font-bold ${item.id === categoryId ? 'border-[#267A45] bg-[#267A45] text-white' : 'border-[#E1E7DF] bg-white text-[#526052]'}`}>{item.emoji} {item.label}</a>)}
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
    </div>
  </main>;
}
