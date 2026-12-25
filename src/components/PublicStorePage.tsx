import { ArrowLeft, LayoutDashboard, MessageCircle, Store } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FONT_PAIRINGS, THEME_PALETTES } from '../data/defaultCatalog';
import {
  getPublicCatalogRatings,
  getStoreBundle,
  recordProductConsultation,
  recordToCatalogProduct,
  storeToCatalogConfig,
  submitPublicOrder,
  uploadOrderPaymentProof,
  type PublicRatingSummary,
} from '../lib/catalogService';
import type {
  CartItem,
  CatalogProduct,
  CategoryRecord,
  StoreRecord,
  StoreSettingsRecord,
  UserProfile,
} from '../types/catalog';
import { toAbsoluteMediaUrl, type OrderCustomerDetails } from '../utils/catalogHelpers';
import { CartDrawer } from './CartDrawer';
import { OrderTrackerModal } from './OrderTrackerModal';
import { useStoreAppBranding } from './PwaInstallPrompt';
import { ProductModal } from './ProductModal';
import { StorefrontView } from './StorefrontView';
import { StoreReviewsManager } from './StoreReviewsManager';
import { searchMetadata } from '../utils/searchMetadata';
import { OberMerchantUnavailableError, isOberMerchantUnavailablePayload } from '../utils/oberQuote';
import { supabase } from '../lib/supabase';

function getAccessibleAccentText(hexColor: string): string {
  const normalized = hexColor.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(normalized)) return '#FFFFFF';
  const full = normalized.length === 3 ? normalized.split('').map((part) => part + part).join('') : normalized;
  const channels = [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  return luminance > 0.179 ? '#171716' : '#FFFFFF';
}

interface PublicStorePageProps {
  slug: string;
  currentUid: string | null;
  customerProfile?: UserProfile | null;
  onNavigate: (path: string) => void;
  initialTrackingOrderId?: string;
}

