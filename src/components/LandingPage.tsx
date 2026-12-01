import {
  ArrowRight,
  LayoutDashboard,
  LogIn,
  LogOut,
  Plus,
  Store,
  Smartphone,
  Search,
} from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useState } from 'react';
import {
  getPublicStoresDirectory, getPublicMarketplaceProducts,
  type PublicMarketplaceProduct,
} from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import type { StoreRecord, UserProfile } from '../types/catalog';
import { ResilientImage } from './ResilientImage';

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

export function LandingPage({
  user,
  profile,
  stores,
  isAdmin,
  authLoading,
  onSignIn,
  onSignOut,
  onNavigate,
}: LandingPageProps) {
  const [directory, setDirectory] = useState<StoreRecord[]>([]);
  const [marketplaceProducts, setMarketplaceProducts] = useState<PublicMarketplaceProduct[]>([]);
  const [marketplaceQuery, setMarketplaceQuery] = useState('');
  const [marketplaceCategory, setMarketplaceCategory] = useState('Todas');
  const [loadingDir, setLoadingDir] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const loadMarketplace = async () => {
      try {
        const list = await getPublicStoresDirectory();
        if (!active) return;
        setDirectory(list);
        try {
          const products = await getPublicMarketplaceProducts(list.map((store) => store.id));
          if (active) setMarketplaceProducts(products);
        } catch {
          if (active) setMarketplaceProducts([]);
        }
      } catch {
        if (active) setDirectory([]);
      } finally {
        if (active) setLoadingDir(false);
      }
    };
    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { void loadMarketplace(); }, 250);
    };
    void loadMarketplace();
    const refreshInterval = setInterval(() => { void loadMarketplace(); }, 30000);
    const channel = supabase.channel('public-marketplace-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, scheduleRefresh)
      .subscribe();
    return () => {
      active = false;
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(refreshInterval);
      void supabase.removeChannel(channel);
    };
  }, []);

  const visibleDirectory = Array.from(new Map(directory.filter((item) => !stores.some((mine) => mine.slug === item.slug)).map((item) => [item.slug, item])).values());

  const handlePrimaryCta = async () => {
    setAuthError(null);
    if (user) {
      if (stores.length > 0) {
        onNavigate('/panel');
      } else {
        onNavigate('/crear');
      }
      return;
    }

    onNavigate('/login');
  };

  return (
    <div className="landing-page min-h-screen bg-[#F6F7F3] text-[#17231B]">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="landing-header border-b border-[#E7EBE4] bg-white/95 backdrop-blur-xl sticky top-0 z-50 shadow-[0_4px_24px_rgba(18,45,27,0.06)]">
        <div className="landing-header-inner max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10 min-h-[76px] py-3 flex flex-row items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Whashop, página de inicio"
            className="font-display text-xl font-semibold tracking-tight text-[#171716] whitespace-nowrap shrink-0 cursor-pointer self-center md:self-auto"
          >
            <img src="/whatsshop-logo.svg" alt="WhasShop" decoding="async" fetchPriority="high" className="whatsshop-brand-logo block w-auto object-contain" />
          </button>

          <nav
            aria-label="Navegación principal"
            className="landing-nav hidden md:flex flex-wrap items-center justify-center gap-7 text-sm font-semibold text-[#536257]"
          >
            <a href="#buscar-comercios" className="hover:text-[#171716] transition-colors whitespace-nowrap shrink-0">Explorar</a>
            <a href="#buscar-comercios" className="hover:text-[#171716] transition-colors whitespace-nowrap shrink-0">Comercios</a>
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="text-[#1B5E3A] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Admin general
              </button>
            )}
          </nav>

          <div className="landing-header-actions flex items-center gap-2.5 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="md:hidden min-h-[40px] px-3 py-2 inline-flex items-center text-xs font-medium rounded-lg border border-[#1B5E3A]/35 text-[#1B5E3A] hover:bg-[#1B5E3A]/5 whitespace-nowrap cursor-pointer"
              >
                Admin
              </button>
            )}
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(stores.length > 0 ? `/panel/${stores[0].slug}` : '/crear')
                  }
                  className="min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4" />
                  <span>{stores.length > 0 ? 'Mi Panel Admin' : 'Crear catálogo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/acceso-dispositivo')}
                  aria-label="Autorizar otro dispositivo"
                  title="Autorizar otro dispositivo"
                  className="min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-[#1B5E3A]/25 text-[#1B5E3A] hover:bg-[#1B5E3A]/5 transition-colors cursor-pointer"
                >
                  <Smartphone className="w-4 h-4" />
                  <span className="hidden sm:inline">Vincular dispositivo</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label="Cerrar sesión"
                  className="min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-black/5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Salir</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authLoading || signingIn}
                onClick={handlePrimaryCta}
                className="min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <LogIn className="w-4 h-4" />
                <span>{signingIn ? 'Conectando...' : 'Entrar / Crear cuenta'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Marketplace-first hero: discovery, not a product brochure */}
        <section className="relative overflow-hidden bg-[#10291D] px-4 pb-12 pt-10 text-white sm:px-6 sm:pb-16 sm:pt-14 lg:px-10">
          <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-[#C8F169]/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-36 left-1/4 h-72 w-72 rounded-full bg-[#42A66A]/20 blur-3xl" />
          <div className="relative mx-auto max-w-[1400px]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-[#D8F5C1]">
                <span className="h-2 w-2 rounded-full bg-[#C8F169]" /> El mercado digital de WhatsShop
              </div>
              <span className="text-xs font-medium text-white/65">Comercios locales · Productos · Compra directa</span>
            </div>
            <div className="mt-10 max-w-4xl space-y-5 sm:mt-14">
              <h1 className="font-display text-4xl font-extrabold leading-[1.02] tracking-[-0.045em] sm:text-6xl lg:text-7xl">
                Todo lo que buscas.<br /><span className="text-[#C8F169]">En un solo lugar.</span>
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-white/70 sm:text-lg">
                Descubre tiendas, encuentra productos y conecta directamente con los comercios para hacer tu pedido.
              </p>
              <a href="#buscar-comercios" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#C8F169] px-6 py-3 text-sm font-extrabold text-[#14251A] shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-[#D8FA8C]">
                Explorar marketplace <ArrowRight className="h-4 w-4" />
              </a>
            </div>
            <div className="mt-10 flex flex-wrap gap-x-7 gap-y-3 border-t border-white/15 pt-5 text-xs font-medium text-white/65 sm:mt-14">
              <span>✦ Comercios independientes</span><span>✦ Catálogos actualizados</span><span>✦ Pedidos directos por WhatsApp</span>
            </div>
          </div>
        </section>

        {/* Public marketplace search: discover merchants and products from the homepage */}
        <section id="buscar-comercios" className="scroll-mt-20 bg-[#F4F6F1] py-10 sm:py-14">
          <div className="mx-auto max-w-[1400px] space-y-8 px-4 sm:px-6 lg:px-10">
            <div className="max-w-4xl space-y-3">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#2E7D46]">EXPLORA EL MARKETPLACE</p>
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#172B1D] sm:text-4xl">Encuentra tu próxima compra</h2>
              <p className="text-sm leading-relaxed text-[#647067]">Busca por producto, categoría o nombre del comercio y descubre nuevas tiendas.</p>
              <label className="flex min-h-[58px] items-center gap-3 rounded-2xl border border-[#DCE5D9] bg-white px-4 shadow-[0_12px_35px_rgba(24,50,30,0.08)] focus-within:border-[#287A45] focus-within:ring-2 focus-within:ring-[#287A45]/10">
                <Search className="h-5 w-5 shrink-0 text-[#287A45]" />
                <input value={marketplaceQuery} onChange={(event) => setMarketplaceQuery(event.target.value)} placeholder="¿Qué buscas? Tienda, producto o categoría..." aria-label="Buscar comercios y productos" className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-[#172B1D] outline-none placeholder:text-[#8A958B]" />
                {marketplaceQuery && <button type="button" onClick={() => setMarketplaceQuery('')} className="rounded-full px-3 py-1 text-xs font-semibold text-[#287A45] hover:bg-[#EEF5EB]">Limpiar</button>}
              </label>
            </div>
            {(() => {
              const categories = ['Todas', ...Array.from(new Set(marketplaceProducts.map((product) => product.category).filter(Boolean))).sort((a, b) => a.localeCompare(b))];
              const term = marketplaceQuery.trim().toLocaleLowerCase();
              const matchingStores = directory.filter((store) => !term || [store.storeName, store.tagline, store.slug].some((value) => String(value || '').toLocaleLowerCase().includes(term)));
              const matchingProducts = marketplaceProducts.filter((product) => (!term || [product.name, product.category, product.description, product.storeName].some((value) => String(value || '').toLocaleLowerCase().includes(term))) && (marketplaceCategory === 'Todas' || product.category === marketplaceCategory));
              return (
                <div className="space-y-8">
                  <div className="flex flex-wrap gap-2" aria-label="Filtrar productos por categoría">
                    {categories.map((category) => <button key={category} type="button" onClick={() => setMarketplaceCategory(category)} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${marketplaceCategory === category ? 'bg-[#1B5E3A] text-white' : 'border border-[#DCE5D9] bg-white text-[#536257] hover:border-[#1B5E3A]'}`}>{category}</button>)}
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-end justify-between gap-3"><div><h3 className="text-xl font-bold text-[#172B1D]">Comercios</h3><p className="text-xs text-[#647067]">Tiendas públicas y activas</p></div><span className="text-xs font-semibold text-[#647067]">{matchingStores.length} resultados</span></div>
                    {matchingStores.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {matchingStores.map((store) => <button key={store.id} type="button" onClick={() => onNavigate(`/tienda/${store.slug}`)} className="flex min-h-[112px] items-center gap-4 rounded-2xl border border-[#E4EAE1] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                        {store.logoUrl ? <ResilientImage src={store.logoUrl} alt={`Logo de ${store.storeName}`} fallbackTitle={store.storeName} className="h-16 w-16 shrink-0 rounded-xl border border-black/5 bg-[#F8FAF6] object-contain p-1" /> : <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-[#EEF5EB] text-[#287A45]"><Store className="h-7 w-7" /></span>}
                        <span className="min-w-0 flex-1"><span className="block truncate font-bold text-[#172B1D]">{store.storeName}</span><span className="mt-1 block line-clamp-2 text-xs leading-relaxed text-[#647067]">{store.tagline || 'Explora su catálogo'}</span><span className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#287A45]">Ver tienda <ArrowRight className="h-3 w-3" /></span></span>
                      </button>)}
                    </div> : <p className="rounded-xl border border-dashed border-[#DCE5D9] bg-white p-6 text-center text-sm text-[#647067]">No encontramos comercios con esa búsqueda.</p>}
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-end justify-between gap-3"><div><h3 className="text-xl font-bold text-[#172B1D]">Productos</h3><p className="text-xs text-[#647067]">Productos publicados por los comercios</p></div><span className="text-xs font-semibold text-[#647067]">{matchingProducts.length} resultados</span></div>
                    {matchingProducts.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {matchingProducts.slice(0, 24).map((product) => <button key={product.id} type="button" onClick={() => onNavigate(`/tienda/${product.storeSlug}`)} className="overflow-hidden rounded-2xl border border-[#E4EAE1] bg-white text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                        {product.imageUrl ? <ResilientImage src={product.imageUrl} alt={product.name} fallbackTitle={product.name} className="aspect-square w-full bg-[#F5F7F3] object-cover" /> : <div className="flex aspect-square items-center justify-center bg-[#F0F5ED] text-3xl">🛍️</div>}
                        <span className="block space-y-1 p-3"><span className="block line-clamp-1 text-sm font-bold text-[#172B1D]">{product.name}</span><span className="block line-clamp-1 text-[11px] text-[#647067]">{product.storeName} · {product.category || 'General'}</span><span className="block text-sm font-extrabold text-[#287A45]">{new Intl.NumberFormat('es-NI', { style: 'currency', currency: product.currency || 'NIO', maximumFractionDigits: 2 }).format(product.price)}</span></span>
                      </button>)}
                    </div> : <p className="rounded-xl border border-dashed border-[#DCE5D9] bg-white p-6 text-center text-sm text-[#647067]">Aún no hay productos públicos que coincidan con tu búsqueda.</p>}
                  </div>
                </div>
              );
            })()}
          </div>
        </section>

        {/* Creator's Own Dashboards Section */}
        {user && stores.length > 0 && (
          <section className="border-t border-black/10 bg-white py-10">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-[#171716]">
                    Tus catálogos y paneles de administración
                  </h2>
                  <p className="text-xs text-[#5C5B57]">
                    Cada catálogo tiene su propio dashboard privado para administrar productos, pedidos, envíos y diseño.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/crear/nueva')}
                  className="min-h-[38px] px-4 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-[#FAF9F6] hover:bg-neutral-100 cursor-pointer self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Crear otro catálogo</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {stores.map((myStore) => (
                  <article
                    key={myStore.id}
                    className="p-5 rounded-xl border border-black/10 bg-[#FAF9F6] flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5C5B57]">
                        <span className="font-mono-num truncate">
                          /tienda/{myStore.slug}
                        </span>
                        <span className="shrink-0 font-medium text-[#171716]">
                          {myStore.status === 'pending_approval'
                            ? 'En revisión'
                            : myStore.status === 'suspended'
                              ? 'Suspendido'
                              : myStore.published
                                ? 'Publicado'
                                : 'Pausado'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        {myStore.logoUrl ? (
                          <ResilientImage
                            src={myStore.logoUrl}
                            alt={`Logo de ${myStore.storeName}`}
                            fallbackTitle={myStore.storeName}
                            className="w-11 h-11 rounded-lg object-contain p-1 border border-black/10 bg-white shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg border border-black/10 bg-white flex items-center justify-center text-[#5C5B57] shrink-0">
                            <Store className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-[#171716] truncate">
                            {myStore.storeName}
                          </h3>
                          <p className="text-xs text-[#5C5B57] tabular-nums">
                            {myStore.productsCount} productos · {myStore.ordersCount} pedidos
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-black/10">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/panel/${myStore.slug}`)}
                        className="flex-1 min-h-[38px] px-3.5 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 cursor-pointer"
                      >
                        <LayoutDashboard className="w-3.5 h-3.5" />
                        <span>Abrir mi dashboard</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/tienda/${myStore.slug}`)}
                        className="min-h-[38px] px-3 py-2 inline-flex items-center gap-1 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                      >
                        <Store className="w-3.5 h-3.5" />
                        <span>Tienda</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

      </main>

      <footer className="landing-footer border-t border-[#DDE5DA] bg-[#172B1D] text-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#5C5B57]">
          <span className="font-semibold text-white">WhatsShop <span className="font-normal text-white/60">· Tu tienda digital</span></span>
          <div className="flex flex-wrap items-center gap-4">
            {user && (
              <button
                type="button"
                onClick={() => onNavigate('/panel')}
                className="font-medium text-white hover:underline cursor-pointer"
              >
                Mi Panel
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="font-medium text-[#A9D6A9] hover:underline cursor-pointer"
              >
                Panel General
              </button>
            )}
            <a
              href="/"
              aria-label="Conocer WhatsShop"
              className="font-medium text-white/70 hover:text-white hover:underline"
            >
              Powered by <span className="font-semibold">WhatsShop</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
