import {
  ArrowRight, ChevronLeft, ChevronRight, ClipboardList, Compass, Heart, Home, LayoutDashboard,
  LogIn, MapPin, MessageCircle, Plus, Search, ShoppingBag, Smartphone, Sparkles, Store, UserRound, X,
} from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type MouseEvent, type WheelEvent } from 'react';
import {
  getPublicStoresDirectory, getPublicMarketplaceProducts,
  type PublicMarketplaceProduct,
} from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import type { StoreRecord, UserProfile } from '../types/catalog';
import { ResilientImage } from './ResilientImage';
import { AdvertisingBannerCarousel } from './AdvertisingComponents';
import { ActivePromotionBanner } from './ActivePromotionBanner';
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

const normalizeSearchText = (value: unknown) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('es')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const CATEGORY_SEARCH_ALIASES: Record<string, string[]> = {
  restaurante: ['restaurante', 'restaurantes', 'restaurant', 'restaurants', 'comida', 'comidas', 'alimentos', 'food'],
  supermercado: ['supermercado', 'supermercados', 'minisuper', 'mini super', 'abarrotes', 'pulperia', 'pulperias'],
  tienda: ['tienda', 'tiendas', 'variedades', 'comercio', 'comercios', 'negocio', 'negocios'],
  farmacia: ['farmacia', 'farmacias', 'medicina', 'medicinas', 'medicamentos', 'botica', 'boticas'],
  libreria: ['libreria', 'librerias', 'papeleria', 'papelerias', 'libros', 'utiles escolares'],
  panaderia: ['panaderia', 'panaderias', 'pasteleria', 'pastelerias', 'pan', 'reposteria'],
  ferreteria: ['ferreteria', 'ferreterias', 'construccion', 'herramientas'],
  ropa: ['ropa', 'vestuario', 'calzado', 'zapatos', 'accesorios'],
  tecnologia: ['tecnologia', 'electronica', 'celulares', 'computadoras'],
  belleza: ['belleza', 'cosmetica', 'cosmeticos', 'peluqueria', 'salon'],
  mascotas: ['mascotas', 'veterinaria', 'veterinarias', 'veterinario'],
  clinicas: ['clinica', 'clinicas', 'consultorio', 'consultorios', 'salud'],
  opticas: ['optica', 'opticas', 'lentes', 'anteojos'],
};

const searchTokensMatch = (query: string, fields: unknown[]) => {
  const tokens = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const searchable = normalizeSearchText(fields.filter(Boolean).join(' '));
  return tokens.every((token) => searchable.includes(token));
};

