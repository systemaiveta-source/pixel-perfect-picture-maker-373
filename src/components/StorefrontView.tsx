import {
  ArrowRight,
  BadgeCheck,
  Check,
  ExternalLink,
  MessageCircle,
  Search,
  Share2,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { CatalogConfig, CatalogProduct } from '../types/catalog';
import type { PublicRatingSummary } from '../lib/catalogService';
import {
  buildSocialPreviewUrl,
  buildWhatsAppCatalogUrl,
  buildWhatsAppShareCatalogUrl,
  formatPrice,
  getEffectivePublicUrl,
  getRadiusClass,
  getStockLabel,
  sanitizePhoneDigits,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { getCategoryExperience } from '../data/categoryExperiences';
import { CategoryStorefrontSections } from './CategoryStorefrontSections';

interface StorefrontViewProps {
  config: CatalogConfig;
  products: CatalogProduct[];
  isVerified?: boolean;
  storeRating?: PublicRatingSummary;
  categoryNames?: string[];
  cartCount: number;
  isPreview?: boolean;
  isOwner?: boolean;
  onSelectProduct: (product: CatalogProduct) => void;
  onQuickAdd: (product: CatalogProduct) => void;
  onOpenCart: () => void;
  onOpenStudio?: (tab?: 'design' | 'whatsapp') => void;
  onProductConsulted?: (product: CatalogProduct, source: 'view' | 'whatsapp') => void;
  onOpenOrderTracker?: (orderId?: string) => void;
}

type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'name-asc';

export function StorefrontView({
  config,
  products,
  isVerified = false,
  storeRating,
  categoryNames,
  cartCount,
  isPreview = false,
  isOwner = false,
  onSelectProduct,
  onQuickAdd,
  onOpenCart,
  onOpenStudio,
  onProductConsulted,
  onOpenOrderTracker,
}: StorefrontViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const radius = getRadiusClass(config.cardRadius);
  const categoryExperience = getCategoryExperience(config.storeCategory);

  const visibleProducts = useMemo(() => {
    return products.filter((p) =>
      config.showOutOfStock ? true : p.stockStatus !== 'out_of_stock'
    );
  }, [products, config.showOutOfStock]);

  const categories = useMemo(() => {
    const unique = new Map<string, string>();
    const sourceNames = categoryNames && categoryNames.length
      ? categoryNames
      : visibleProducts.map((product) => product.category);
    for (const rawName of sourceNames) {
      const name = String(rawName || '').trim();
      const key = name.toLocaleLowerCase();
      if (name && !unique.has(key)) unique.set(key, name);
    }
    return ['Todos', ...Array.from(unique.values())];
  }, [visibleProducts, categoryNames]);

  const filteredProducts = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = visibleProducts.filter((product) => {
      const matchCat =
        selectedCategory === 'Todos' || product.category.trim() === selectedCategory;
      if (!matchCat) return false;
      if (!query) return true;
      return (
        product.name.toLowerCase().includes(query) ||
        product.description.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query) ||
        product.sku.toLowerCase().includes(query)
      );
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'price-asc':
          return a.price - b.price;
        case 'price-desc':
          return b.price - a.price;
        case 'name-asc':
          return a.name.localeCompare(b.name, 'es');
        case 'featured':
        default:
          return Number(b.featured) - Number(a.featured);
      }
    });
  }, [visibleProducts, selectedCategory, searchQuery, sortBy]);

  const whatsappDirectChat = `https://wa.me/${sanitizePhoneDigits(config.whatsappNumber)}`;
  const whatsappCatalogLink = buildWhatsAppCatalogUrl(config);
  const publicUrl = getEffectivePublicUrl(config);
  const shareableStoreUrl = buildSocialPreviewUrl(config);
  const whatsappShareUrl = buildWhatsAppShareCatalogUrl(config, shareableStoreUrl);

  const requestOnlyCategories = new Set(['viajes', 'inmobiliaria', 'hoteles', 'servicios', 'clinicas', 'talleres', 'construccion', 'transporte', 'educacion', 'eventos', 'fotografia', 'lavanderia', 'opticas', 'mascotas', 'imprenta']);
  const categoryAction = requestOnlyCategories.has(config.storeCategory || '')
    ? (config.storeCategory === 'inmobiliaria' ? 'Ver propiedad' : config.storeCategory === 'hoteles' ? 'Ver habitación' : config.storeCategory === 'viajes' ? 'Consultar paquete' : config.storeCategory === 'clinicas' ? 'Ver servicio' : 'Solicitar información')
    : config.storeCategory === 'restaurante' || config.storeCategory === 'panaderia'
      ? 'Agregar al pedido'
      : 'Agregar';
  const ratioClass = config.imageRatio === '1:1' ? 'aspect-square' : 'aspect-[4/3]';
  const categoryImageRatio = config.storeCategory === 'viajes' || config.storeCategory === 'inmobiliaria' || config.storeCategory === 'hoteles' || config.storeCategory === 'fotografia'
    ? 'aspect-[16/10]'
    : config.storeCategory === 'joyeria' || config.storeCategory === 'ropa' || config.storeCategory === 'belleza'
      ? 'aspect-square'
      : ratioClass;
  const gridColsClass =
    config.gridColumns === 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

  const handleCopyStoreLink = async () => {
    try {
      await navigator.clipboard.writeText(shareableStoreUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked in restricted frames
    }
  };

  const handleShareProduct = async (product: CatalogProduct) => {
    // The Edge Function returns crawler-ready Open Graph HTML; browsers are
    // redirected to the canonical storefront URL after the preview is read.
    // The public share URL carries only the product reference. Image storage
    // filenames and database cache keys stay out of the URL shared with customers.
    const productUrl = buildSocialPreviewUrl(config, product.id);
    const price = config.showPrices ? ` • ${formatPrice(product.price, config.currency)}` : '';
    const description = product.description.trim().slice(0, 180);
    const shareText = `${product.name}${price}\n${description}\nDescúbrelo en ${config.storeName} — WhatsShop`.trim();

    if (navigator.share) {
      try {
        await navigator.share({ title: product.name, text: shareText, url: productUrl });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }

    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${productUrl}`)}`;
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const handleOpenProduct = (product: CatalogProduct) => {
    onProductConsulted?.(product, 'view');
    onSelectProduct(product);
  };

  return (
    <div data-store-category={config.storeCategory || "tienda"} className={`storefront-page storefront-category-${(config.storeCategory || "tienda").replace(/[^a-z0-9-]/g, "")} w-full min-w-0 min-h-screen overflow-x-clip bg-[var(--canvas)] text-[var(--ink)] transition-colors duration-200`}>
      {config.showAnnouncement && config.announcementText.trim() && !bannerDismissed && (
        <div className="bg-[var(--accent)] text-[var(--accent-ink)] px-4 py-2 text-xs font-medium">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
            <p className="truncate mx-auto">{config.announcementText}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Cerrar anuncio"
              className="shrink-0 p-1 opacity-80 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="border-b border-[var(--hairline)] bg-[var(--surface)]/85 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#inicio"
            aria-label={`Inicio de ${config.storeName || 'la tienda'}`}
            className="inline-flex flex-col items-start gap-0.5 font-display text-xl font-semibold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
          >
            <span className="inline-flex items-center gap-2.5">
              {config.logoUrl && (
                <ResilientImage
                  src={config.logoUrl}
                  alt={`Logo de ${config.storeName}`}
                  fallbackTitle={config.storeName}
                  className={`w-8 h-8 object-contain p-0.5 border border-[var(--hairline)] bg-[var(--canvas)] shrink-0 ${radius}`}
                />
              )}
              <span>{config.storeName || 'Mi Catálogo'}</span>
              {isVerified && <BadgeCheck className="w-4 h-4 text-sky-500 fill-sky-500/10 shrink-0" aria-label="Tienda verificada" />}
              {storeRating && storeRating.count > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--ink-muted)]">
                  <span className="text-amber-500">★</span>
                  {storeRating.average.toFixed(1)} ({storeRating.count})
                </span>
              )}
            </span>
            <span className="ml-10 inline-flex items-center gap-1.5 font-sans text-[9px] font-medium leading-none tracking-wide text-[var(--ink-muted)]">
              <span>Creado con</span>
              <img
                src="/whatsshop-logo.svg"
                alt="WhatsShop"
                width="58"
                height="26"
                decoding="async"
                className="h-[13px] w-auto max-w-[58px] object-contain opacity-90"
              />
            </span>
          </a>

          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--ink-muted)]"
          >
            <a
              href="#catalogo"
              className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              {categoryExperience.collectionLabel}
            </a>
            <a
              href="#categorias"
              className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              Categorías
            </a>
            {isOwner && !isPreview && onOpenStudio && (
              <button
                type="button"
                onClick={() => onOpenStudio('design')}
                className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Personalizar
              </button>
            )}
            <a
              href="#whatsapp"
              className="hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
            >
              WhatsApp
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {onOpenOrderTracker && !isPreview && (
              <button
                type="button"
                onClick={() => onOpenOrderTracker()}
                className={`min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium border border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${radius}`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Seguir pedido</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCart}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer ${radius}`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">Bolsa ({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      <main id="inicio">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5"><p className="text-xs font-semibold tracking-wide uppercase text-[var(--ink-muted)]">{categoryExperience.headline}</p><p className="mt-1 text-sm text-[var(--ink-muted)]">{categoryExperience.storefrontIntro}</p></div>
        {/* Hero Section */}
        {config.heroLayout === 'split' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
                <div className="space-y-5">
                  {config.logoUrl && (
                    <ResilientImage
                      src={config.logoUrl}
                      alt={`Logo de ${config.storeName}`}
                      fallbackTitle={config.storeName}
                      className={`w-16 h-16 object-contain p-1 border border-[var(--hairline)] bg-[var(--surface)] ${radius}`}
                    />
                  )}
                  <p className="text-xs font-medium text-[var(--ink-muted)]">
                    {config.locationLine}
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-balance">
                    {config.storyTitle}
                  </h1>
                  <p className="text-base leading-relaxed text-[var(--ink-muted)] max-w-[54ch]">
                    {config.tagline}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href="#catalogo"
                    className={`min-h-[44px] px-6 py-2.5 inline-flex items-center gap-2 text-sm font-medium bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity whitespace-nowrap ${radius}`}
                  >
                    <span>{config.heroCtaLabel || 'Explorar catálogo'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>

                  {isOwner && !isPreview && onOpenStudio ? (
                    <button
                      type="button"
                      onClick={() => onOpenStudio('design')}
                      className={`min-h-[44px] px-5 py-2.5 inline-flex items-center gap-2 text-sm font-medium border border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap cursor-pointer ${radius}`}
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      <span>Personalizar diseño</span>
                    </button>
                  ) : (
                    <a
                      href={whatsappDirectChat}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`min-h-[44px] px-5 py-2.5 inline-flex items-center gap-2 text-sm font-medium border border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap ${radius}`}
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>WhatsApp directo</span>
                    </a>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6">
                <div
                  className={`h-full min-h-[260px] lg:min-h-[420px] overflow-hidden bg-[var(--surface-muted)] border border-[var(--hairline)] ${radius}`}
                >
                  <ResilientImage
                    src={config.heroImageUrl}
                    alt={config.storeName}
                    fallbackTitle={config.storeName}
                    className="w-full h-full object-cover aspect-[16/9] lg:aspect-auto"
                  />
                </div>
              </div>
            </div>
          </section>
        )}

        {config.heroLayout === 'centered' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
            <div className="max-w-3xl mx-auto text-center space-y-5">
              {config.logoUrl && (
                <ResilientImage
                  src={config.logoUrl}
                  alt={`Logo de ${config.storeName}`}
                  fallbackTitle={config.storeName}
                  className={`w-16 h-16 mx-auto object-contain p-1 border border-[var(--hairline)] bg-[var(--surface)] ${radius}`}
                />
              )}
              <p className="text-xs font-medium text-[var(--ink-muted)]">
                {config.locationLine}
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08] text-balance">
                {config.storyTitle}
              </h1>
              <p className="text-base leading-relaxed text-[var(--ink-muted)] max-w-[58ch] mx-auto">
                {config.tagline}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <a
                  href="#catalogo"
                  className={`min-h-[44px] px-6 py-2.5 inline-flex items-center gap-2 text-sm font-medium bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity whitespace-nowrap ${radius}`}
                >
                  <span>{config.heroCtaLabel || 'Explorar catálogo'}</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
                {isOwner && !isPreview && onOpenStudio && (
                  <button
                    type="button"
                    onClick={() => onOpenStudio('design')}
                    className={`min-h-[44px] px-5 py-2.5 inline-flex items-center gap-2 text-sm font-medium border border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap cursor-pointer ${radius}`}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>Personalizar diseño</span>
                  </button>
                )}
              </div>
            </div>
            <div
              className={`mt-10 overflow-hidden bg-[var(--surface-muted)] border border-[var(--hairline)] max-h-[440px] ${radius}`}
            >
              <ResilientImage
                src={config.heroImageUrl}
                alt={config.storeName}
                fallbackTitle={config.storeName}
                className="w-full h-full object-cover aspect-[16/9]"
              />
            </div>
          </section>
        )}

        {config.heroLayout === 'compact' && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--hairline)]">
              <div className="flex items-center gap-4">
                {config.logoUrl && (
                  <ResilientImage
                    src={config.logoUrl}
                    alt={`Logo de ${config.storeName}`}
                    fallbackTitle={config.storeName}
                    className={`w-14 h-14 object-contain p-1 border border-[var(--hairline)] bg-[var(--surface)] shrink-0 ${radius}`}
                  />
                )}
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[var(--ink-muted)]">
                    {config.locationLine}
                  </p>
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-balance">
                    {config.storyTitle}
                  </h1>
                </div>
              </div>
              {isOwner && !isPreview && onOpenStudio && (
                <button
                  type="button"
                  onClick={() => onOpenStudio('design')}
                  className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium border border-[var(--hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${radius}`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  <span>Personalizar catálogo</span>
                </button>
              )}
            </div>

            {config.heroImageUrl && (
              <div
                className={`overflow-hidden bg-[var(--surface-muted)] border border-[var(--hairline)] max-h-[280px] ${radius}`}
              >
                <ResilientImage
                  src={config.heroImageUrl}
                  alt={`Portada de ${config.storeName}`}
                  fallbackTitle={config.storeName}
                  className="w-full h-full object-cover aspect-[21/7]"
                />
              </div>
            )}
          </section>
        )}

        <CategoryStorefrontSections categoryId={config.storeCategory} storeName={config.storeName} />

        {/* Search & Category Filter Toolbar */}
        <section
          id="categorias"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-6"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-[var(--hairline)]">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[40px] px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${radius} ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--canvas)]'
                        : 'bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative min-w-[220px] sm:w-64">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar producto o SKU..."
                  aria-label="Buscar producto"
                  className={`w-full min-h-[40px] pl-10 pr-3.5 py-2 text-sm bg-[var(--surface)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Ordenar productos"
                className={`min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[var(--surface)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] cursor-pointer ${radius}`}
              >
                <option value="featured">Orden: Destacados</option>
                <option value="price-asc">Precio: menor a mayor</option>
                <option value="price-desc">Precio: mayor a menor</option>
                <option value="name-asc">Nombre: A–Z</option>
              </select>
            </div>
          </div>
        </section>

        {/* Product Collection Grid */}
        <section
          id="catalogo"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16"
        >
          <div className="flex items-baseline justify-between mb-6">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {selectedCategory === 'Todos' ? categoryExperience.collectionLabel : selectedCategory}
            </h2>
            <span className="text-xs text-[var(--ink-muted)] tabular-nums">
              {filteredProducts.length}{' '}
              {filteredProducts.length === 1 ? categoryExperience.itemLabel : `${categoryExperience.itemLabel}s`}
            </span>
          </div>

          {filteredProducts.length === 0 ? (
            <div
              className={`py-16 px-6 text-center bg-[var(--surface)] border border-[var(--hairline)] space-y-3 ${radius}`}
            >
              <p className="text-base font-medium">
                {products.length === 0
                  ? 'Este catálogo aún está agregando productos'
                  : 'No encontramos productos con esa búsqueda'}
              </p>
              <p className="text-sm text-[var(--ink-muted)]">
                {products.length === 0
                  ? 'Vuelve pronto o escribe directamente por WhatsApp para consultar disponibilidad.'
                  : 'Prueba otra palabra clave o vuelve a seleccionar todas las categorías.'}
              </p>
              {products.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('Todos');
                    setSearchQuery('');
                  }}
                  className={`mt-2 min-h-[40px] px-5 py-2 text-xs font-medium bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer ${radius}`}
                >
                  Ver todo el catálogo
                </button>
              )}
            </div>
          ) : (
            <div className={`grid ${gridColsClass} gap-6 lg:gap-8`}>
              {filteredProducts.map((product) => {
                const isOutOfStock = product.stockStatus === 'out_of_stock';
                const hasDiscount =
                  typeof product.compareAtPrice === 'number' &&
                  product.compareAtPrice > product.price;
                return (
                  <article
                    key={product.id}
                    className={`group flex flex-col bg-[var(--surface)] border border-[var(--hairline)] overflow-hidden transition-transform duration-200 hover:-translate-y-0.5 ${radius}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenProduct(product)}
                      className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-pointer"
                    >
                      <div className={`w-full overflow-hidden bg-[var(--surface-muted)] ${categoryImageRatio}`}>
                        <ResilientImage
                          src={product.imageUrl}
                          alt={product.name}
                          fallbackTitle={product.name}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </div>
                    </button>

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <button
                        type="button"
                        onClick={() => handleOpenProduct(product)}
                        className="text-left space-y-1.5 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                          <span>{product.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getStockLabel(product.stockStatus)}</span>
                          {hasDiscount && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-[var(--accent)]">Oferta</span>
                            </>
                          )}
                          {config.showSku && product.sku && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">{product.sku}</span>
                            </>
                          )}
                        </div>
                        <h3 className="text-base font-semibold leading-snug text-[var(--ink)]">
                          {product.name}
                        </h3>
                        <p className="text-xs leading-relaxed text-[var(--ink-muted)] line-clamp-2">
                          {product.description}
                        </p>
                        {product.categoryData && Object.entries(product.categoryData).filter(([, value]) => String(value || '').trim()).slice(0, 3).length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {Object.entries(product.categoryData).filter(([, value]) => String(value || '').trim()).slice(0, 3).map(([key, value]) => {
                              const field = categoryExperience.fields.find((item) => item.key === key);
                              return (
                                <span key={key} className="inline-flex max-w-full rounded-full border border-[var(--hairline)] bg-[var(--surface-muted)] px-2.5 py-1 text-[10px] leading-tight text-[var(--ink-muted)]">
                                  <strong className="mr-1 font-medium text-[var(--ink)]">{field?.label || key}:</strong>
                                  <span className="truncate">{value}</span>
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </button>

                      <div className="pt-3 border-t border-[var(--hairline)] flex items-center justify-between gap-2">
                        {config.showPrices ? (
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="text-[15px] font-semibold tabular-nums text-[var(--ink)]">
                              {formatPrice(product.price, config.currency)}
                            </span>
                            {hasDiscount && product.compareAtPrice && (
                              <span className="text-xs line-through tabular-nums text-[var(--ink-muted)]">
                                {formatPrice(product.compareAtPrice, config.currency)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--ink-muted)]">
                            Consultar precio
                          </span>
                        )}

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleShareProduct(product)}
                            aria-label={`Compartir ${product.name}`}
                            title="Compartir producto"
                            className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium border border-[var(--hairline)] text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer ${radius}`}
                          >
                            <Share2 className="w-4 h-4" />
                            <span className="hidden sm:inline">Compartir</span>
                          </button>
                          <button
                            type="button"
                            disabled={isOutOfStock}
                            onClick={() => requestOnlyCategories.has(config.storeCategory || '') ? handleOpenProduct(product) : onQuickAdd(product)}
                            className={`min-h-[40px] px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${radius} ${
                              isOutOfStock
                                ? 'bg-[var(--surface-muted)] text-[var(--ink-muted)]'
                                : 'bg-[var(--surface-muted)] text-[var(--ink)] hover:bg-[var(--accent)] hover:text-[var(--accent-ink)]'
                            }`}
                          >
                            {isOutOfStock ? 'No disponible' : categoryAction}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Direct WhatsApp & Store Story Section */}
        <section
          id="whatsapp"
          className="border-t border-[var(--hairline)] bg-[var(--surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-xs font-medium text-[var(--ink-muted)]">
                Atención directa · {config.whatsappNumber}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
                Pedidos personalizados y consultas al instante
              </h2>
              <p className="text-sm leading-relaxed text-[var(--ink-muted)] max-w-[62ch]">
                {config.storyBody}
              </p>
              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--ink-muted)]">
                <span>{config.hoursLine}</span>
                <span aria-hidden="true">·</span>
                <span>{config.deliveryNote}</span>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3 lg:items-end">
              <a
                href={whatsappDirectChat}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-h-[44px] px-6 py-2.5 inline-flex items-center justify-center gap-2 text-sm font-medium bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity whitespace-nowrap ${radius}`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>Chatear por WhatsApp</span>
              </a>

              <a
                href={whatsappCatalogLink}
                target="_blank"
                rel="noopener noreferrer"
                className={`min-h-[44px] px-6 py-2.5 inline-flex items-center justify-center gap-2 text-sm font-medium border border-[var(--hairline)] bg-[var(--canvas)] text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors whitespace-nowrap ${radius}`}
              >
                <ExternalLink className="w-4 h-4" />
                <span>Ver catálogo en app de WhatsApp</span>
              </a>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Compartir tienda</span>
                </a>
                <span aria-hidden="true" className="text-xs text-[var(--ink-muted)]">·</span>
                <button
                  type="button"
                  onClick={handleCopyStoreLink}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5" /> : null}
                  <span>{copiedLink ? 'Enlace copiado' : 'Copiar enlace'}</span>
                </button>
              </div>

              {isOwner && !isPreview && onOpenStudio && (
                <button
                  type="button"
                  onClick={() => onOpenStudio('whatsapp')}
                  className="text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] underline cursor-pointer pt-1"
                >
                  Configurar enlace en mi WhatsApp Business
                </button>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--hairline)] bg-[var(--canvas)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[var(--ink-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            {config.logoUrl && (
              <ResilientImage
                src={config.logoUrl}
                alt={`Logo de ${config.storeName}`}
                fallbackTitle={config.storeName}
                className={`w-6 h-6 object-contain p-0.5 border border-[var(--hairline)] bg-[var(--surface)] shrink-0 ${radius}`}
              />
            )}
            <span className="font-medium text-[var(--ink)]">{config.storeName}</span>
            <span aria-hidden="true">·</span>
            <span>{config.locationLine}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {isOwner && !isPreview && onOpenStudio && (
              <>
                <button
                  type="button"
                  onClick={() => onOpenStudio('whatsapp')}
                  className="font-medium text-[var(--ink)] hover:underline cursor-pointer"
                >
                  Publicar en WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => onOpenStudio('design')}
                  className="font-medium text-[var(--ink)] hover:underline cursor-pointer"
                >
                  Personalizar catálogo
                </button>
              </>
            )}
            <a
              href="/"
              aria-label="Conocer WhatsShop"
              className="font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:underline"
            >
              Powered by <span className="font-semibold">WhatsShop</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