export function PublicStorePage({
  slug,
  currentUid,
  customerProfile = null,
  onNavigate,
  initialTrackingOrderId = '',
}: PublicStorePageProps) {
  const { setBranding } = useStoreAppBranding();
  const isOberEmbed = new URLSearchParams(window.location.search).get('embed') === 'ober';
  useEffect(() => {
    if (!isOberEmbed) return;
    try { window.sessionStorage.setItem('whatsshop:preferred-delivery', 'ober'); } catch { /* storage may be disabled */ }
  }, [isOberEmbed, slug]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [storeLogoLoaded, setStoreLogoLoaded] = useState(false);

  const [bundle, setBundle] = useState<{
    store: StoreRecord;
    settings: StoreSettingsRecord;
    categories: CategoryRecord[];
    products: CatalogProduct[];
  } | null>(null);

  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [trackerOpen, setTrackerOpen] = useState(false);
  const [trackerOrderId, setTrackerOrderId] = useState(initialTrackingOrderId || '');
  const [urlAgentActionToken] = useState(() => new URLSearchParams(window.location.search).get('agente') || '');
  const [urlOwnerActionToken] = useState(() => new URLSearchParams(window.location.search).get('propietario') || '');
  const [reviewsManagerOpen, setReviewsManagerOpen] = useState(false);
  const [recentOrderIds, setRecentOrderIds] = useState<string[]>([]);
  // Preserve the created tracking code if proof upload needs to be retried.
  const pendingOrderTrackingCodes = useRef<Record<string, string>>({});
  const [publicRatings, setPublicRatings] = useState<{ store: PublicRatingSummary; products: Record<string, PublicRatingSummary> }>({ store: { average: 0, count: 0 }, products: {} });
  const [publicBranches, setPublicBranches] = useState<Array<{branch_id:string;store_id:string;slug:string;name:string;city:string;store_address:string;is_primary:boolean}>>([]);

  useEffect(() => {
    let active = true;
    supabase.rpc('get_public_business_branches', { p_store_slug: slug }).then(({ data, error }) => {
      if (!active) return;
      if (error || !Array.isArray(data)) { setPublicBranches([]); return; }
      setPublicBranches(data as Array<{branch_id:string;store_id:string;slug:string;name:string;city:string;store_address:string;is_primary:boolean}>);
    });
    return () => { active = false; };
  }, [slug]);

  const cartStorageKey = `wa_cart_${slug}`;
  const ordersStorageKey = `wa_recent_orders_${slug}`;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(cartStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCartItems(parsed);
      } else {
        setCartItems([]);
      }
    } catch {
      setCartItems([]);
    }
  }, [cartStorageKey]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(ordersStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setRecentOrderIds(parsed.filter((v) => typeof v === 'string'));
        }
      } else {
        setRecentOrderIds([]);
      }
    } catch {
      setRecentOrderIds([]);
    }
  }, [ordersStorageKey]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pedidoParam = initialTrackingOrderId.trim() || params.get('pedido')?.trim() || '';
    if (!pedidoParam) return;
    setTrackerOrderId(pedidoParam);
    setTrackerOpen(true);
    // Keep path-based /seguimiento links intact for iOS app/webview navigation.
    // Only consume legacy query parameters after copying their value into state.
    if (!initialTrackingOrderId) {
      params.delete('pedido');
      params.delete('producto');
      params.delete('agente');
      params.delete('propietario');
      const query = params.toString();
      const nextUrl = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [slug, currentUid, initialTrackingOrderId]);

  useEffect(() => {
    const productId = new URLSearchParams(window.location.search).get('producto')?.trim();
    if (!productId || !bundle || new URLSearchParams(window.location.search).has('pedido')) return;
    const sharedProduct = bundle.products.find((product) => product.id === productId);
    if (sharedProduct) setSelectedProduct(sharedProduct);
  }, [bundle, slug]);

  useEffect(() => {
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify(cartItems));
    } catch {
      // Storage quota ignored
    }
  }, [cartItems, cartStorageKey]);

  const [storeId, setStoreId] = useState<string | null>(null);
  // Agent storefronts render the parent catalog, so live product/category
  // subscriptions must target the catalog owner rather than the child store.
  const [catalogStoreId, setCatalogStoreId] = useState<string | null>(null);
  const loadBundleRef = useRef<(silent: boolean) => void>(() => {});

  useEffect(() => {
    let active = true;
    let requestSeq = 0;
    let isAuthorizedAdminPreview = false;
    const load = (silent: boolean) => {
      const seq = ++requestSeq;
      if (!silent) { setLoading(true); setLoadError(''); }
      // Always ask the server for fresh catalog data so merchant changes show
      // up without clearing caches or reinstalling the app.
      (async () => {
        const previewRequested = new URLSearchParams(window.location.search).get('admin-preview') === '1';
        isAuthorizedAdminPreview = false;

        if (previewRequested) {
          // The live editor preview is also used by the store owner, not only
          // by the platform administrator. Fetch through RLS, then authorize
          // the preview against the actual signed-in user and store owner.
          const previewBundle = await getStoreBundle(slug, false);
          if (!previewBundle) return null;

          const isStoreOwner = Boolean(currentUid && currentUid === previewBundle.store.ownerUid);
          let isPlatformAdmin = false;
          let isDelegatedStoreAdmin = false;
          if (!isStoreOwner) {
            const { data: adminResult, error: adminError } = await supabase.rpc('is_platform_admin');
            isPlatformAdmin = !adminError && adminResult === true;
          }
          // Store staff with permission to edit/view settings must also be able
          // to inspect the real catalog in the editor preview. This check is
          // scoped to the exact store and signed-in user; RLS remains enforced.
          if (!isStoreOwner && !isPlatformAdmin && currentUid) {
            const { data: assignment, error: assignmentError } = await supabase
              .from('store_user_role_assignments')
              .select('store_access_roles(permissions,is_active)')
              .eq('store_id', previewBundle.store.id)
              .eq('user_id', currentUid)
              .eq('is_active', true)
              .maybeSingle();
            if (!assignmentError) {
              const relatedRole = assignment?.store_access_roles as
                | { permissions?: Record<string, string[]>; is_active?: boolean }
                | Array<{ permissions?: Record<string, string[]>; is_active?: boolean }>
                | null;
              const role = Array.isArray(relatedRole) ? relatedRole[0] : relatedRole;
              const settingsPermissions = role?.permissions?.settings || [];
              const inventoryPermissions = role?.permissions?.inventory || [];
              isDelegatedStoreAdmin = Boolean(role?.is_active) && (
                settingsPermissions.includes('view') ||
                settingsPermissions.includes('edit') ||
                inventoryPermissions.includes('view')
              );
            }
          }
          isAuthorizedAdminPreview = isStoreOwner || isPlatformAdmin || isDelegatedStoreAdmin;
          return isAuthorizedAdminPreview ? previewBundle : null;
        }

        return getStoreBundle(slug, true);
      })()
        .then((res) => {
          if (!active || seq !== requestSeq) return;
          if (!res || (!res.store.published && !isAuthorizedAdminPreview) || res.store.status !== 'active') {
            if (!silent) setLoadError('La tienda no fue encontrada o no está publicada para visitantes.');
            setBundle(null);
            setStoreId(null);
            setCatalogStoreId(null);
            return;
          }
          setStoreId(res.store.id);
          setCatalogStoreId(res.store.parentStoreId || res.store.id);
          setBundle({
            store: res.store,
            settings: res.settings,
            categories: res.categories,
            products: res.products.map(recordToCatalogProduct),
          });
        })
        .catch((error: unknown) => {
          console.error('WhatsShop public catalog load failed:', { slug, error });
          if (active && !silent) {
            setLoadError(error instanceof Error ? error.message : String(error || 'Error desconocido al cargar el catálogo.'));
            setBundle(null);
          }
        })
        .finally(() => {
          if (active && !silent) setLoading(false);
        });
    };
    loadBundleRef.current = load;
    load(false);
    // The editor embeds this page as an authorized live preview. Re-fetching
    // on every focus/pageshow/visibility event creates a verification loop when
    // the dashboard and iframe repeatedly exchange focus. The preview already
    // receives precise store/product/settings updates through Supabase Realtime
    // below, so keep it to one initial fetch plus realtime changes.
    const isEditorPreview = new URLSearchParams(window.location.search).get('admin-preview') === '1';
    if (isEditorPreview) {
      return () => {
        active = false;
      };
    }

    const refresh = () => {
      if (document.visibilityState === 'visible') load(true);
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('pageshow', refresh);
    const intervalId = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('pageshow', refresh);
      window.clearInterval(intervalId);
    };
  }, [slug, currentUid]);

  useEffect(() => {
    // Live catalog: subscribe to the storefront identity/settings and to the
    // canonical catalog (which may belong to the parent store for agent shops).
    if (!storeId || !catalogStoreId) return;
    let timer: number | undefined;
    let realtimeConnected = false;
    let lastRefreshAt = Date.now();
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.visibilityState === 'visible') {
          lastRefreshAt = Date.now();
          loadBundleRef.current(true);
        }
      }, 350);
    };
    let channel = supabase.channel('public-store-live-' + storeId + '-' + catalogStoreId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: 'id=eq.' + storeId }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products', filter: 'store_id=eq.' + catalogStoreId }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', filter: 'store_id=eq.' + catalogStoreId }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings', filter: 'store_id=eq.' + storeId }, schedule);

    if (catalogStoreId !== storeId) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: 'id=eq.' + catalogStoreId }, schedule);
    }

    channel.subscribe((status, error) => {
      realtimeConnected = status === 'SUBSCRIBED';
      if (realtimeConnected) {
        // Reconcile once after joining so a change made during a reconnect
        // cannot remain invisible until the next database event.
        schedule();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        console.warn('WhatsShop live catalog channel disconnected:', status, error);
      }
    });

    // Realtime is the primary path. A lightweight reconciliation poll repairs
    // missed events and recovers quickly when a mobile network drops the channel.
    const recoveryInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!realtimeConnected || Date.now() - lastRefreshAt >= 60_000) schedule();
    }, 15_000);

    const handleResume = () => {
      if (document.visibilityState === 'visible') schedule();
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(recoveryInterval);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
      void supabase.removeChannel(channel);
    };
  }, [storeId, catalogStoreId]);

  // Keep watching the store by its stable slug even while it is suspended and
  // therefore absent from the public catalog. This lets an already-open link
  // recover automatically as soon as an administrator republishes it.
  useEffect(() => {
    let timer: number | undefined;
    const channel = supabase.channel('public-store-status-' + slug)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'stores', filter: 'slug=eq.' + slug,
      }, () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => loadBundleRef.current(true), 600);
      })
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          console.warn('WhatsShop storefront status channel disconnected:', status, error);
        }
      });
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [slug]);

  const config = useMemo(() => {
    if (!bundle) return null;
    return storeToCatalogConfig(bundle.store, bundle.settings);
  }, [bundle]);

  useEffect(() => {
    setStoreLogoLoaded(false);
  }, [config?.logoUrl]);

  useEffect(() => {
    // The slug is available before the catalog request finishes, so the generic
    // WhatsShop install prompt never flashes while the store identity loads.
    setBranding({
      storeName: config?.storeName || '',
      slug,
      logoUrl: config?.logoUrl || '',
      tagline: config?.tagline || '',
    });
    return () => setBranding(null);
  }, [config, setBranding, slug]);

  useEffect(() => {
    if (!bundle) {
      setPublicRatings({ store: { average: 0, count: 0 }, products: {} });
      return;
    }
    let active = true;
    getPublicCatalogRatings(bundle.store.id, bundle.products.map((product) => product.id))
      .then((ratings) => {
        if (active) setPublicRatings(ratings);
      })
      .catch((error) => console.warn('Public ratings unavailable:', error));
    return () => {
      active = false;
    };
  }, [bundle]);



  // Keep the visible browser tab and client-side share integrations aligned with
  // the same per-store metadata rendered server-side for WhatsApp/social crawlers.
  useEffect(() => {
    if (!bundle || !config) return;
    const sharedProductId = new URLSearchParams(window.location.search).get('producto')?.trim();
    const sharedProduct = sharedProductId
      ? bundle.products.find((product) => product.id === sharedProductId)
      : undefined;
    const title = sharedProduct
      ? `${sharedProduct.name} | ${config.storeName}`
      : `${config.storeName} | WhatsShop`;
    const description = (sharedProduct?.description || config.tagline || `Descubre el catálogo de ${config.storeName} y realiza tus pedidos directamente por WhatsApp.`).slice(0, 240);
    // A product URL must advertise that product's own photo; a store URL
    // must advertise that store's logo. Do not substitute a platform-wide image.
    const productImage = sharedProduct
      ? (sharedProduct.imageUrl || sharedProduct.galleryUrls?.find((url) => url?.trim()) || '')
      : '';
    const image = toAbsoluteMediaUrl(sharedProduct ? productImage : config.logoUrl, config);
    const canonicalUrl = new URL(searchMetadata(`/tienda/${bundle.store.slug}`).canonical);
    if (sharedProduct) canonicalUrl.searchParams.set('producto', sharedProduct.id);
    const pageUrl = canonicalUrl.toString();
    // Use the same generated store artwork for the browser tab and iOS home-screen
    // icon; do not leave the platform-wide WhatsShop favicon on a merchant catalog.
    const storeIconUrl = new URL('https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/store-pwa-manifest');
    storeIconUrl.searchParams.set('slug', bundle.store.slug);
    storeIconUrl.searchParams.set('type', 'icon');
    storeIconUrl.searchParams.set('size', '192');
    storeIconUrl.searchParams.set('purpose', 'any');
    storeIconUrl.searchParams.set('origin', window.location.origin);
    storeIconUrl.searchParams.set('v', '6');
    const iconLinks = ['icon', 'shortcut icon', 'apple-touch-icon'].map(rel => {
      let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
      if (!link) { link = document.createElement('link'); link.rel = rel; document.head.appendChild(link); }
      const previous = link.href;
      link.href = storeIconUrl.toString();
      return { link, previous };
    });
    const setMeta = (attribute: 'name' | 'property', key: string, content: string) => {
      let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, key);
        document.head.appendChild(element);
      }
      element.content = content;
    };

    document.title = title;
    setMeta('name', 'description', description);
    setMeta('property', 'og:site_name', 'WhatsShop');
    setMeta('property', 'og:title', title);
    setMeta('property', 'og:description', description);
    setMeta('property', 'og:type', sharedProduct ? 'product' : 'website');
    setMeta('property', 'og:url', pageUrl);
    if (image) {
      setMeta('property', 'og:image', image);
      setMeta('property', 'og:image:secure_url', image);
      setMeta('name', 'twitter:image', image);
    } else {
      document.head.querySelector('meta[property="og:image"]')?.remove();
      document.head.querySelector('meta[name="twitter:image"]')?.remove();
    }
    document.head.querySelector('meta[property="og:image:width"]')?.remove();
    document.head.querySelector('meta[property="og:image:height"]')?.remove();
    setMeta('property', 'og:image:alt', sharedProduct ? sharedProduct.name : `Logotipo de ${config.storeName}`);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', title);
    setMeta('name', 'twitter:description', description);
    setMeta('name', 'twitter:image:alt', sharedProduct ? sharedProduct.name : `Logotipo de ${config.storeName}`);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = pageUrl;

    return () => {
      document.title = 'WhatsShop — Tiendas y catálogos digitales por WhatsApp';
      setMeta('name', 'description', 'WhatsShop permite crear tiendas y catálogos digitales, publicar productos y recibir pedidos directamente por WhatsApp.');
      setMeta('property', 'og:title', 'WhatsShop — Tiendas y catálogos digitales por WhatsApp');
      setMeta('property', 'og:description', 'Crea tu tienda digital, comparte tu catálogo y recibe pedidos directamente por WhatsApp.');
      document.head.querySelector('meta[property="og:image"]')?.remove();
      document.head.querySelector('meta[name="twitter:image"]')?.remove();
      document.head.querySelector('meta[property="og:image:alt"]')?.remove();
      document.head.querySelector('meta[name="twitter:image:alt"]')?.remove();
      setMeta('name', 'twitter:title', 'WhatsShop — Tiendas y catálogos digitales por WhatsApp');
      setMeta('name', 'twitter:description', 'Crea tu tienda digital, comparte tu catálogo y recibe pedidos directamente por WhatsApp.');
      canonical?.remove();
      for (const { link, previous } of iconLinks) {
        if (previous) link.href = previous;
        else link.remove();
      }
    };
  }, [bundle, config]);

  useEffect(() => {
    if (!config) return;
    const palette =
      THEME_PALETTES[config.themePreset] || THEME_PALETTES['ivory-botanical'];
    const fonts =
      FONT_PAIRINGS[config.fontPairing] || FONT_PAIRINGS['editorial-serif'];
    const root = document.documentElement;
    // The store palette controls its brand colors, but the global user theme
    // preference (managed by ThemeToggle) must remain authoritative.
    root.style.setProperty('--canvas', palette.canvas);
    root.style.setProperty('--surface', palette.surface);
    root.style.setProperty('--surface-muted', palette.surfaceMuted);
    root.style.setProperty('--ink', palette.ink);
    root.style.setProperty('--ink-muted', palette.inkMuted);
    root.style.setProperty('--hairline', palette.hairline);
    root.style.setProperty('--accent', config.customAccent || palette.accent);
    root.style.setProperty('--accent-ink', getAccessibleAccentText(config.customAccent || palette.accent));
    root.style.setProperty('--font-display', fonts.display);
    root.style.setProperty('--font-body', fonts.body);

    return () => {
      const def = THEME_PALETTES['ivory-botanical'];
      root.style.setProperty('--canvas', def.canvas);
      root.style.setProperty('--surface', def.surface);
      root.style.setProperty('--surface-muted', def.surfaceMuted);
      root.style.setProperty('--ink', def.ink);
      root.style.setProperty('--ink-muted', def.inkMuted);
      root.style.setProperty('--hairline', def.hairline);
      root.style.setProperty('--accent', def.accent);
      root.style.setProperty('--accent-ink', def.accentInk);
    };
  }, [config]);

  const handleAddToCart = useCallback(
    (product: CatalogProduct, variant: string, quantity: number, selectedExtras: string[] = []) => {
      if (product.stockStatus === 'out_of_stock') return;
      setCartItems((prev) => {
        const idx = prev.findIndex(
          (item) => item.productId === product.id && item.variant === variant && JSON.stringify(item.selectedExtras || []) === JSON.stringify(selectedExtras)
        );
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx ? { ...item, quantity: item.quantity + quantity } : item
          );
        }
        return [...prev, { productId: product.id, variant, quantity, selectedExtras }];
      });
    },
    []
  );

  const handleQuickAdd = useCallback(
    (product: CatalogProduct) => {
      handleAddToCart(product, product.variants[0] || '', 1);
      setCartOpen(true);
    },
    [handleAddToCart]
  );

  const handleUpdateCartQuantity = useCallback(
    (productId: string, variant: string, delta: number, selectedExtras: string[] = []) => {
      setCartItems((prev) =>
        prev
          .map((item) =>
            item.productId === productId && item.variant === variant && JSON.stringify(item.selectedExtras || []) === JSON.stringify(selectedExtras)
              ? { ...item, quantity: item.quantity + delta }
              : item
          )
          .filter((item) => item.quantity > 0)
      );
    },
    []
  );

  const handleRemoveCartItem = useCallback((productId: string, variant: string, selectedExtras: string[] = []) => {
    setCartItems((prev) =>
      prev.filter(
        (item) => !(item.productId === productId && item.variant === variant && JSON.stringify(item.selectedExtras || []) === JSON.stringify(selectedExtras))
      )
    );
  }, []);

  const handleOberCheckoutComplete = useCallback((trackingCode: string) => {
    if (!isOberEmbed || window.parent === window || !bundle) return;
    const code = String(trackingCode || "").trim();
    const storeId = String(bundle.store.id || "").trim();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(code) || !uuid.test(storeId)) return;
    // In Ober's embedded catalog, notify the parent app. Its /delivery
    // route owns the tracking screen and validates the sender origin. Direct
    // top-frame navigation from a cross-origin iframe can be blocked by the
    // browser, so use the supported postMessage bridge here.
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({
        type: "WHATSShop_OBER_DELIVERY_TRACKING",
        tracking_code: code,
        store_id: storeId,
      }, "https://oberr.app");
    } else {
      const trackingUrl = new URL("/delivery", window.location.origin);
      trackingUrl.searchParams.set("tracking_code", code);
      trackingUrl.searchParams.set("store_id", storeId);
      window.location.assign(trackingUrl.toString());
    }
  }, [isOberEmbed, bundle]);

  const handleSubmitOrder = useCallback(
    async (
      customer: OrderCustomerDetails,
      draftOrderId: string,
      proofFile?: File
    ): Promise<{ trackingCode: string; paymentProofUrl?: string } | null> => {
      if (!bundle || !config) return null;
      let savedOrderId = pendingOrderTrackingCodes.current[draftOrderId];
      if (!savedOrderId) {
        savedOrderId = await submitPublicOrder(
          bundle.store,
          config.currency,
          cartItems,
          bundle.products,
          customer,
          draftOrderId
        );
        pendingOrderTrackingCodes.current[draftOrderId] = savedOrderId;
      }
      let paymentProofUrl: string | undefined;
      if (proofFile) {
        // Los pedidos de tiendas-agente se guardan bajo la tienda principal.
        // La ruta del comprobante debe usar ese mismo store_id para coincidir
        // con la política RLS de Storage y con attach_public_order_payment_proof.
        const orderStoreId = bundle.store.parentStoreId || bundle.store.id;
        paymentProofUrl = await uploadOrderPaymentProof(proofFile, orderStoreId, draftOrderId, savedOrderId);
      }
      setRecentOrderIds((prev) => {
        const next = [savedOrderId, ...prev.filter((id) => id !== savedOrderId)].slice(
          0,
          10
        );
        try {
          localStorage.setItem(ordersStorageKey, JSON.stringify(next));
        } catch {
          // Ignore quota errors
        }
        return next;
      });
      setTrackerOrderId(savedOrderId);
      return { trackingCode: savedOrderId, paymentProofUrl };
    },
    [bundle, config, cartItems, ordersStorageKey]
  );

  const handleQuoteOberDelivery = useCallback(async (latitude: number, longitude: number) => {
    if (!bundle || !config) throw new Error('La tienda todavía no está lista para cotizar OBER.');
    const { data, error } = await supabase.functions.invoke('quote-ober-delivery', {
      body: {
        store_id: bundle.store.id,
        delivery_latitude: latitude,
        delivery_longitude: longitude,
        currency_code: config.currency,
      },
    });
    if (error) {
      const response = (error as { context?: unknown }).context;
      if (response instanceof Response) {
        const payload = await response.clone().json().catch(() => null) as { error?: unknown; code?: unknown } | null;
        if (isOberMerchantUnavailablePayload(payload)) throw new OberMerchantUnavailableError();
        if (typeof payload?.error === 'string' && payload.error.trim()) throw new Error(payload.error);
      }
      throw new Error(error.message || 'No se pudo conectar con OBER para cotizar.');
    }
    if (isOberMerchantUnavailablePayload(data)) throw new OberMerchantUnavailableError();
    const quote = data?.quote;
    if (!quote || !Number.isFinite(Number(quote.customer_fee_minor)) || !quote.quote_expires_at) {
      throw new Error(data?.error || 'OBER no devolvió una tarifa válida.');
    }
    return {
      feeMinor: Number(quote.customer_fee_minor),
      currency: String(data.currency || config.currency),
      currencyExponent: Number(data.currency_exponent),
      distanceMeters: Number(quote.distance_meters || 0),
      expiresAt: String(quote.quote_expires_at),
    };
  }, [bundle, config]);

  const handleProductConsulted = useCallback(
    (product: CatalogProduct, source: 'view' | 'whatsapp') => {
      if (!bundle) return;
      recordProductConsultation(bundle.store, product, source);
    },
    [bundle]
  );

  const handleOpenTracker = useCallback(
    (orderId?: string) => {
      setTrackerOrderId(orderId || recentOrderIds[0] || '');
      setTrackerOpen(true);
    },
    [recentOrderIds]
  );

  if (loading) {
    return (
      <main
        aria-label={loading ? "Cargando tienda" : `Abriendo ${config?.storeName || "tienda"}`}
        className="min-h-screen flex flex-col items-center justify-center gap-5 bg-[#FAF9F6] px-6"
      >
        {config?.logoUrl && storeLogoLoaded ? (
          <img
            src={config.logoUrl}
            alt={`Logotipo de ${config.storeName}`}
            className="h-28 w-28 rounded-2xl object-contain"
            fetchPriority="high"
          />
        ) : (
          <div
            className="h-28 w-28 rounded-2xl bg-white shadow-sm flex items-center justify-center"
            role="status"
            aria-label="Cargando logotipo de la tienda"
          >
            <span className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#20a86b] animate-bounce [animation-delay:-0.3s]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#20a86b] animate-bounce [animation-delay:-0.15s]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#20a86b] animate-bounce" />
            </span>
          </div>
        )}
        {config?.logoUrl && (
          <img
            src={config.logoUrl}
            alt=""
            aria-hidden="true"
            className="hidden"
            onLoad={() => setStoreLogoLoaded(true)}
            onError={() => setStoreLogoLoaded(false)}
          />
        )}
        <h1 className="text-xl font-semibold tracking-tight text-[#171716] text-center">
          {config?.storeName || "Cargando tienda..."}
        </h1>
        <p className="text-xs font-medium tracking-wide text-[#77756F]">
          from <span className="font-semibold text-[#20a86b]">WhatsShop</span>
        </p>
        <span className="h-1 w-10 rounded-full bg-[#20a86b]/25 overflow-hidden">
          <span className="block h-full w-full origin-left animate-pulse rounded-full bg-[#20a86b]" />
        </span>
      </main>
    );
  }

  if (!bundle || !config) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/10 rounded-xl p-8 text-center space-y-4">
          <Store className="w-9 h-9 mx-auto text-[#5C5B57]" strokeWidth={1.5} />
          <h1 className="font-display text-2xl font-semibold">
            Catálogo no disponible
          </h1>
          <p className="text-xs text-[#5C5B57] leading-relaxed">
            No se pudo cargar el catálogo de <span className="font-mono-num">/tienda/{slug}</span>. {loadError || 'Comprueba tu conexión e inténtalo de nuevo.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button type="button" onClick={() => loadBundleRef.current(false)} className="min-h-[42px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg border border-black/15 bg-white text-[#171716] cursor-pointer">Reintentar carga</button>
            {currentUid && (
              <button
                type="button"
                onClick={() => onNavigate(`/panel/${slug}`)}
                className="min-h-[42px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4" />
                <span>Mi panel admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[42px] px-5 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg bg-[#171716] text-white cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Ir al inicio</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isOwner = Boolean(currentUid && currentUid === bundle.store.ownerUid);
  const totalCartCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <>
      {!isOberEmbed && (
        <div className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/95 px-4 py-2 shadow-sm backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <button type="button" onClick={() => onNavigate('/')} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#DDE5DA] bg-white px-4 text-xs font-bold text-[#267A45] transition hover:border-[#267A45] hover:bg-[#F2F7F0]">
              <ArrowLeft className="h-4 w-4" />
              <span>Volver a WhatsShop</span>
            </button>
            <span className="min-w-0 truncate text-xs font-semibold text-[#69736A]">{config.storeName}</span>
          </div>
        </div>
      )}
      {publicBranches.length > 1 && (
        <nav aria-label="Sucursales de este comercio" className="border-b border-[#DDE5DA] bg-[#F7FAF7] px-4 py-2">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-2">
            <span className="mr-1 text-[11px] font-bold text-[#526456]">Sucursales:</span>
            {publicBranches.map((branch) => (
              <button key={branch.branch_id} type="button" onClick={() => onNavigate('/tienda/' + branch.slug)} aria-current={branch.slug === bundle.store.slug ? 'page' : undefined}
                className={'min-h-8 rounded-full border px-3 py-1 text-[11px] font-semibold ' + (branch.slug === bundle.store.slug ? 'border-[#1B5E3A] bg-[#1B5E3A] text-white' : 'border-[#D6E2D7] bg-white text-[#31543A] hover:border-[#1B5E3A]')}>
                {branch.name}{branch.city ? ' · ' + branch.city : ''}
              </button>
            ))}
          </div>
        </nav>
      )}

      {isOwner && (
        <div className="bg-[#171716] text-white px-4 py-2 text-xs">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="truncate">
              Vista de tu catálogo{' '}
              <span className="font-mono-num opacity-80">/tienda/{bundle.store.slug}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setReviewsManagerOpen(true)}
                className="min-h-[32px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md border border-white/25 text-white hover:bg-white/10 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Reseñas</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/panel/${bundle.store.slug}`)}
                className="min-h-[32px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-[#1B5E3A] text-white hover:opacity-90 cursor-pointer"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>Abrir mi panel admin</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {reviewsManagerOpen && isOwner && (
        <StoreReviewsManager
          storeId={bundle.store.id}
          products={bundle.products}
          onClose={() => setReviewsManagerOpen(false)}
        />
      )}

      <StorefrontView
        config={config}
        products={bundle.products}
        openingTime={bundle.store.openingTime || null}
        closingTime={bundle.store.closingTime || null}
        storeTimezone={bundle.store.storeTimezone || 'America/Managua'}
        weeklyHours={bundle.store.weeklyHours || null}
        isVerified={Boolean(bundle.store.isVerified && bundle.store.verificationExpiresAt && new Date(bundle.store.verificationExpiresAt).getTime() > Date.now())}
        storeRating={publicRatings.store}
        categoryNames={bundle.categories.map((c) => c.name)}
        cartCount={totalCartCount}
        isOwner={isOwner}
        onSelectProduct={(p) => setSelectedProduct(p)}
        onQuickAdd={handleQuickAdd}
        onOpenCart={() => setCartOpen(true)}
        onOpenStudio={() => onNavigate(`/panel/${bundle.store.slug}`)}
        onProductConsulted={handleProductConsulted}
        onOpenOrderTracker={handleOpenTracker}
      />

      <ProductModal
        product={selectedProduct}
        products={bundle.products}
        ratingSummary={selectedProduct ? publicRatings.products[selectedProduct.id] : undefined}
        config={config}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
        onDirectWhatsAppClick={(p) => handleProductConsulted(p, 'whatsapp')}
      />

      <CartDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        config={config}
        products={bundle.products}
        cartItems={cartItems}
        onUpdateQuantity={handleUpdateCartQuantity}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCartItems([])}
        onSubmitOrder={handleSubmitOrder}
        onOberCheckoutComplete={handleOberCheckoutComplete}
        paymentEnabled={Boolean(bundle.settings.checkoutPaymentEnabled)}
        paymentMethods={bundle.settings.checkoutPaymentMethods || []}
        shippingEnabled={Boolean(bundle.settings.checkoutShippingEnabled)}
        shippingMethods={bundle.settings.checkoutShippingMethods || []}
        oberAvailable={true}
        oberPickupConfigured={bundle.store.latitude != null && bundle.store.longitude != null && Boolean(bundle.store.storeAddress && bundle.store.city)}
        onQuoteOberDelivery={handleQuoteOberDelivery}
        onOpenOrderTracker={handleOpenTracker}
        savedProfileContact={customerProfile ? {
          name: customerProfile.ownerName || '',
          phone: customerProfile.whatsappNumber || '',
        } : null}
      />

      <OrderTrackerModal
        open={trackerOpen}
        onClose={() => {
          setTrackerOpen(false);
          // A tracking card opened from a shared URL is a one-time entry point.
          // Remove its deep-link parameters when the user closes it so the PWA
          // or browser does not reopen the same card on the next app launch.
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('pedido');
          cleanUrl.searchParams.delete('agente');
          cleanUrl.searchParams.delete('propietario');
          window.history.replaceState({}, '', cleanUrl.toString());
        }}
        config={config}
        storeSlug={bundle.store.slug}
        initialOrderId={trackerOrderId}
        recentOrderIds={recentOrderIds}
        agentActionToken={urlAgentActionToken}
        ownerActionToken={urlOwnerActionToken}
        isStoreOwner={Boolean(currentUid && bundle.store.ownerUid === currentUid)}
      />
    </>
  );
}