const SHOWCASE_PRODUCTS: PublicMarketplaceProduct[] = [
  { id: 'showcase-restaurante-1', storeId: '', storeName: 'Ejemplo de restaurante', storeSlug: '', storeCategory: 'restaurante', storeLogoUrl: '', name: 'Hamburguesa clásica', category: 'Hamburguesas', description: 'Carne a la parrilla, queso, vegetales frescos y papas.', imageUrl: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?w=640&auto=format&fit=crop&q=85', price: 185, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-restaurante-2', storeId: '', storeName: 'Ejemplo de restaurante', storeSlug: '', storeCategory: 'restaurante', storeLogoUrl: '', name: 'Pizza familiar', category: 'Pizzas', description: 'Pizza horneada con queso mozzarella y salsa de la casa.', imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=640&auto=format&fit=crop&q=85', price: 360, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-restaurante-3', storeId: '', storeName: 'Ejemplo de restaurante', storeSlug: '', storeCategory: 'restaurante', storeLogoUrl: '', name: 'Bowl fresco', category: 'Ensaladas', description: 'Vegetales frescos, aguacate y aderezo ligero.', imageUrl: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=640&auto=format&fit=crop&q=85', price: 145, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-restaurante-4', storeId: '', storeName: 'Ejemplo de restaurante', storeSlug: '', storeCategory: 'restaurante', storeLogoUrl: '', name: 'Tacos de la casa', category: 'Comida típica', description: 'Tres tacos preparados al momento con acompañamiento.', imageUrl: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?w=640&auto=format&fit=crop&q=85', price: 160, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-restaurante-5', storeId: '', storeName: 'Ejemplo de restaurante', storeSlug: '', storeCategory: 'restaurante', storeLogoUrl: '', name: 'Pollo a la parrilla', category: 'Platos fuertes', description: 'Pollo asado con guarnición y ensalada fresca.', imageUrl: 'https://images.unsplash.com/photo-1532550907401-a500c9a57435?w=640&auto=format&fit=crop&q=85', price: 220, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-supermercado-1', storeId: '', storeName: 'Ejemplo de minisúper', storeSlug: '', storeCategory: 'supermercado', storeLogoUrl: '', name: 'Canasta de frutas frescas', category: 'Frutas y verduras', description: 'Selección de frutas de temporada para toda la familia.', imageUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=640&auto=format&fit=crop&q=85', price: 220, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-supermercado-2', storeId: '', storeName: 'Ejemplo de minisúper', storeSlug: '', storeCategory: 'supermercado', storeLogoUrl: '', name: 'Leche entera', category: 'Lácteos', description: 'Leche entera para el desayuno y uso diario.', imageUrl: 'https://images.unsplash.com/photo-1563636619-e9143da7973b?w=640&auto=format&fit=crop&q=85', price: 48, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-supermercado-3', storeId: '', storeName: 'Ejemplo de minisúper', storeSlug: '', storeCategory: 'supermercado', storeLogoUrl: '', name: 'Pan recién horneado', category: 'Panadería', description: 'Pan suave, ideal para acompañar tus comidas.', imageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=640&auto=format&fit=crop&q=85', price: 55, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-supermercado-4', storeId: '', storeName: 'Ejemplo de minisúper', storeSlug: '', storeCategory: 'supermercado', storeLogoUrl: '', name: 'Café molido', category: 'Abarrotes', description: 'Café tostado y molido para preparar en casa.', imageUrl: 'https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=640&auto=format&fit=crop&q=85', price: 125, currency: 'NIO', consultationsCount: 0 },
  { id: 'showcase-supermercado-5', storeId: '', storeName: 'Ejemplo de minisúper', storeSlug: '', storeCategory: 'supermercado', storeLogoUrl: '', name: 'Arroz familiar', category: 'Abarrotes', description: 'Arroz de consumo diario en presentación familiar.', imageUrl: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=640&auto=format&fit=crop&q=85', price: 42, currency: 'NIO', consultationsCount: 0 },
];

const distanceBetween = (store: StoreRecord, buyer: { latitude: number; longitude: number } | null) => {
  if (!buyer || store.latitude == null || store.longitude == null) return Number.POSITIVE_INFINITY;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(store.latitude - buyer.latitude);
  const dLon = radians(store.longitude - buyer.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(buyer.latitude)) * Math.cos(radians(store.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export function LandingPage({
  user, profile: _profile, stores, authLoading, onNavigate,
}: LandingPageProps) {
  const [directory, setDirectory] = useState<StoreRecord[]>([]);
  const [nationalDirectoryBusinesses, setNationalDirectoryBusinesses] = useState<Array<{ id: string; business_name: string; logo_url: string; country_code: string }>>([]);
  const [marketplaceProducts, setMarketplaceProducts] = useState<PublicMarketplaceProduct[]>([]);
  const [marketplaceQuery, setMarketplaceQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('all');
  const [ipDetectedCountryCode, setIpDetectedCountryCode] = useState('');
  const [buyerCoordinates, setBuyerCoordinates] = useState<{ latitude: number; longitude: number } | null>(null);
  const [nearbyStatus, setNearbyStatus] = useState('');
  const [marketplaceCategory, setMarketplaceCategory] = useState('Todo');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [showFavorites, setShowFavorites] = useState(false);
  const [loadingDir, setLoadingDir] = useState(true);
  const [showAllStores, setShowAllStores] = useState(false);
  const carouselRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const categoryStripRef = useRef<HTMLDivElement | null>(null);
  const categoryDragRef = useRef({ active: false, startX: 0, startScrollLeft: 0, moved: false });

  // Receive the app-wide GPS watch so location is requested on entry, not only
  // after the customer presses the nearby-stores button.
  useEffect(() => {
    const handleLocation = (event: Event) => {
      const detail = (event as CustomEvent<{ latitude: number; longitude: number }>).detail;
      if (!detail || !Number.isFinite(detail.latitude) || !Number.isFinite(detail.longitude)) return;
      setBuyerCoordinates({ latitude: detail.latitude, longitude: detail.longitude });
      setNearbyStatus('Tu ubicación GPS está activa; los comercios se ordenan por cercanía.');
    };
    const handleLocationError = (event: Event) => {
      const detail = (event as CustomEvent<{ code?: number | string }>).detail;
      if (detail?.code === 'unsupported') setNearbyStatus('Este dispositivo no permite compartir ubicación.');
      else if (detail?.code === 1) setNearbyStatus('Permiso de ubicación no concedido. Puedes activarlo en los ajustes del navegador.');
    };
    window.addEventListener('whatsshop:location-updated', handleLocation);
    window.addEventListener('whatsshop:location-error', handleLocationError);
    return () => {
      window.removeEventListener('whatsshop:location-updated', handleLocation);
      window.removeEventListener('whatsshop:location-error', handleLocationError);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('source') === 'ober' || params.get('delivery') === '1') {
      try { window.sessionStorage.setItem('whatsshop:preferred-delivery', 'ober'); } catch { /* storage may be disabled */ }
    }
  }, []);

  useEffect(() => {
    let active = true;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const loadMarketplace = async () => {
      try {
        // The store directory is the primary content of the landing page.
        // Render it as soon as its query completes; product discovery is
        // secondary and must never keep the entire store list behind skeletons.
        const list = await getPublicStoresDirectory();
        if (!active) return;
        setDirectory(list);
        setLoadingDir(false);

        // Load marketplace products independently after stores are visible.
        // A slow products/settings query must not delay the first useful screen.
        void getPublicMarketplaceProducts(list.map((store) => store.id))
          .then((products) => {
            if (active) setMarketplaceProducts(products);
          })
          .catch(() => {
            if (active) setMarketplaceProducts([]);
          });
      } catch {
        if (active) {
          setDirectory([]);
          setMarketplaceProducts([]);
          setLoadingDir(false);
        }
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

  // Detect the visitor's country from the public IP. This takes priority over
  // browser language and saved profile country so visitors see their actual region.
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    const detectCountryFromIp = async () => {
      try {
        const response = await fetch('https://ipwho.is/', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`IP geolocation failed: ${response.status}`);
        const result = await response.json() as { success?: boolean; country_code?: string; calling_code?: string };
        if (!active || result.success === false) return;
        const callingCode = String(result.calling_code || '').replace(/[^0-9]/g, '');
        const countryIso = String(result.country_code || '').trim().toUpperCase();
        const isoToDialCode: Record<string, string> = {
          NI: '+505', CR: '+506', SV: '+503', HN: '+504', GT: '+502', PA: '+507',
          MX: '+52', US: '+1', CA: '+1', CO: '+57', PE: '+51', CL: '+56', AR: '+54',
          VE: '+58', EC: '+593', BO: '+591', PY: '+595', UY: '+598', BR: '+55',
          ES: '+34', CU: '+53', DO: '+1809', BZ: '+501', PR: '+1787', JM: '+1876',
          GB: '+44', IE: '+353', FR: '+33', DE: '+49', IT: '+39', PT: '+351',
          NL: '+31', BE: '+32', CH: '+41', AT: '+43', SE: '+46', NO: '+47',
          DK: '+45', FI: '+358', PL: '+48', UA: '+380', RU: '+7', TR: '+90',
          IN: '+91', CN: '+86', JP: '+81', KR: '+82', SG: '+65', MY: '+60',
          TH: '+66', PH: '+63', ID: '+62', AU: '+61', NZ: '+64', ZA: '+27',
          NG: '+234', KE: '+254', EG: '+20', MA: '+212', SA: '+966', AE: '+971',
        };
        const detected = callingCode ? `+${callingCode}` : isoToDialCode[countryIso] || '';
        if (detected) setIpDetectedCountryCode(detected);
      } catch (error) {
        if (active && !(error instanceof DOMException && error.name === 'AbortError')) {
          console.warn('No se pudo detectar el país por IP; se usará la configuración regional disponible.', error);
        }
      } finally {
        window.clearTimeout(timeout);
      }
    };
    void detectCountryFromIp();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadNationalDirectory = async () => {
      const { data, error } = await supabase.functions.invoke('whatsshop-business-directory', { body: {} });
      if (!active) return;
      if (error) {
        console.error('No se pudo cargar el Directorio Nacional para el mapa:', error);
        return;
      }
      const businesses = Array.isArray(data?.businesses) ? data.businesses : [];
      setNationalDirectoryBusinesses(businesses.map((business: Record<string, unknown>) => ({
        id: String(business.id || ''),
        business_name: String(business.business_name || ''),
        logo_url: String(business.logo_url || ''),
        country_code: String(business.country_code || '+505').trim().toUpperCase(),
      })).filter((business: { id: string; business_name: string; logo_url: string; country_code: string }) => business.id && business.business_name));
    };
    void loadNationalDirectory();
    const refresh = window.setInterval(() => { void loadNationalDirectory(); }, 30000);
    const channel = supabase.channel('national-directory-map-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_directory_entries' }, () => { void loadNationalDirectory(); })
      .subscribe();
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void loadNationalDirectory();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      window.clearInterval(refresh);
      document.removeEventListener('visibilitychange', handleVisibility);
      void supabase.removeChannel(channel);
    };
  }, []);

  const categoryLabel = (value: string) => getStoreCategoryLabel(value);
  const categories = useMemo(() => ['Todo', ...STORE_CATEGORIES.map((category) => category.id)], []);
  const availableCountries = useMemo(() => Array.from(new Set(nationalDirectoryBusinesses.map((business) => business.country_code).filter(Boolean))).sort(), [nationalDirectoryBusinesses]);
  const countryNames: Record<string, string> = {
    '+505': 'Nicaragua (+505)', '+506': 'Costa Rica (+506)', '+503': 'El Salvador (+503)',
    '+504': 'Honduras (+504)', '+502': 'Guatemala (+502)', '+507': 'Panamá (+507)',
    '+52': 'México (+52)', '+1': 'EE. UU. / Canadá (+1)', '+57': 'Colombia (+57)',
    '+51': 'Perú (+51)', '+56': 'Chile (+56)', '+54': 'Argentina (+54)', '+34': 'España (+34)',
  };
  const countryLabel = (code: string) => countryNames[code] || code;
  const countryStoreIds = useMemo(() => new Set(directory.filter((store) => countryFilter === 'all' || String(store.storeCountryCode || store.countryCode || '').toUpperCase() === countryFilter).map((store) => store.id)), [directory, countryFilter]);

  const term = marketplaceQuery.trim();
  const normalizedTerm = normalizeSearchText(term);
  const matchingCategoryIds = useMemo(() => {
    if (!normalizedTerm) return [];
    return STORE_CATEGORIES.filter((category) => {
      const categoryTerms = [
        category.id,
        category.label,
        ...(CATEGORY_SEARCH_ALIASES[category.id] || []),
      ].map(normalizeSearchText);
      return categoryTerms.some((candidate) => candidate && (
        candidate.includes(normalizedTerm) || normalizedTerm.split(' ').some((token) => token.length > 2 && candidate.includes(token))
      ));
    }).map((category) => category.id);
  }, [normalizedTerm]);

  const matchingStores = useMemo(() => {
    const filtered = directory.filter((store) => {
      if (countryFilter !== 'all' && String(store.storeCountryCode || store.countryCode || '').toUpperCase() !== countryFilter) return false;
      if (!term) return true;
      const categoryId = normalizeSearchText(store.storeCategory || 'tienda').replace(/ /g, '-');
      const categoryLabel = getStoreCategoryLabel(store.storeCategory || 'tienda');
      const matchesCategory = matchingCategoryIds.includes(store.storeCategory || 'tienda');
      const matchesText = searchTokensMatch(term, [
        store.storeName, store.tagline, store.slug, store.storeAddress, store.city, store.region,
        store.storeCategory, categoryLabel,
      ]);
      return matchesCategory || matchesText || matchingCategoryIds.includes(categoryId);
    });
    return buyerCoordinates ? [...filtered].sort((a, b) => distanceBetween(a, buyerCoordinates) - distanceBetween(b, buyerCoordinates)) : filtered;
  }, [directory, term, normalizedTerm, matchingCategoryIds, countryFilter, buyerCoordinates]);

  const matchingProducts = useMemo(() => marketplaceProducts.filter((product) =>
    (countryFilter === 'all' || countryStoreIds.has(product.storeId)) &&
    (!term || searchTokensMatch(term, [product.name, product.category, product.description, product.storeName, product.storeCategory, getStoreCategoryLabel(product.storeCategory)])) &&
    (marketplaceCategory === 'Todo' || (product.storeCategory || 'tienda') === marketplaceCategory) &&
    (!showFavorites || favorites.includes(product.id))
  ), [marketplaceProducts, term, marketplaceCategory, showFavorites, favorites, countryFilter, countryStoreIds]);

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

  // When the marketplace is still growing, show clearly labelled sample items
  // for restaurants and mini-supermarkets so the desktop product carousels look complete.
  // Samples are presentation-only: they are never written to Supabase or linked to a fake store.
  const displayCategoryGroups = useMemo(() => {
    const grouped = new Map(storeCategoryGroups);
    if (showFavorites || term || countryFilter !== 'all') return storeCategoryGroups;
    for (const category of ['restaurante', 'supermercado']) {
      if (marketplaceCategory !== 'Todo' && marketplaceCategory !== category) continue;
      const current = grouped.get(category) || [];
      if (current.length < 5) {
        const samples = SHOWCASE_PRODUCTS.filter((product) => product.storeCategory === category)
          .slice(0, 5 - current.length);
        grouped.set(category, [...current, ...samples]);
      }
    }
    return Array.from(grouped.entries()).sort(([a], [b]) =>
      categoryLabel(a).localeCompare(categoryLabel(b), 'es')
    );
  }, [storeCategoryGroups, showFavorites, term, countryFilter, marketplaceCategory]);

  const directoryCategoryGroups = useMemo(() => {
    const grouped = new Map<string, StoreRecord[]>();
    matchingStores.forEach((store) => {
      const category = store.storeCategory || 'tienda';
      const current = grouped.get(category) || [];
      current.push(store);
      grouped.set(category, current);
    });
    return Array.from(grouped.entries()).sort(([a, storesA], [b, storesB]) =>
      buyerCoordinates
        ? distanceBetween(storesA[0], buyerCoordinates) - distanceBetween(storesB[0], buyerCoordinates)
        : categoryLabel(a).localeCompare(categoryLabel(b), 'es')
    );
  }, [matchingStores, buyerCoordinates]);

  const storeById = useMemo(() => new Map(directory.map((store) => [store.id, store])), [directory]);

  const directoryCountryNames: Record<string, string> = {
    '+505': 'Nicaragua', '+506': 'Costa Rica', '+503': 'El Salvador', '+504': 'Honduras',
    '+502': 'Guatemala', '+507': 'Panamá', '+52': 'México', '+1': 'Estados Unidos',
    '+57': 'Colombia', '+51': 'Perú', '+56': 'Chile', '+54': 'Argentina',
    '+58': 'Venezuela', '+593': 'Ecuador', '+591': 'Bolivia', '+595': 'Paraguay',
    '+598': 'Uruguay', '+55': 'Brasil', '+34': 'España', '+53': 'Cuba',
    '+809': 'República Dominicana', '+501': 'Belice',
  };
  const localeDialCodes: Record<string, string> = {
    NI: '+505', CR: '+506', SV: '+503', HN: '+504', GT: '+502', PA: '+507',
    MX: '+52', US: '+1', CA: '+1', CO: '+57', PE: '+51', CL: '+56', AR: '+54',
    VE: '+58', EC: '+593', BO: '+591', PY: '+595', UY: '+598', BR: '+55',
    ES: '+34', CU: '+53', DO: '+809', BZ: '+501',
  };
  const browserRegion = (typeof navigator !== 'undefined' ? navigator.language : '').split('-').pop()?.toUpperCase() || '';
  const preferredCountryCode = String(_profile?.storeCountryCode || _profile?.countryCode || '').trim();
  const activeDirectoryCountryCode = countryFilter !== 'all'
    ? countryFilter
    : (ipDetectedCountryCode || preferredCountryCode || localeDialCodes[browserRegion] || (availableCountries.length === 1 ? availableCountries[0] : '+505'));
  const activeDirectoryCountryName = directoryCountryNames[activeDirectoryCountryCode]
    || countryNames[activeDirectoryCountryCode]?.replace(/\s*\([^)]*\)$/, '')
    || activeDirectoryCountryCode;
  const countryDirectoryBusinesses = nationalDirectoryBusinesses.filter((business) =>
    business.country_code === activeDirectoryCountryCode.toUpperCase()
  );
  const countryMapBusinesses = countryDirectoryBusinesses;
  const mapMarkerPosition = (index: number) => {
    const columns = 5;
    const column = index % columns;
    const row = Math.floor(index / columns);
    const rowCount = Math.max(1, Math.ceil(countryMapBusinesses.length / columns));
    return {
      x: 34 + column * 48,
      y: rowCount === 1 ? 70 : 24 + row * (92 / Math.max(1, rowCount - 1)),
    };
  };

  const findNearbyStores = () => {
    if (!navigator.geolocation) { setNearbyStatus('Este dispositivo no permite compartir ubicación.'); return; }
    setNearbyStatus('Buscando comercios cercanos…');
    navigator.geolocation.getCurrentPosition((position) => {
      setBuyerCoordinates({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setNearbyStatus('Mostrando primero los comercios más cercanos a tu ubicación.');
    }, () => setNearbyStatus('No se concedió permiso de ubicación. Puedes seguir buscando por país y dirección.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  };

  const toggleFavorite = (id: string) => {
    setFavorites((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const openAccount = () => onNavigate(user ? '/perfil' : '/login');
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const startCategoryDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    const element = categoryStripRef.current;
    if (!element) return;
    categoryDragRef.current = { active: true, startX: event.clientX, startScrollLeft: element.scrollLeft, moved: false };
  };
  const moveCategoryDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = categoryDragRef.current;
    const element = categoryStripRef.current;
    if (!drag.active || !element) return;
    const delta = event.clientX - drag.startX;
    if (Math.abs(delta) > 8) drag.moved = true;
    if (drag.moved) element.scrollLeft = drag.startScrollLeft - delta;
  };
  const stopCategoryDrag = () => { categoryDragRef.current.active = false; };
  const handleCategoryWheel = (event: WheelEvent<HTMLDivElement>) => {
    const element = categoryStripRef.current;
    if (!element) return;
    const horizontalIntent = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    if (event.shiftKey || !horizontalIntent) {
      if (element.scrollWidth <= element.clientWidth) return;
      event.preventDefault();
      element.scrollLeft += event.shiftKey && horizontalIntent ? event.deltaX : event.deltaY;
    }
  };
  const preventCategoryClickAfterDrag = (event: MouseEvent<HTMLDivElement>) => {
    if (!categoryDragRef.current.moved) return;
    event.preventDefault();
    event.stopPropagation();
    categoryDragRef.current.moved = false;
  };
  const shareWhatsShop = async () => {
    const shareData = {
      title: 'WhatsShop',
      text: 'Descubre tiendas y productos en WhatsShop.',
      url: window.location.origin,
    };
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
        await navigator.share(shareData);
        return;
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(shareData.url);
      window.alert('Enlace de WhatsShop copiado. Ya puedes compartirlo.');
    } catch {
      window.prompt('Copia el enlace de WhatsShop:', shareData.url);
    }
  };

  return (
    <div className="landing-page min-h-screen w-full max-w-full overflow-x-clip bg-[#F7F7F5] pb-20 text-[#20251F] md:pb-0">
      <header className="landing-header md:sticky md:top-0 z-40 touch-pan-y border-b border-emerald-950/20 bg-[#004B3C] text-white shadow-[0_3px_20px_rgba(0,0,0,0.14)]">
        <div className="landing-header-inner landing-header-grid mx-auto grid w-full max-w-[1600px] items-center px-4 sm:px-6 lg:px-9">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="WhatsShop, inicio" className="landing-brand shrink-0">
            <span className="whatsshop-logo-pair block shrink-0">
              <img src="/whatsshop-logo-light.svg?v=20261203-official-v3" alt="WhatsShop" className="whatsshop-brand-logo whatsshop-brand-logo--light block w-auto object-contain" />
              <img src="/whatsshop-logo.svg?v=20261203-official-v3" alt="WhatsShop" className="whatsshop-brand-logo whatsshop-brand-logo--dark block w-auto object-contain" />
            </span>
          </button>
          <label className="landing-main-search flex min-w-0 w-full items-center gap-2 rounded-full border border-white/50 bg-white px-4 shadow-[0_5px_18px_rgba(0,0,0,.13)] transition focus-within:ring-4 focus-within:ring-white/20">
            <Search className="h-4 w-4 shrink-0 text-[#267A45]" />
            <input value={marketplaceQuery} onChange={(event) => setMarketplaceQuery(event.target.value)} onFocus={() => setShowFavorites(false)} placeholder="Buscar tiendas o productos..." aria-label="Buscar tiendas, productos o comercios" className="min-w-0 flex-1 border-0 bg-transparent text-sm font-medium text-[#202820] outline-none placeholder:text-[#8A928B]" />
            {marketplaceQuery && <button type="button" onClick={() => setMarketplaceQuery('')} aria-label="Limpiar búsqueda" className="rounded-full p-1 text-[#7B847C] hover:bg-[#F1F4EF]"><X className="h-4 w-4" /></button>}
            <span className="landing-search-divider" aria-hidden="true" />
            <MapPin className="landing-search-country-icon h-4 w-4 shrink-0 text-[#267A45]" />
            <select value={countryFilter} onChange={(event) => setCountryFilter(event.target.value)} aria-label="Filtrar tiendas por país" className="landing-search-country-select min-w-0 border-0 bg-transparent text-xs font-bold text-[#31543B] outline-none">
              <option value="all">Todos los países</option>
              {availableCountries.map((code) => <option key={code} value={code}>{countryLabel(code)}</option>)}
            </select>
            <button type="button" onClick={() => scrollTo('comercios')} aria-label="Ver resultados" className="landing-search-submit grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#267A45] text-white shadow-sm transition hover:bg-[#1E6639]"><Search className="h-4 w-4" /></button>
          </label>
          <div className="landing-header-actions flex min-w-0 items-center justify-end gap-2">
            <a
              href="https://wa.me/50577042368?text=Hola%2C%20necesito%20informaci%C3%B3n%20sobre%20c%C3%B3mo%20registrarme%20en%20una%20tienda%20de%20WhatsShop%20o%20adquirir%20mi%20propia%20tienda.%20%C2%BFPodr%C3%ADan%20orientarme%20sobre%20los%20requisitos%20y%20el%20proceso%20de%20registro%3F"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Atención al cliente por WhatsApp"
              className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-white/35 bg-white/10 px-2.5 text-[10px] font-bold text-white shadow-sm transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 sm:px-3 sm:text-[11px]"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">Atención al cliente</span>
            </a>
            {!user
              ? <button type="button" disabled={authLoading} onClick={() => onNavigate('/login')} aria-label="Entrar" className="landing-enter-button inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-4 text-xs font-extrabold text-[#004B3C] shadow-sm transition hover:bg-emerald-50 disabled:opacity-50"><LogIn className="h-4 w-4" /><span>Entrar</span></button>
              : <button type="button" onClick={openAccount} aria-label="Abrir mi cuenta" className="landing-enter-button inline-flex items-center justify-center gap-1.5 rounded-full bg-white px-3 text-xs font-extrabold text-[#004B3C] shadow-sm transition hover:bg-emerald-50"><UserRound className="h-4 w-4" /><span>{user.accountType === 'customer' ? 'Explorar' : 'Mi cuenta'}</span></button>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-10">
        <AdvertisingBannerCarousel placement="homepage" onExplore={() => scrollTo('comercios')} />
        <ActivePromotionBanner onAcquire={() => onNavigate('/adquirir-plan')} />

        <section className="pb-5 pt-2 sm:pb-7">
          <div className="relative min-w-0 px-0 sm:px-10">
            <button type="button" aria-label="Categorías anteriores" onClick={() => { const el = categoryStripRef.current; if (el) el.scrollBy({ left: -Math.max(320, el.clientWidth * 0.8), behavior: 'smooth' }); }} className="absolute left-0 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[#DDE5DA] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronLeft className="h-5 w-5" /></button>
            <div ref={categoryStripRef} onPointerDown={startCategoryDrag} onPointerMove={moveCategoryDrag} onPointerUp={stopCategoryDrag} onPointerCancel={stopCategoryDrag} onLostPointerCapture={stopCategoryDrag} onWheel={handleCategoryWheel} onClickCapture={preventCategoryClickAfterDrag} className="flex gap-2.5 overflow-x-auto overscroll-x-contain scroll-smooth pb-2 cursor-grab select-none touch-pan-x active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {STORE_CATEGORIES.map((category) => <button key={category.id} type="button" onClick={() => onNavigate(`/categoria/${category.id}`)} aria-label={`Explorar categoría ${category.label}`} className="flex w-[112px] shrink-0 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-[#E0E4F0] bg-white px-3 py-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-[#267A45] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#267A45] sm:w-[124px]">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#F0F2FA] text-2xl">{category.emoji}</span>
              <span className="line-clamp-2 text-[11px] font-extrabold leading-tight text-[#202820]">{category.label}</span>
            </button>)}
            </div>
            <button type="button" aria-label="Siguientes categorías" onClick={() => { const el = categoryStripRef.current; if (el) el.scrollBy({ left: Math.max(320, el.clientWidth * 0.8), behavior: 'smooth' }); }} className="absolute right-0 top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-[#DDE5DA] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronRight className="h-5 w-5" /></button>
          </div>
        </section>

        <section id="comercios" className="scroll-mt-24 pb-9 sm:pb-12">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div><h2 className="text-xl font-extrabold tracking-tight text-[#252D26] sm:text-2xl">{buyerCoordinates ? 'Comercios más cercanos' : 'Comercios para descubrir'}</h2><p className="mt-1 text-xs text-[#818981]">Explora tiendas por tipo de comercio</p></div>
            <div className="flex flex-wrap items-center justify-end gap-2"><span className="text-xs font-semibold text-[#818981]">{matchingStores.length} disponibles</span><button type="button" onClick={findNearbyStores} className="min-h-9 rounded-full border border-[#DDE5DA] px-3 text-xs font-bold text-[#267A45] hover:bg-[#F5F8F3]">{buyerCoordinates ? 'Actualizar ubicación' : 'Cerca de mí'}</button><button type="button" onClick={() => setShowAllStores((value) => !value)} className="min-h-9 rounded-full border border-[#DDE5DA] px-3 text-xs font-bold text-[#267A45] hover:bg-[#F5F8F3]">{showAllStores ? 'Ver menos' : 'Ver todas'}</button></div>
          </div>
          {nearbyStatus && <p role="status" className="mb-3 text-[11px] text-[#687168]">{nearbyStatus}</p>}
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
                  {visibleStores.map((store) => <a key={store.id} href={`/tienda/${store.slug}/`} aria-label={`Visitar tienda ${store.storeName}`} className="group flex min-h-[250px] w-[224px] shrink-0 snap-start flex-col overflow-hidden rounded-[1.35rem] border border-[#E5EAE2] bg-white text-left shadow-[0_3px_14px_rgba(25,48,28,0.045)] transition duration-200 hover:-translate-y-1 hover:border-[#BFD5BC] hover:shadow-[0_14px_32px_rgba(25,48,28,0.12)] dark:border-[#35483A] dark:bg-[#17231B] dark:shadow-[0_5px_20px_rgba(0,0,0,0.24)] dark:hover:border-[#54775B] dark:hover:shadow-[0_16px_34px_rgba(0,0,0,0.38)] sm:w-[244px]">
                    <span aria-hidden="true" className="relative flex h-[112px] w-full items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_20%_15%,#F1F8E9_0%,#E8F1E5_48%,#DCEBDD_100%)] dark:bg-[radial-gradient(circle_at_20%_15%,#244C36_0%,#193B2B_52%,#122B20_100%)]">
                      <span className="absolute -right-5 -top-8 h-28 w-28 rounded-full border border-white/70" />
                      <span className="absolute -bottom-12 -left-5 h-28 w-28 rounded-full border border-white/70" />
                      {store.logoUrl ? <ResilientImage src={store.logoUrl} alt={`Logo de ${store.storeName}`} fallbackTitle={store.storeName} className="relative h-[92px] w-[92px] rounded-2xl border border-white/90 bg-white object-contain p-2 shadow-[0_5px_16px_rgba(35,75,42,0.12)] transition duration-200 group-hover:scale-105 dark:border-[#52745A] dark:bg-[#203B2B] dark:shadow-[0_7px_20px_rgba(0,0,0,0.3)]" /> : <span className="relative grid h-[92px] w-[92px] place-items-center rounded-2xl border border-white/90 bg-white text-[#267A45] shadow-[0_5px_16px_rgba(35,75,42,0.12)] transition duration-200 group-hover:scale-105 dark:border-[#52745A] dark:bg-[#203B2B] dark:text-[#9CD5A7] dark:shadow-[0_7px_20px_rgba(0,0,0,0.3)]"><Store className="h-9 w-9" /></span>}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col p-3.5">
                      <span className="mb-2 inline-flex w-fit max-w-full rounded-full bg-[#EEF6EA] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[.1em] text-[#267A45] dark:bg-[#294A34] dark:text-[#B5E5B9]">{categoryLabel(store.storeCategory || 'tienda')}</span>
                      <span className="block line-clamp-1 text-[14px] font-extrabold leading-5 text-[#273128] dark:text-[#F1F6F0]">{store.storeName}</span>
                      {store.tagline?.trim() && <span className="mt-1.5 line-clamp-2 min-h-8 text-[11px] leading-[1.45] text-[#748075] dark:text-[#B4C2B5]">{store.tagline}</span>}
                      <span className="mt-auto inline-flex min-h-9 items-center justify-between gap-2 border-t border-[#EEF1EC] pt-2.5 text-[11px] font-extrabold text-[#267A45] dark:border-[#35483A] dark:text-[#9DD6A7]">Visitar tienda <span className="grid h-6 w-6 place-items-center rounded-full bg-[#EDF5E9] transition group-hover:translate-x-0.5 group-hover:bg-[#DCECD7] dark:bg-[#294A34] dark:group-hover:bg-[#365C40]"><ArrowRight className="h-3.5 w-3.5" /></span></span>
                    </span>
                  </a>)}
                </div>
              </section>;
            })}
          </div> : <p className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-8 text-center text-sm text-[#778078]">{term ? 'No encontramos comercios con esa búsqueda.' : 'Todavía no hay comercios públicos disponibles.'}</p>}
          <section aria-label={`Directorio Nacional de WhatsShop · ${activeDirectoryCountryName}`} className="national-directory-feature relative isolate mt-7 mb-2 overflow-hidden rounded-[1.6rem] border border-emerald-300/30 bg-[linear-gradient(118deg,#073f32_0%,#075b43_52%,#0b7650_100%)] p-5 text-white shadow-[0_18px_45px_rgba(4,69,47,0.22)] sm:mt-8 sm:rounded-[2rem] sm:p-7 lg:p-8">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -right-16 -top-24 h-72 w-72 rounded-full border border-white/10 sm:h-96 sm:w-96"/><div className="absolute -right-7 -top-14 h-56 w-56 rounded-full border border-white/10 sm:h-80 sm:w-80"/>
              <div className="absolute inset-0 opacity-[.12]" style={{backgroundImage:'radial-gradient(rgba(255,255,255,.8) 1px, transparent 1px)',backgroundSize:'18px 18px'}}/>
            </div>
            <div className="relative z-10 grid items-center gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(220px,.8fr)] sm:gap-8">
              <div className="max-w-xl">
                <span className="inline-flex items-center gap-2 rounded-full border border-emerald-100/25 bg-white/10 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[.18em] text-emerald-100"><Compass className="h-3.5 w-3.5"/> Directorio Nacional</span>
                <h2 className="mt-4 max-w-lg text-[1.8rem] font-black leading-[1.08] tracking-tight text-white sm:text-3xl lg:text-[2.65rem]">Explora <span className="text-emerald-200">{activeDirectoryCountryName}</span></h2>
                <p className="mt-3 max-w-md text-sm leading-6 text-emerald-50/90 sm:text-base">Descubre comercios, servicios y negocios de tu país. Cada luz representa un comercio que puedes conocer.</p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => onNavigate('/directorio')} className="group inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-extrabold text-[#07543d] shadow-lg shadow-black/15 transition hover:-translate-y-0.5 hover:bg-emerald-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Explorar directorio <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1"/></button>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-100/85"><MapPin className="h-3.5 w-3.5"/> {countryDirectoryBusinesses.length} {countryDirectoryBusinesses.length === 1 ? 'comercio activo' : 'comercios activos'}</span>
                </div>
              </div>
              <div className="relative mx-auto w-full max-w-[350px]">
                <div className="rounded-[1.5rem] border border-white/20 bg-white/[.11] p-3.5 shadow-2xl shadow-black/20 backdrop-blur-md sm:p-4">
                  <div className="mb-3 flex items-center justify-between gap-2"><div><p className="text-[10px] font-bold uppercase tracking-[.16em] text-emerald-100/75">Mapa de comercios</p><p className="mt-1 text-sm font-extrabold text-white">{activeDirectoryCountryName} iluminado</p></div><span className="rounded-xl bg-emerald-200/15 p-2 text-emerald-100"><Store className="h-5 w-5"/></span></div>
                  <div className="relative flex h-36 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#063c30]/65">
                    <div className="absolute inset-0 opacity-25" style={{backgroundImage:'linear-gradient(rgba(255,255,255,.18) 1px, transparent 1px),linear-gradient(90deg,rgba(255,255,255,.18) 1px,transparent 1px)',backgroundSize:'22px 22px'}}/>
                    <svg viewBox="0 0 260 140" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
                      <path d="M35 28 66 18 91 29 113 17 143 30 169 24 190 43 220 47 229 70 213 91 187 96 166 119 139 109 116 125 91 106 65 111 49 88 29 78 42 57Z" fill="rgba(167,243,197,.15)" stroke="#b7f7d0" strokeWidth="1.6"/>
                      <path d="M48 83 Q85 34 119 66 T211 64" stroke="#d2ffe1" strokeWidth="1.8" strokeDasharray="4 5" strokeLinecap="round" opacity=".8"/>
                      {countryMapBusinesses.map((business, index) => {
                        const point = mapMarkerPosition(index);
                        return <g key={business.id}><circle cx={point.x} cy={point.y} r="10" fill="#d1fae5" fillOpacity=".2"/><circle cx={point.x} cy={point.y} r="5.5" fill="#d1fae5"/><circle cx={point.x} cy={point.y} r="12" stroke="#bbf7d0" strokeOpacity=".7"><animate attributeName="r" values="9;14;9" dur={`${2 + index * .08}s`} repeatCount="indefinite"/></circle></g>;
                      })}
                      {!countryMapBusinesses.length && <><circle cx="83" cy="66" r="6" fill="#d1fae5"/><circle cx="151" cy="83" r="6" fill="#d1fae5"/><circle cx="203" cy="54" r="6" fill="#d1fae5"/></>}
                    </svg>
                    {countryMapBusinesses.map((business, index) => {
                      const point = mapMarkerPosition(index);
                      const position = { left: `${(point.x / 260) * 100}%`, top: `${(point.y / 140) * 100}%` };
                      return <span key={business.id} className="absolute grid h-5 w-5 place-items-center overflow-hidden rounded-full border border-emerald-100 bg-white p-0.5 text-[#08704D] shadow-[0_0_14px_4px_rgba(167,243,197,.55)]" style={position}>{business.logo_url ? <img src={business.logo_url} alt="" className="h-full w-full rounded-full object-contain" loading="lazy"/> : <span className="h-2.5 w-2.5 rounded-full bg-[#d1fae5] shadow-[0_0_8px_3px_rgba(167,243,197,.9)]"/>}</span>;
                    })}
                    <span className="absolute bottom-2 left-3 rounded-full bg-white/15 px-2.5 py-1 text-[9px] font-bold text-white backdrop-blur">{activeDirectoryCountryName}</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-200 shadow-[0_0_10px_3px_rgba(167,243,197,.5)]"/><span className="text-[10px] font-bold text-white">Comercios activos</span></div><span className="text-[10px] font-bold text-emerald-100">{countryDirectoryBusinesses.length} luces encendidas</span></div>
                </div>
                <div className="absolute -right-2 -top-3 rounded-xl border border-white/20 bg-[#e4ffed] p-2.5 text-[#07543d] shadow-lg"><ShoppingBag className="h-5 w-5"/></div>
              </div>
            </div>
          </section></section>

        <section id="productos" className="scroll-mt-24 pb-12 sm:pb-16">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#267A45]">SELECCIÓN WHATSShop</p>
              <h2 className="text-xl font-extrabold tracking-tight text-[#252D26] sm:text-2xl">{showFavorites ? 'Tus favoritos' : 'Descubre productos por tipo de comercio'}</h2>
              <p className="mt-1 text-xs text-[#818981]">Los artículos se agrupan según la categoría principal de cada comercio, no por la categoría individual del producto</p>
            </div>
            <button type="button" onClick={() => setShowFavorites((value) => !value)} className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-xs font-bold transition ${showFavorites ? 'border-[#267A45] bg-[#EAF3E8] text-[#267A45]' : 'border-[#E3E8E1] bg-white text-[#626B63] hover:border-[#267A45]'}`}><Heart className={`h-4 w-4 ${showFavorites ? 'fill-current' : ''}`} />Favoritos</button>
          </div>
          {displayCategoryGroups.length ? <div className="space-y-8">
            {displayCategoryGroups.map(([category, products]) => (
              <section key={category} aria-label={`Productos de comercios: ${categoryLabel(category)}`} className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="min-w-0"><h3 className="truncate text-base font-extrabold text-[#273128] sm:text-lg">{categoryLabel(category)}</h3><p className="mt-0.5 text-[11px] text-[#858D85]">{products.length} {products.length === 1 ? 'artículo' : 'artículos'}</p></div>
                  <button type="button" onClick={() => onNavigate(`/categoria/${category}`)} className="shrink-0 text-xs font-bold text-[#267A45] hover:underline">Ver categoría</button>
                </div>
                <div className="relative min-w-0"><button type="button" aria-label={`Desplazar productos de ${categoryLabel(category)} a la izquierda`} onClick={() => carouselRefs.current[category]?.scrollBy({ left: -720, behavior: 'smooth' })} className="absolute -left-4 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronLeft className="h-5 w-5" /></button><div ref={(node) => { carouselRefs.current[category] = node; }} className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {products.map((product) => {
                    const store = storeById.get(product.storeId);
                    return <article key={product.id} className="group w-[184px] shrink-0 snap-start overflow-hidden rounded-[1.15rem] border border-[#E3E9E1] bg-white shadow-[0_3px_14px_rgba(25,48,28,0.045)] transition duration-200 hover:-translate-y-1 hover:border-[#C6D9C4] hover:shadow-[0_12px_30px_rgba(25,48,28,0.11)] sm:w-[218px]">
                      <div className="relative">
                        <button type="button" onClick={() => onNavigate(product.storeSlug ? `/tienda/${product.storeSlug}` : `/categoria/${product.storeCategory}`)} aria-label={`Ver ${product.name}`} className="block w-full text-left">
                          {product.imageUrl ? <ResilientImage src={product.imageUrl} alt={product.name} fallbackTitle={product.name} className="aspect-square w-full bg-[#F1F3EF] object-cover transition duration-300 group-hover:scale-[1.02]" /> : <div className="flex aspect-square w-full items-center justify-center bg-[#F0F4ED] text-4xl">🛍️</div>}{product.id.startsWith('showcase-') && <span className="absolute left-2 top-2 rounded-full bg-[#FFF4D6] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-wide text-[#805B16]">Ejemplo</span>}
                        </button>
                        {!product.id.startsWith('showcase-') && <button type="button" onClick={() => toggleFavorite(product.id)} aria-label={favorites.includes(product.id) ? 'Quitar de favoritos' : 'Agregar a favoritos'} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-[#606B61] shadow-sm transition hover:text-[#D94C4C]"><Heart className={`h-4 w-4 ${favorites.includes(product.id) ? 'fill-[#E65B5B] text-[#E65B5B]' : ''}`} /></button>}
                      </div>
                      <button type="button" onClick={() => onNavigate(product.storeSlug ? `/tienda/${product.storeSlug}` : `/categoria/${product.storeCategory}`)} className="block w-full p-3 text-left">
                        <span className="mb-3 flex min-w-0 items-center gap-2.5 rounded-xl border border-[#EDF1EB] bg-[#F8FAF7] p-2">
                          {(product.storeLogoUrl || store?.logoUrl) ? <ResilientImage src={product.storeLogoUrl || store?.logoUrl || ''} alt={`Logo de ${product.storeName}`} fallbackTitle={product.storeName} className="h-11 w-11 shrink-0 rounded-xl border border-[#E4EAE2] bg-white p-1.5 object-contain shadow-[0_2px_7px_rgba(25,48,28,0.08)]" /> : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[#E4EAE2] bg-white text-[#267A45] shadow-sm"><Store className="h-3.5 w-3.5" /></span>}
                          <span className="min-w-0 flex-1 line-clamp-2 text-[11px] font-extrabold leading-snug text-[#465248]">{product.id.startsWith('showcase-') ? 'Producto de muestra · WhatsShop' : product.storeName}</span>
                        </span>
                        <span className="block min-h-10 line-clamp-2 text-sm font-bold leading-5 text-[#293229]">{product.name}</span>
                        <span className="mt-2 block text-sm font-extrabold text-[#267A45]">{money(product.price, product.currency)}</span>
                      </button>
                    </article>;
                  })}
                </div><button type="button" aria-label={`Desplazar productos de ${categoryLabel(category)} a la derecha`} onClick={() => carouselRefs.current[category]?.scrollBy({ left: 720, behavior: 'smooth' })} className="absolute -right-4 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-[#E1E7DF] bg-white text-[#267A45] shadow-md transition hover:bg-[#EDF5EA] md:grid"><ChevronRight className="h-5 w-5" /></button></div>
              </section>
            ))}
          </div> : <div className="rounded-2xl border border-dashed border-[#DCE5D9] bg-white p-9 text-center"><ShoppingBag className="mx-auto h-8 w-8 text-[#A2B3A0]" /><p className="mt-3 text-sm font-semibold text-[#536257]">{showFavorites ? 'Aún no has guardado favoritos.' : 'No hay productos que coincidan con tu búsqueda.'}</p><p className="mt-1 text-xs text-[#8A938B]">{showFavorites ? 'Toca el corazón de un producto para guardarlo.' : 'Prueba con otra búsqueda o categoría.'}</p></div>}
        </section>

        <section id="mas-buscados" className="mb-10 scroll-mt-24 rounded-3xl border border-[#E3E9E1] bg-white p-5 shadow-sm sm:mb-12 sm:p-7">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[.16em] text-[#267A45]">Tendencias en WhatsShop</p>
              <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[#252D26] sm:text-2xl">Lo más buscado</h2>
              <p className="mt-1 text-xs text-[#818981]">Descubre los comercios y productos que están llamando más la atención.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => scrollTo('comercios')} className="rounded-full border border-[#DDE5DA] px-4 py-2 text-xs font-bold text-[#267A45] transition hover:bg-[#F3F7F1]">Ver tiendas</button>
              <button type="button" onClick={() => scrollTo('productos')} className="rounded-full bg-[#267A45] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#1E6639]">Ver productos</button>
            </div>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-extrabold text-[#293229]">🏪 Tiendas más visitadas</h3><span className="text-[10px] font-semibold text-[#818981]">Por actividad de pedidos</span></div>
              {directory.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {[...directory].sort((a, b) => Number(b.ordersCount || 0) - Number(a.ordersCount || 0) || Number(b.productsCount || 0) - Number(a.productsCount || 0)).slice(0, 4).map((store) => <button key={store.id} type="button" onClick={() => onNavigate('/tienda/' + store.slug + '/')} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E8ECE6] bg-[#FAFBF9] p-3 text-left transition hover:border-[#BFD4BC] hover:bg-[#F3F7F1]">
                  {store.logoUrl ? <ResilientImage src={store.logoUrl} alt={store.storeName} fallbackTitle={store.storeName} className="h-12 w-12 shrink-0 rounded-xl bg-white object-contain p-1" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#EAF2E7] text-[#267A45]"><Store className="h-5 w-5" /></span>}
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-extrabold text-[#293229]">{store.storeName}</span><span className="mt-1 block truncate text-[10px] text-[#818981]">{categoryLabel(store.storeCategory || 'tienda')}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-[#267A45]" />
                </button>)}
              </div> : <p className="rounded-xl bg-[#F7F8F6] p-4 text-xs text-[#818981]">Pronto aparecerán aquí los comercios destacados.</p>}
            </div>
            <div className="min-w-0">
              <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-extrabold text-[#293229]">🔥 Productos más consultados</h3><span className="text-[10px] font-semibold text-[#818981]">Por consultas recibidas</span></div>
              {marketplaceProducts.length ? <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {[...marketplaceProducts].sort((a, b) => Number(b.consultationsCount || 0) - Number(a.consultationsCount || 0)).slice(0, 4).map((product) => <button key={product.id} type="button" onClick={() => onNavigate('/tienda/' + product.storeSlug + '/')} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#E8ECE6] bg-[#FAFBF9] p-3 text-left transition hover:border-[#BFD4BC] hover:bg-[#F3F7F1]">
                  {product.imageUrl ? <ResilientImage src={product.imageUrl} alt={product.name} fallbackTitle={product.name} className="h-12 w-12 shrink-0 rounded-xl bg-white object-cover" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#EAF2E7] text-xl">🛍️</span>}
                  <span className="min-w-0 flex-1"><span className="block truncate text-xs font-extrabold text-[#293229]">{product.name}</span><span className="mt-1 block truncate text-[10px] text-[#818981]">{product.storeName}</span></span><ArrowRight className="h-4 w-4 shrink-0 text-[#267A45]" />
                </button>)}
              </div> : <p className="rounded-xl bg-[#F7F8F6] p-4 text-xs text-[#818981]">Pronto aparecerán aquí los productos destacados.</p>}
            </div>
          </div>
        </section>

        {user && stores.length > 0 && <section className="mb-12 rounded-3xl border border-[#E4E9E1] bg-white p-5 sm:p-7">
          <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center"><div><h2 className="text-lg font-extrabold text-[#273128]">Tus comercios</h2><p className="mt-1 text-xs text-[#7C857D]">Administra tus tiendas y pedidos desde aquí.</p></div></div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">{stores.map((store) => <article key={store.id} className="flex items-center gap-3 rounded-2xl bg-[#F7F8F6] p-3"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">{store.logoUrl ? <ResilientImage src={store.logoUrl} alt={store.storeName} fallbackTitle={store.storeName} className="h-full w-full object-contain p-1" /> : <Store className="h-5 w-5 text-[#267A45]" />}</div><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold text-[#293229]">{store.storeName}</p><p className="text-[11px] text-[#818981]">{store.productsCount} productos · {store.ordersCount} pedidos</p></div><button type="button" onClick={() => onNavigate(`/panel/${store.slug}`)} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-[#267A45] hover:bg-[#EAF3E8]" aria-label={`Administrar ${store.storeName}`}><ChevronRight className="h-4 w-4" /></button></article>)}</div>
        </section>}
        <section aria-label="Anuncio destacado de WhatsShop" className="mb-10 overflow-hidden rounded-3xl bg-gradient-to-r from-[#063F34] via-[#08704D] to-[#B5CF42] p-6 text-white shadow-md sm:mb-12 sm:p-9">
          <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
            <div className="max-w-2xl"><p className="text-[10px] font-extrabold uppercase tracking-[.18em] text-lime-100">Crece con WhatsShop</p><h2 className="mt-2 text-xl font-black leading-tight sm:text-3xl">Haz que más clientes encuentren tu negocio.</h2><p className="mt-2 max-w-xl text-xs leading-5 text-white/85 sm:text-sm">Publica tu tienda, comparte tu catálogo y conecta con personas que buscan tus productos.</p></div>
            {stores.length > 0 && <button type="button" onClick={() => onNavigate(`/panel/${stores[0].slug}`)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-white px-5 text-xs font-extrabold text-[#075442] shadow transition hover:-translate-y-0.5 hover:bg-emerald-50">Ir a mi tienda <ArrowRight className="h-4 w-4" /></button>}
          </div>
        </section>
      </main>

      <footer className="relative overflow-hidden border-t border-[#DCE7DD] bg-gradient-to-br from-[#063F34] via-[#075442] to-[#0B6848] px-5 pb-8 pt-10 text-white sm:px-8 sm:pt-12">
        <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/4 h-52 w-52 rounded-full bg-lime-200/10 blur-3xl" />
        <div className="relative mx-auto grid max-w-[1320px] gap-9 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1.2fr]">
          <div className="space-y-4">
            <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Volver al inicio de WhatsShop" className="inline-flex items-center rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/15 transition hover:bg-white/15">
              <span className="whatsshop-logo-pair block"><img src="/whatsshop-logo-light.svg?v=20261203-official-v3" alt="WhatsShop" className="whatsshop-brand-logo whatsshop-brand-logo--light h-9 w-auto max-w-[150px] object-contain" loading="lazy" /><img src="/whatsshop-logo.svg?v=20261203-official-v3" alt="WhatsShop" className="whatsshop-brand-logo whatsshop-brand-logo--dark h-9 w-auto max-w-[150px] object-contain" loading="lazy" /></span>
            </button>
            <p className="max-w-sm text-sm leading-6 text-emerald-50/80">Descubre comercios, explora productos y encuentra todo lo que necesitas en un solo lugar.</p>
            {stores.length > 0 && <button type="button" onClick={() => onNavigate(`/panel/${stores[0].slug}`)} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-white px-4 text-xs font-extrabold text-[#075442] shadow-lg transition hover:-translate-y-0.5 hover:bg-emerald-50">Ir a mi tienda <ArrowRight className="h-4 w-4" /></button>}
          </div>
          <div>
            <h2 className="mb-4 text-xs font-extrabold uppercase tracking-[.18em] text-emerald-100">Explorar</h2>
            <div className="flex flex-col items-start gap-3 text-sm text-white/80">
              <button type="button" onClick={() => scrollTo('comercios')} className="transition hover:translate-x-1 hover:text-white">Comercios</button>
              <button type="button" onClick={() => scrollTo('productos')} className="transition hover:translate-x-1 hover:text-white">Productos</button>
              <button type="button" onClick={() => onNavigate('/categoria/tienda')} className="transition hover:translate-x-1 hover:text-white">Tiendas y variedades</button>
              <button type="button" onClick={() => onNavigate('/categoria/restaurante')} className="transition hover:translate-x-1 hover:text-white">Restaurantes</button>
            </div>
          </div>
          <div>
            <h2 className="mb-4 text-xs font-extrabold uppercase tracking-[.18em] text-emerald-100">Tu cuenta</h2>
            <div className="flex flex-col items-start gap-3 text-sm text-white/80">
              <button type="button" onClick={openAccount} className="transition hover:translate-x-1 hover:text-white">{user ? 'Mi cuenta' : 'Entrar'}</button>
              {stores.length > 0 && <button type="button" onClick={() => onNavigate(`/panel/${stores[0].slug}`)} className="transition hover:translate-x-1 hover:text-white">Ir a mi tienda</button>}
              <button type="button" onClick={shareWhatsShop} className="transition hover:translate-x-1 hover:text-white">Compartir WhatsShop</button>
            </div>
          </div>
          <div className="group relative isolate overflow-hidden rounded-[1.4rem] border border-white/20 bg-gradient-to-br from-[#145D43] via-[#0B4939] to-[#07372F] p-4 shadow-[0_18px_45px_rgba(0,0,0,0.2)] sm:p-5">
            <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-14 h-44 w-44 rounded-full bg-lime-300/15 blur-2xl" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-16 -left-12 h-40 w-40 rounded-full bg-emerald-300/10 blur-2xl" />
            <div className="relative">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-lime-200/25 bg-lime-200/10 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[.15em] text-lime-100"><Sparkles className="h-3 w-3" /> Crece con WhatsShop</span>
                <span className="rounded-full bg-white/10 px-2 py-1 text-[9px] font-bold text-white/70">Tu vitrina digital</span>
              </div>
              <div className="relative mt-5 flex min-h-[126px] items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-black leading-[1.12] tracking-tight text-white sm:text-xl">Tu próximo cliente puede estar aquí.</p>
                  <p className="mt-2 text-[11px] leading-[1.55] text-emerald-50/80">Haz que más personas conecten, descubran tu catálogo y tus productos.</p>
                </div>
                <div aria-hidden="true" className="relative h-[116px] w-[104px] shrink-0">
                  <div className="absolute right-1 top-1 h-[88px] w-[88px] rotate-6 rounded-[1.35rem] border border-white/20 bg-white/10 shadow-xl backdrop-blur-sm" />
                  <div className="absolute right-3 top-3 grid h-[76px] w-[76px] -rotate-3 place-items-center rounded-[1.15rem] border border-white/25 bg-gradient-to-br from-lime-200 to-emerald-300 text-[#145D43] shadow-lg transition duration-300 group-hover:-translate-y-1 group-hover:rotate-0">
                    <Store className="h-9 w-9" strokeWidth={1.7} />
                  </div>
                  <div className="absolute bottom-0 left-0 grid h-10 w-10 place-items-center rounded-xl border border-white/25 bg-white text-[#187348] shadow-lg">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                  <span className="absolute bottom-2 right-0 h-3 w-3 rounded-full border-2 border-[#0B4939] bg-lime-300" />
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/15 pt-3">
                <span className="text-[10px] font-semibold text-white/60">Tu negocio, siempre a la vista.</span>
                {stores.length > 0 && <button type="button" onClick={() => onNavigate(`/panel/${stores[0].slug}`)} className="inline-flex min-h-9 items-center gap-2 rounded-full bg-lime-200 px-3.5 text-[10px] font-extrabold text-[#104B36] shadow-md transition hover:-translate-y-0.5 hover:bg-lime-100">Ir a mi tienda <ArrowRight className="h-3.5 w-3.5" /></button>}
              </div>
            </div>
          </div>
        </div>
        <div className="relative mx-auto mt-9 flex max-w-[1320px] flex-col items-center justify-between gap-3 border-t border-white/15 pt-5 text-center text-[11px] text-emerald-50/65 sm:flex-row sm:text-left">
          <span>© {new Date().getFullYear()} WhatsShop. Todos los derechos reservados.</span>
          <div className="flex flex-wrap items-center justify-center gap-4"><a href="/web" className="font-semibold text-white/85 underline decoration-white/40 underline-offset-4 transition hover:text-white">Página oficial de WhatsShop</a><button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-2 font-bold text-white/85 transition hover:bg-white/10 hover:text-white">Volver arriba ↑</button></div>
        </div>
      </footer>

      <nav aria-label="Navegación inferior" className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 border-t border-black/[0.07] bg-white/95 px-2 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 backdrop-blur-xl md:hidden">
        <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#267A45]"><Home className="h-5 w-5" /><span className="text-[10px] font-bold">Inicio</span></button>
        <button type="button" onClick={() => scrollTo('comercios')} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><Compass className="h-5 w-5" /><span className="text-[10px] font-semibold">Explorar</span></button>
        <button type="button" onClick={() => openAccount()} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><ClipboardList className="h-5 w-5" /><span className="text-[10px] font-semibold">Pedidos</span></button>
        <button type="button" onClick={openAccount} className="flex min-h-12 flex-col items-center justify-center gap-1 text-[#727B73]"><UserRound className="h-5 w-5" /><span className="text-[10px] font-semibold">Perfil</span></button>
      </nav>
    </div>
  );
}
