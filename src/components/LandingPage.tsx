import {
  ArrowRight,
  Check,
  ExternalLink,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  MessageCircle,
  Plus,
  ShieldCheck,
  Smartphone,
  Store,
  Search,
} from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useState } from 'react';
import {
  getPublicStoresDirectory, getPublicMarketplaceProducts, PLAN_CATALOG,
  type PublicMarketplaceProduct,
} from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import { SUBSCRIPTION_OPTIONS } from '../lib/subscriptionPlans';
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
            <a
              href="#como-funciona"
              className="hover:text-[#171716] transition-colors whitespace-nowrap shrink-0"
            >
              Cómo funciona
            </a>
            <a
              href="#buscar-comercios"
              className="hover:text-[#171716] transition-colors whitespace-nowrap shrink-0"
            >
              Comercios
            </a>
            <a
              href="#planes"
              className="hover:text-[#171716] transition-colors whitespace-nowrap shrink-0"
            >
              Planes
            </a>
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
        {/* Hero Split */}
        <section className="landing-hero relative overflow-hidden bg-[#F0F5ED] px-4 sm:px-6 lg:px-10 py-10 sm:py-16 lg:py-24">
          <div className="landing-hero-grid max-w-[1400px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
            <div className="landing-hero-copy lg:col-span-6 space-y-7">
              <p className="text-xs font-medium text-[#5C5B57]">
                Tu negocio, listo para vender online
              </p>

              <h1 className="font-display text-[2.8rem] sm:text-6xl lg:text-[5rem] font-extrabold tracking-[-0.055em] leading-[0.98] text-balance text-[#172B1D]">
                Haz que cada producto encuentre a su próximo cliente.
              </h1>

              <p className="text-base sm:text-lg leading-relaxed text-[#536257] max-w-[52ch]">
                Convierte tus productos en un catálogo profesional, muestra lo que vendes y permite que tus clientes armen su pedido desde cualquier teléfono. Comparte tu tienda en redes sociales y recibe el pedido directo en tu WhatsApp.{' '}
                <span className="font-mono-num text-[#171716]">/tienda/tu-negocio</span> en WhatsApp, Instagram, Facebook y TikTok.
              </p>

              {authError && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              {profile?.status === 'suspended' && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Tu cuenta se encuentra suspendida temporalmente. Contacta al administrador de la plataforma.
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={authLoading || signingIn}
                  onClick={handlePrimaryCta}
                  className="min-h-[52px] px-7 py-3.5 inline-flex items-center gap-2 text-sm font-bold rounded-full bg-[#176B3A] text-white shadow-lg shadow-[#176B3A]/20 hover:bg-[#12572F] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {user
                      ? stores.length > 0
                        ? 'Ir a mi panel de administrador'
                        : 'Completar registro y crear catálogo'
                      : 'Crear mi catálogo ahora'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <a
                  href="#buscar-comercios"
                  className="min-h-[52px] px-6 py-3.5 inline-flex items-center gap-2 text-sm font-semibold rounded-full border border-black/10 bg-white text-[#171716] hover:bg-neutral-50 transition-colors"
                >
                  <span>Ver catálogos de ejemplo</span>
                </a>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#5C5B57]">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#1B5E3A]" />
                  <span>Sin conocimientos técnicos</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#1B5E3A]" />
                  <span>Optimizado para Android y iPhone</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#1B5E3A]" />
                  <span>Espacio privado por tienda</span>
                </span>
              </div>
            </div>

            <div className="landing-hero-visual lg:col-span-6 lg:translate-y-1">
              <div className="overflow-hidden rounded-[2rem] border-[8px] border-white bg-white shadow-[0_35px_90px_rgba(20,60,35,0.22)]">
                <ResilientImage
                  src="/src/assets/images/hero_catalog_showcase_1795556693694.jpg"
                  alt="Vista de catálogo digital para WhatsApp"
                  fallbackTitle="Whashop"
                  className="w-full aspect-[16/10] object-cover"
                />
                <div className="p-5 sm:p-6 border-t border-black/5 flex items-center justify-between gap-4 text-xs bg-white">
                  <div>
                    <p className="font-semibold text-[#171716]">
                      Carrito automático directo a tu WhatsApp
                    </p>
                    <p className="text-[#5C5B57]">
                      Cada tienda envía los pedidos exclusivamente al número de su propietario.
                    </p>
                  </div>
                  <span className="font-mono-num text-[#1B5E3A] font-medium shrink-0">
                    /tienda/tu-marca
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Public marketplace search: discover merchants and products from the homepage */}
        <section id="buscar-comercios" className="border-t border-[#E6EAE3] bg-[#F6F8F4] py-14 sm:py-20">
          <div className="mx-auto max-w-7xl space-y-8 px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl space-y-3">
              <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#2E7D46]">Marketplace WhatsShop</p>
              <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#172B1D] sm:text-4xl">Descubre comercios y encuentra lo que buscas</h2>
              <p className="text-sm leading-relaxed text-[#647067]">Explora negocios activos y busca productos de distintas tiendas desde un solo lugar.</p>
              <label className="flex min-h-[58px] items-center gap-3 rounded-2xl border border-[#DCE5D9] bg-white px-4 shadow-sm focus-within:border-[#287A45] focus-within:ring-2 focus-within:ring-[#287A45]/10">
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
                    {matchingProducts.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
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

        {/* Shopping-style value proposition */}
        <section className="bg-white py-14 sm:py-20">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-10">
            <div className="mb-9 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
              <div className="max-w-2xl">
                <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-[#2E7D46]">Una tienda que trabaja contigo</p>
                <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#172B1D] sm:text-4xl">Todo lo que tu negocio necesita para vender mejor</h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-[#647067]">Una experiencia clara para tus clientes y herramientas sencillas para que administres tu negocio desde el celular.</p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <article className="group rounded-[1.75rem] bg-[#F2F6EF] p-7 transition-all hover:-translate-y-1 hover:shadow-xl">
                <div className="mb-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm">🛍️</div>
                <h3 className="mb-2 text-xl font-bold text-[#172B1D]">Tu catálogo, a tu manera</h3>
                <p className="text-sm leading-relaxed text-[#647067]">Publica fotos, precios, variantes y categorías en una tienda con la identidad de tu marca.</p>
              </article>
              <article className="group rounded-[1.75rem] bg-[#FFF5E9] p-7 transition-all hover:-translate-y-1 hover:shadow-xl">
                <div className="mb-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm">🧺</div>
                <h3 className="mb-2 text-xl font-bold text-[#172B1D]">Compra fácil y rápida</h3>
                <p className="text-sm leading-relaxed text-[#647067]">Tus clientes exploran productos, agregan al carrito y revisan su pedido antes de enviarlo.</p>
              </article>
              <article className="group rounded-[1.75rem] bg-[#EDF4F8] p-7 transition-all hover:-translate-y-1 hover:shadow-xl">
                <div className="mb-8 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm">💬</div>
                <h3 className="mb-2 text-xl font-bold text-[#172B1D]">Pedidos directo a WhatsApp</h3>
                <p className="text-sm leading-relaxed text-[#647067]">Recibe la solicitud del cliente en tu WhatsApp y continúa la atención sin intermediarios.</p>
              </article>
            </div>
            <div className="mt-7 flex flex-col items-center justify-between gap-4 rounded-[1.75rem] bg-[#172B1D] px-7 py-7 text-white sm:flex-row sm:px-10">
              <div>
                <p className="text-lg font-bold">Tu próximo cliente puede estar a un clic.</p>
                <p className="mt-1 text-sm text-white/70">Crea tu catálogo y empieza a compartirlo hoy.</p>
              </div>
              <button type="button" onClick={handlePrimaryCta} className="inline-flex min-h-[48px] items-center justify-center rounded-full bg-[#C8F169] px-7 py-3 text-sm font-extrabold text-[#172B1D] transition hover:bg-[#D8FA8C]">
                Crear mi tienda <ArrowRight className="ml-2 h-4 w-4" />
              </button>
            </div>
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

        {/* 3 Steps */}
        <section
          id="como-funciona"
          className="border-t border-black/10 bg-white py-14"
        >
          <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-10 space-y-12">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
                De una idea a tu tienda online en minutos
              </h2>
              <p className="text-sm text-[#5C5B57]">
                Diseñado para emprendedores, comercios locales y marcas que atienden pedidos desde el teléfono.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div className="p-8 rounded-[1.75rem] border border-[#E8EDE5] bg-[#F8FAF6] shadow-[0_12px_35px_rgba(20,50,25,0.06)] space-y-4 hover:-translate-y-1 transition-transform">
                <ShieldCheck className="w-6 h-6 text-[#1B5E3A]" />
                <h3 className="text-base font-semibold">1. Agrega tu WhatsApp</h3>
                <p className="text-xs leading-relaxed text-[#5C5B57]">
                  Escribe tu número de WhatsApp para recibir directamente los pedidos.
                </p>
              </div>

              <div className="p-8 rounded-[1.75rem] border border-[#E8EDE5] bg-[#F8FAF6] shadow-[0_12px_35px_rgba(20,50,25,0.06)] space-y-4 hover:-translate-y-1 transition-transform">
                <Layers className="w-6 h-6 text-[#1B5E3A]" />
                <h3 className="text-base font-semibold">2. Sube fotos y personaliza</h3>
                <p className="text-xs leading-relaxed text-[#5C5B57]">
                  Carga múltiples fotografías optimizadas, define categorías, ofertas, variantes, logotipo y la paleta visual de tu negocio.
                </p>
              </div>

              <div className="p-6 rounded-xl border border-black/10 bg-[#FAF9F6] space-y-3">
                <MessageCircle className="w-6 h-6 text-[#1B5E3A]" />
                <h3 className="text-base font-semibold">3. Comparte y recibe pedidos</h3>
                <p className="text-xs leading-relaxed text-[#5C5B57]">
                  Tus clientes eligen productos, ven el total en su carrito y presionan Realizar pedido por WhatsApp directo hacia tu chat.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Subscription plans and included benefits */}
        <section id="planes" className="py-16 sm:py-24 border-t border-[#E6EAE3] bg-[#F3F6F0]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-7">
            <div className="max-w-2xl space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">Planes de suscripción</h2>
              <p className="text-sm text-[#5C5B57]">Elige la duración que mejor se adapte a tu negocio. Tu tienda conserva sus productos, pedidos, agentes y enlace público al cambiar de membresía.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {Object.entries(SUBSCRIPTION_OPTIONS).map(([key, option]) => {
                const plan = PLAN_CATALOG[option.plan];
                return (
                  <article key={key} className="rounded-[1.5rem] border border-black/5 bg-white p-6 flex flex-col gap-4 shadow-[0_12px_35px_rgba(0,0,0,0.045)] hover:-translate-y-1 hover:shadow-[0_18px_45px_rgba(0,0,0,0.08)] transition-all">
                    <div className="space-y-1">
                      <p className="text-xs font-medium text-[#1B5E3A]">{option.label}</p>
                      <h3 className="text-lg font-semibold">{plan.name}</h3>
                      <p className="text-2xl font-semibold tabular-nums">{option.price} <span className="text-xs font-normal text-[#5C5B57]">USD · {option.description}</span></p>
                    </div>
                    <ul className="space-y-2 text-xs text-[#4F4E49]">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex gap-2">
                          <span className="text-[#1B5E3A]">✓</span>
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>
                    <button type="button" onClick={handlePrimaryCta} className="mt-auto min-h-[42px] rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer">
                      Elegir esta opción
                    </button>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* Published Stores Directory */}
        <section id="tiendas" className="py-16 sm:py-24 border-t border-[#E6EAE3] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
                  Catálogos públicos creados en la plataforma
                </h2>
                <p className="text-sm text-[#5C5B57]">
                  Cada negocio cuenta con su propia dirección independiente y su número de atención.
                </p>
              </div>
              <span className="text-xs text-[#5C5B57] tabular-nums">
                {visibleDirectory.length} {visibleDirectory.length === 1 ? 'tienda activa' : 'tiendas activas'}
              </span>
            </div>

            {loadingDir ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-44 rounded-xl border border-black/10 bg-white animate-pulse"
                  />
                ))}
              </div>
            ) : visibleDirectory.length === 0 ? (
              <div className="p-8 rounded-xl border border-black/10 bg-white text-center space-y-3">
                <Smartphone className="w-8 h-8 mx-auto text-[#5C5B57]" strokeWidth={1.5} />
                <p className="text-sm font-medium">Sé el primer negocio en publicar tu catálogo</p>
                <p className="text-xs text-[#5C5B57] max-w-md mx-auto">
                  Regístrate gratis con tu WhatsApp y obtén al instante tu enlace personalizado listo para compartir.
                </p>
                <button
                  type="button"
                  onClick={handlePrimaryCta}
                  className="min-h-[40px] px-5 py-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white cursor-pointer"
                >
                  Crear mi catálogo ahora
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleDirectory.map((store) => (
                  <article
                    key={store.id}
                    className="p-6 rounded-[1.5rem] border border-black/5 bg-white flex flex-col justify-between gap-4 shadow-[0_10px_35px_rgba(0,0,0,0.04)] hover:-translate-y-1 hover:shadow-lg transition-all"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs text-[#5C5B57]">
                        <span className="font-mono-num truncate">/tienda/{store.slug}</span>
                        <span className="tabular-nums shrink-0">
                          {store.productsCount} prod.
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        {store.logoUrl ? (
                          <ResilientImage
                            src={store.logoUrl}
                            alt={`Logo de ${store.storeName}`}
                            fallbackTitle={store.storeName}
                            className="w-12 h-12 rounded-lg object-contain p-1 border border-black/10 bg-[#FAF9F6] shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg border border-black/10 bg-[#FAF9F6] flex items-center justify-center text-[#5C5B57] shrink-0">
                            <Store className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-[#171716] truncate">
                            {store.storeName}
                          </h3>
                          <p className="text-xs text-[#5C5B57] line-clamp-2 leading-relaxed">
                            {store.tagline}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-black/10 flex items-center justify-between gap-2">
                      <span className="text-xs text-[#5C5B57] truncate">
                        Pedidos por WhatsApp
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {user && store.ownerUid === user.uid && (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/panel/${store.slug}`)}
                            className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1 text-xs font-medium rounded-lg border border-[#1B5E3A]/35 text-[#1B5E3A] bg-white hover:bg-[#1B5E3A]/5 cursor-pointer"
                          >
                            <LayoutDashboard className="w-3.5 h-3.5" />
                            <span>Mi panel</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate(`/tienda/${store.slug}`)}
                          className="min-h-[36px] px-3.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 cursor-pointer"
                        >
                          <span>Ver catálogo</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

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
