import {
  ArrowRight, ChevronLeft, ChevronRight, ClipboardList, Compass, Heart, Home, LayoutDashboard,
  LogIn, LogOut, MapPin, Plus, Search, ShoppingBag, Smartphone, Store, UserRound, X,
} from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getPublicStoresDirectory, getPublicMarketplaceProducts,
  type PublicMarketplaceProduct,
} from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import type { StoreRecord, UserProfile } from '../types/catalog';
import { ResilientImage } from './ResilientImage';
import { AdvertisingBannerCarousel } from './AdvertisingComponents';
import { STORE_CATEGORIES, getStoreCategoryLabel } from '../data/storeCategories';

interface LandingPageProps {
  user: AppUser | null;
  profile: UserProfile | null;
  stores: StoreRecord[];
  isAdmin: boolean;
  authLoading: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

const money = (price: number, currency?: string) => {
  try {
    return new Intl.NumberFormat('es-NI', {
      style: 'currency', currency: currency || 'NIO', maximumFractionDigits: 2,
    }).format(price);
  } catch {
    return `C$ ${Number(price || 0).toLocaleString('es-NI')}`;
  }
};

export function LandingPage({
  user, profile: _profile, stores, isAdmin, authLoading, onSignOut, onNavigate,
}: LandingPageProps) {
  const [directory, setDirectory] = useState<StoreRecord[]>([]);
  const [marketplaceProducts, setMarketplaceProducts] = useState<PublicMarketplaceProduct[]>([]);
  const [marketplaceQuery, setMarketplaceQuery] = useState('');
  const [marketplaceCategory, setMarketplaceCategory] = useState('Todo');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [showFavorites, setShowFavorites] = useState(false);
  const [loadingDir, setLoadingDir] = useState(true);
  const [showAllStores, setShowAllStores] = useState(false);
  const carouselRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const loadMarketplace = async () => {
      try {
        const list = await getPublicStoresDirectory();
        if (!active) return;
        setDirectory(list);
        const products = await getPublicMarketplaceProducts(list.map((store) => store.id)).catch(() => []);
        if (active) setMarketplaceProducts(products);
      } catch {
        if (active) { setDirectory([]); setMarketplaceProducts([]); }
      } finally {
        if (active) setLoadingDir(false);
      }
    };
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { void loadMarketplace(); }, 250);
    };
    void loadMarketplace();
    const refreshInterval = window.setInterval(() => { void loadMarketplace(); }, 30000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void loadMarketplace();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);
    const channel = supabase.channel('public-marketplace-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleRefresh)
      .subscribe();
    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      window.clearInterval(refreshInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
      void supabase.removeChannel(channel);
    };
  }, []);

  const categoryLabel = (value: string) => getStoreCategoryLabel(value);
  const categories = useMemo(() => ['Todo', ...STORE_CATEGORIES.map((category) => category.id)], []);

  const term = marketplaceQuery.trim().toLocaleLowerCase();
  const matchingStores = useMemo(() => directory.filter((store) =>
    !term || [store.storeName, store.tagline, store.slug]
      .some((value) => String(value || '').toLocaleLowerCase().includes(term))
  ), [directory, term]);

  const matchingProducts = useMemo(() => marketplaceProducts.filter((product) =>
    (!term || [product.name, product.category, product.description, product.storeName]
      .some((value) => String(value || '').toLocaleLowerCase().includes(term))) &&
    (marketplaceCategory === 'Todo' || (product.storeCategory || 'tienda') === marketplaceCategory) &&
    (!showFavorites || favorites.includes(product.id))
  ), [marketplaceProducts, term, marketplaceCategory, showFavorites, favorites]);

  const storeCategoryGroups = useMemo(() => {
    const grouped = new Map<string, PublicMarketplaceProduct[]>();
    matchingProducts.forEach((product) => {
      const category = product.storeCategory || 'tienda';
      const current = grouped.get(category) || [];
      current.push(product);
      grouped.set(category, current);
    });
    return Array.from(grouped.entries()).sort(([a], [b]) =>
      categoryLabel(a).localeCompare(categoryLabel(b), 'es')
    );
  }, [matchingProducts]);

  const directoryCategoryGroups = useMemo(() => {
    const grouped = new Map<string, StoreRecord[]>();
    matchingStores.forEach((store) => {
      const category = store.storeCategory || 'tienda';
      const current = grouped.get(category) || [];
      current.push(store);
      grouped.set(category, current);
    });
    return Array.from(grouped.entries()).sort(([a], [b]) =>
      categoryLabel(a).localeCompare(categoryLabel(b), 'es')
    );
  }, [matchingStores]);

  const storeById = useMemo(() => new Map(directory.map((store) => [store.id, store])), [directory]);

  const toggleFavorite = (id: string) => {
    setFavorites((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const openAccount = () => onNavigate(user ? '/panel' : '/login');
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="landing-page min-h-screen bg-[#F7F7F5] pb-20 text-[#20251F] md:pb-0">
      <header className="landing-header sticky top-0 z-40 border-b border-black/[0.06] bg-white/95 shadow-[0_2px_18px_rgba(0,0,0,0.035)] backdrop-blur-xl">
        <div className="landing-header-inner mx-auto flex min-h-[68px] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-10">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="WhatsShop, inicio" className="shrink-0">
            <img src="/whatsshop-logo.svg" alt="WhatsShop" decoding="async" fetchPriority="high" className="whatsshop-brand-logo block w-auto object-contain" />
          </button>
          <button type="button" onClick={() => scrollTo('descubrir')} className="landing-discovery hidden min-w-0 items-center gap-2 rounded-xl bg-[#F5F6F3] px-3 py-2 text-left sm:flex">
            <MapPin className="h-4 w-4 shrink-0 text-[#267A45]" />
            <span className="min-w-0"><span className="block text-[10px] font-medium uppercase tracking-wide text-[#858B83]">Descubre comercios</span><span className="block truncate text-xs font-bold text-[#29332B]">Explorar WhatsShop</span></span>
            <ChevronRight className="h-4 w-4 text-[#858B83]" />
          </button>
          <nav className="landing-nav hidden items-center gap-6 text-sm font-semibold text-[#515A52] md:flex">
            <button type="button" onClick={() => scrollTo('descubrir')} className="hover:text-[#267A45]">Inicio</button>
            <button type="button" onClick={() => scrollTo('comercios')} className="hover:text-[#267A45]">Comercios</button>
            {isAdmin && <button type="button" onClick={() => onNavigate('/admin')} className="text-[#267A45]">Administración</button>}
          </nav>
          <div className="landing-header-actions flex shrink-0 items-center gap-2">
            {user ? <>
              <button type="button" onClick={openAccount} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#202820] px-4 text-xs font-bold text-white transition hover:bg-[#267A45]"><LayoutDashboard className="h-4 w-4" /><span className="hidden sm:inline">Mi cuenta</span></button>
              <button type="button" onClick={onSignOut} aria-label="Cerrar sesión" className="grid h-10 w-10 place-items-center rounded-full border border-black/10 text-[#555D56] hover:bg-[#F4F5F2]"><LogOut className="h-4 w-4" /></button>
            </> : <button type="button" disabled={authLoading} onClick={() => onNavigate('/login')} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#202820] px-4 text-xs font-bold text-white transition hover:bg-[#267A45] disabled:opacity-50"><LogIn className="h-4 w-4" /><span>Entrar</span></button>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <section id="descubrir" className="scroll-mt-24 pb-7 pt-7 sm:pb-10 sm:pt-10">
          <div className="grid gap-6 lg:grid-cols-[1fr_0.78fr] lg:items-center">
            <div className="max-w-3xl">
              <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-[#267A45]">WHATSShop · COMPRAS A TU MANERA</p>
              <h1 className="max-w-3xl text-[2.45rem] font-extrabold leading-[1.04] tracking-[-0.055em] text-[#202820] sm:text-5xl lg:text-[3.65rem]">¿Qué te gustaría <span className="text-[#267A45]">encontrar hoy?</span></h1>
              <p className="mt-4 max-w-xl text-sm leading-6 text-[#6E766F] sm:text-base">Descubre comercios, explora productos y haz tus pedidos directamente desde WhatsShop.</p>
              <label className="mt-6 flex min-h-[58px] max-w-2xl items-center gap-3 rounded-2xl border border-[#E2E6E0] bg-white px-4 shadow-[0_8px_28px_rgba(28,48,31,0.08)] transition focus-within:border-[#267A45] focus-within:ring-4 focus-within:ring-[#267A45]/10">
                <Search className="h-5 w-5 shrink-0 text-[#267A45]" />
                <input value={marketplaceQuery} onChange={(event) => setMarketplaceQuery(event.target.value)} onFocus={() => setShowFavorites(false)} placeholder="Buscar comida, productos o comercios..." aria-label="Buscar productos y comercios" className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[#202820] outline-none placeholder:text-[#9AA19A]" />
                {marketplaceQuery && <button type="button" onClick={() => setMarketplaceQuery('')} aria-label="Limpiar búsqueda" className="rounded-full p-1 text-[#7B847C] hover:bg-[#F1F4EF]"><X className="h-4 w-4" /></button>}
              </label>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#788078]"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#37A45A]" /> Comercios públicos</span><span>•</span><span>Productos disponibles</span><span>•</span><span>Pedidos directos</span></div>
            </div>
            <div className="relative hidden min-h-[245px] overflow-hidden rounded-[28px] bg-[#E8F0E5] p-7 lg:flex lg:items-end">
              <div className="absolute -right-10 -top-14 h-64 w-64 rounded-full bg-[#C8E2C5]" />
              <div className="absolute right-14 top-9 h-36 w-36 rounded-full border-[18px] border-white/70" />
              <div className="relative max-w-xs"><span className="mb-3 inline-flex rounded-full bg-white/80 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#267A45]">Todo en un solo lugar</span><h2 className="text-3xl font-extrabold leading-tight tracking-tight text-[#203B27]">Encuentra. Elige. Pide.</h2><p className="mt-2 text-sm leading-5 text-[#5F7563]">Tu próxima compra empieza aquí.</p></div>
              <ShoppingBag className="absolute bottom-7 right-8 h-24 w-24 -rotate-12 text-[#267A45]/25" />
            </div>
          </div>
        </section>

        <AdvertisingBannerCarousel placement="homepage" />

        <section className="pb-8 sm:pb-10">
          <div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-extrabold tracking-tight text-[#252D26] sm:text-xl">Explora por categoría de comercio</h2><p className="mt-1 text-xs text-[#818981]">Encuentra negocios según el tipo de comercio</p></div><button type="button" onClick={() => { setMarketplaceCategory('Todo'); setShowFavorites(false); scrollTo('productos'); }} className="text-xs font-bold text-[#267A45]">Ver productos</button></div>
          <div className="flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {categories.map((category, index) => <button key={category} type="button" onClick={() => { if (category !== 'Todo') { onNavigate(`/categoria/${category}`); return; } setMarketplaceCategory('Todo'); setShowFavorites(false); scrollTo('productos'); }} className={`shrink-0 rounded-full border px-4 py-2.5 text-xs font-bold transition ${marketplaceCategory === category && !showFavorites ? 'border-[#267A45] bg-[#267A45] text-white shadow-sm' : 'border-[#E3E8E1] bg-white text-[#535D54] hover:border-[#267A45] hover:text-[#267A45]'}`}><span className="mr-1.5">{['✦', '🍽️', '🛒', '💊', '📚', '👕', '📱'][index % 7]}</span>{category === 'Todo' ? 'Todos' : `${STORE_CATEGORIES.find((item) => item.id === category)?.emoji || '🏪'} ${categoryLabel(category)}`}</button>)}
          </div>
        </section>

        <section id="comercios" className="scroll-mt-24 pb-9 sm:pb-12">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div><h2 className="text-xl font-extrabold tracking-tight text-[#252D26] sm:text-2xl">Comercios para descubrir</h2><p className="mt-1 text-xs text-[#818981]">Explora tiendas por tipo de comercio</p></div>
            <div className="flex items-center gap-3"><span className="text-xs font-semibold text-[#818981]">{matchingStores.length} disponibles</span><button type="button" onClick={() => setShowAllStores((value) => !value)} className="min-h-9 rounded-full border border-[#DDE5DA] px-3 text-xs font-bold text-[#267A45] hover:bg-[#F5F8F3]">{showAllStores ? 'Ver menos' : 'Ver todas'}</button></div>
          </div>
          {loadingDir ? <div className="flex gap-3 overflow-hidden">{[1,2,3].map((n) => <div key={n} className="h-28 w-72 shrink-0 animate-pulse rounded-2xl bg-[#E9EDE7]" />)}</div> : directoryCategoryGroups.length ? <div className="space-y-6">
            {directoryCategoryGroups.map(([category, categoryStores]) => {
              const carouselId = `stores-${category}`;
              const visibleStores = showAllStores ? categoryStores : categoryStores.slice(0, 8);
              return <section key={category} aria-label={`Comercios: ${categoryLabel(category)}`} className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div><h3 className="text-base font-extrabold text-[#273128] sm:text-lg">{categoryLabel(category)}</h3><p className="mt-0.5 text-[11px] text-[#858D85]">{categoryStores.length} {categoryStores.length === 1 ? 'comercio' : 'comercios'}</p></div>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label={`Desplazar comercios de ${categoryLabel(category)} a la izquierda`} onClick={() => carouselRefs.current[carouselId]?.scrollBy({ left: -600, behavior: 'smooth' })} className="grid h-8 w-8 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] hover:bg-[#EDF5EA]"><ChevronLeft className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Desplazar comercios de ${categoryLabel(category)} a la derecha`} onClick={() => carouselRefs.current[carouselId]?.scrollBy({ left: 600, behavior: 'smooth' })} className="grid h-8 w-8 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] hover:bg-[#EDF5EA]"><ChevronRight className="h-4 w-4" /></button>
                  </div>
                </div>
                <div ref={(node) => { carouselRefs.current[carouselId] = node; }} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {visibleStores.map((store) => <button key={store.id} type="button" onClick={() => onNavigate(`/tienda/${store.slug}`)} className="group flex min-h-[112px] w-[270px] shrink-0 snap-start items-center gap-3 rounded-2xl border border-[#E7EAE5] bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-[#C9D9C8] hover:shadow-[0_8px_24px_rgba(25,48,28,0.07)] sm:w-[300px]">
                    {store.logoUrl ? <ResilientImage src={store.logoUrl} alt={`Logo de ${store.storeName}`} fallbackTitle={store.storeName} className="h-[76px] w-[76px] shrink-0 rounded-xl bg-[#F3F5F1] object-contain p-1" /> : <span className="grid h-[76px] w-[76px] shrink-0 place-items-center rounded-xl bg-[#EEF4EB] text-[#267A45]"><Store className="h-8 w-8" /></span>}
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-extrabold text-[#273128]">{store.storeName}</span><span className="mt-1 block text-[10px] font-bold uppercase tracking-wide text-[#267A45]">{categoryLabel(store.storeCategory || 'tienda')}</span><span className="mt-1 block line-clamp-2 text-xs leading-5 text-[#7B847C]">{store.tagline || 'Descubre su catálogo y realiza tu pedido.'}</span><span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#267A45]">Ver comercio <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" /></span></span>
                  </button>)}
                </div>
              </section>;
            })}
          </div> : <p className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-8 text-center text-sm text-[#778078]">{term ? 'No encontramos comercios con esa búsqueda.' : 'Todavía no hay comercios públicos disponibles.'}</p>}
        </section>

        <section id="productos" className="scroll-mt-24 pb-12 sm:pb-16">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#267A45]">SELECCIÓN WHATSShop</p>
              <h2 className="text-xl font-extrabold tracking-tight text-[#252D26] sm:text-2xl">{showFavorites ? 'Tus favoritos' : 'Descubre productos por tipo de comercio'}</h2>
              <p className="mt-1 text-xs text-[#818981]">Los artículos se agrupan según la categoría principal de cada comercio, no por la categoría individual del producto</p>
            </div>
            <button type="button" onClick={() => setShowFavorites((value) => !value)} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-xs font-bold transition ${showFavorites ? 'border-[#267A45] bg-[#EAF3E8] text-[#267A45]' : 'border-[#E3E8E1] bg-white text-[#626B63] hover:border-[#267A45]'}`}><Heart className={`h-4 w-4 ${showFavorites ? 'fill-current' : ''}`} />Favoritos</button>
          </div>
          {storeCategoryGroups.length ? <div className="space-y-8">
            {storeCategoryGroups.map(([category, products]) => (
              <section key={category} aria-label={`Productos de comercios: ${categoryLabel(category)}`} className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="min-w-0"><h3 className="truncate text-base font-extrabold text-[#273128] sm:text-lg">{categoryLabel(category)}</h3><p className="mt-0.5 text-[11px] text-[#858D85]">{products.length} {products.length === 1 ? 'artículo' : 'artículos'}</p></div>
                  <button type="button" onClick={() => { setMarketplaceCategory(category); setShowFavorites(false); }} className="shrink-0 text-xs font-bold text-[#267A45] hover:underline">Ver categoría</button>
                </div>
                <div className="relative min-w-0"><button type="button" aria-label={`Desplazar productos de ${categoryLabel(category)} a la izquierda`} onClick={() => carouselRefs.current[category]?.scrollBy({ left: -720, behavior: 'smooth' })} className="absolute -left-4 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] lg:grid"><ChevronLeft className="h-5 w-5" /></button><div ref={(node) => { carouselRefs.current[category] = node; }} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {products.map((product) => {
                    const store = storeById.get(product.storeId);
                    return <article key={product.id} className="group w-[172px] shrink-0 snap-start overflow-hidden rounded-2xl border border-[#E7EAE5] bg-white transition hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(25,48,28,0.08)] sm:w-[205px]">
                      <div className="relative">
                        <button type="button" onClick={() => onNavigate(`/tienda/${product.storeSlug}`)} aria-label={`Ver ${product.name}`} className="block w-full text-left">
                          {product.imageUrl ? <ResilientImage src={product.imageUrl} alt={product.name} fallbackTitle={product.name} className="aspect-square w-full bg-[#F1F3EF] object-cover transition duration-300 group-hover:scale-[1.02]" /> : <div className="flex aspect-square w-full items-center justify-center bg-[#F0F4ED] text-4xl">🛍️</div>}
                        </button>
                        <button type="button" onClick={() => toggleFavorite(product.id)} aria-label={favorites.includes(product.id) ? 'Quitar de favoritos' : 'Agregar a favoritos'} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-[#606B61] shadow-sm transition hover:text-[#D94C4C]"><Heart className={`h-4 w-4 ${favorites.includes(product.id) ? 'fill-[#E65B5B] text-[#E65B5B]' : ''}`} /></button>
                      </div>
                      <button type="button" onClick={() => onNavigate(`/tienda/${product.storeSlug}`)} className="block w-full p-3 text-left">
                        <span className="mb-2 flex min-w-0 items-center gap-2">
                          {(product.storeLogoUrl || store?.logoUrl) ? <ResilientImage src={product.storeLogoUrl || store?.logoUrl || ''} alt={`Logo de ${product.storeName}`} fallbackTitle={product.storeName} className="h-7 w-7 shrink-0 rounded-full border border-[#E8ECE6] bg-white object-contain p-0.5" /> : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#EEF4EB] text-[#267A45]"><Store className="h-3.5 w-3.5" /></span>}
                          <span className="min-w-0 truncate text-[10px] font-bold text-[#69736A]">{product.storeName}</span>
                        </span>
                        <span className="block min-h-10 line-clamp-2 text-sm font-bold leading-5 text-[#293229]">{product.name}</span>
                        <span className="mt-2 block text-sm font-extrabold text-[#267A45]">{money(product.price, product.currency)}</span>
                      </button>
                    </article>;
                  })}
                </div><button type="button" aria-label={`Desplazar productos de ${categoryLabel(category)} a la derecha`} onClick={() => carouselRefs.current[category]?.scrollBy({ left: 720, behavior: 'smooth' })} className="absolute -right-4 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] lg:grid"><ChevronRight className="h-5 w-5" /></button></div>
              </section>
            ))}
          </div> : <div className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-9 text-center"><ShoppingBag className="mx-auto h-8 w-8 text-[#A2B3A0]" /><p className="mt-3 text-sm font-semibold text-[#536257]">{showFavorites ? 'Aún no has guardado favoritos.' : 'No hay productos que coincidan con tu búsqueda.'}</p><p className="mt-1 text-xs text-[#8A938B]">{showFavorites ? 'Toca el corazón de un producto para guardarlo.' : 'Prueba con otra búsqueda o categoría.'}</p></div>}
        </section>

        {user && stores.length > 0 && <section className="mb-12 rounded-3xl border border-[#E4E9E1] bg-white p-5 sm:p-7">
          <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-lg font-extrabold text-[#273128]">Tus comercios</h2><p className="mt-1 text-xs text-[#7C857D]">Administra tus tiendas y pedidos desde aquí.</p></div><button type="button" onClick={() => onNavigate('/crear/nueva')} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-[#DDE5DA] px-4 text-xs font-bold text-[#267A45] hover:bg-[#F5F8F3]"><Plus className="h-4 w-4" />Crear comercio</button></div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{stores.map((store) => <article key={store.id} className="flex items-center gap-3 rounded-2xl bg-[#F7F8F6] p-3"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">{store.logoUrl ? <ResilientImage src={store.logoUrl} alt={store.storeName} fallbackTitle={store.storeName} className="h-full w-full object-contain p-1" /> : <Store className="h-5 w-5 text-[#267A45]" />}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-[#293229]">{store.storeName}</p><p className="text-[11px] text-[#818981]">{store.productsCount} productos · {store.ordersCount} pedidos</p></div><button type="button" onClick={() => onNavigate(`/panel/${store.slug}`)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-[#267A45] hover:bg-[#EAF3E8]" aria-label={`Administrar ${store.storeName}`}><ChevronRight className="h-4 w-4" /></button></article>)}</div>
        </section>}
      </main>

      <footer className="border-t border-[#E5E9E3] bg-white px-4 py-7 text-center text-xs text-[#899189]"><span className="font-extrabold text-[#354237]">WhatsShop</span><span className="mx-2">·</span>Comercios y productos en un solo lugar</footer>

      <nav aria-label="Navegación inferior" className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 border-t border-black/[0.07] bg-white/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl md:hidden">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#267A45]"><Home className="h-5 w-5" /><span className="text-[10px] font-bold">Inicio</span></button>
        <button type="button" onClick={() => scrollTo('comercios')} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><Compass className="h-5 w-5" /><span className="text-[10px] font-semibold">Explorar</span></button>
        <button type="button" onClick={() => openAccount()} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><ClipboardList className="h-5 w-5" /><span className="text-[10px] font-semibold">Pedidos</span></button>
        <button type="button" onClick={openAccount} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><UserRound className="h-5 w-5" /><span className="text-[10px] font-semibold">Perfil</span></button>
      </nav>
    </div>
  );
}
