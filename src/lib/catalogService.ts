import { DEFAULT_CATALOG_STATE } from '../data/defaultCatalog';
import { buildStarterCatalog } from '../data/starterCatalog';
import { mergeCatalogCategoryData } from '../utils/linkedComplements';
import { deleteStoreCategory, resolveProductCategory, type CategoryDeletionGateway, type CategoryDeletionResult } from '../utils/categoryDeletion';
import { isStoreCategory } from '../data/storeCategories';
import type {
  AccountStatus,
  ActivityLogRecord,
  CartItem,
  CatalogConfig,
  CurrencyCode,
  CatalogProduct,
  CategoryRecord,
  ConsultationRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  OrderTrackingRecord,
  PaymentRequestRecord,
  PlatformSettingsRecord,
  ProductCapacityAddonConfig,
  ToolAddonConfig,
  PaymentMethodConfig,
  SubscriptionPlanConfig,
  ProductRecord,
  StoreRecord,
  StoreAgentRecord,
  StoreSettingsRecord,
  StoreStatus,
  UserPlanId,
  UserProfile,
} from '../types/catalog';
import {
  getShareableOrigin,
  sanitizePhoneDigits,
  type OrderCustomerDetails,
} from '../utils/catalogHelpers';
import { supabase } from './supabase';
import { buildProductIdentityPatch } from '../utils/inventoryProductEdit';
import { trackPlatformEvent } from './platformAnalytics';
import { normalizeCustomerProfileContact } from '../utils/customerProfile';
// Supabase rows use snake_case; the original UI models use camelCase.
function fromSupabaseRow<T>(row: Record<string, unknown>): T {
  const mapped: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const camel = key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
    mapped[camel] = value;
  }
  return mapped as T;
}


export const PLAN_CATALOG: Record<
  UserPlanId,
  {
    id: UserPlanId;
    name: string;
    priceUsd: number;
    maxImagesPerProduct: number;
    maxAgents: number;
    description: string;
    features: string[];
  }
> = {
  free: {
    id: 'free',
    name: 'Plan Inicial',
    priceUsd: 5,
    maxImagesPerProduct: 2,
    maxAgents: 1,
    description: 'Ideal para emprender con tu primer catálogo y recibir pedidos por WhatsApp.',
    features: [
      'Hasta 2 fotos por producto',
      'Soporte técnico incluido durante 2 meses',
      'Publicidad en redes sociales: 1 imagen al mes',
      'Al vencer el soporte incluido, puedes contratar soporte adicional por US$1 al mes',
      '20 MB en fotografías optimizadas',
      'Enlace único /tienda/tu-marca',
      '1 agente con WhatsApp propio',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Plan Pro',
    priceUsd: 15,
    maxImagesPerProduct: 3,
    maxAgents: 2,
    description: 'Para comercios en crecimiento con mayores beneficios de catálogo y gestión.',
    features: [
      'Hasta 3 fotos por producto',
      'Soporte técnico incluido durante 3 meses',
      'Publicidad en redes sociales: 2 imágenes al mes',
      'Al vencer el soporte incluido, puedes contratar soporte adicional por US$1 al mes',
      '250 MB de almacenamiento',
      'Analítica de productos consultados',
      'Hasta 2 agentes con WhatsApp propio',
    ],
  },
  business: {
    id: 'business',
    name: 'Plan Empresarial',
    priceUsd: 25,
    maxImagesPerProduct: 5,
    maxAgents: 5,
    description: 'Para distribuidoras y marcas con catálogos extensos y exportación Meta.',
    features: [
      'Hasta 5 fotos por producto',
      'Soporte técnico incluido durante 6 meses',
      'Publicidad en redes sociales: 3 imágenes al mes, una cada semana',
      'Al vencer el soporte incluido, puedes contratar soporte adicional por US$1 al mes',
      '1 GB de almacenamiento',
      'Respaldos y exportación CSV Meta',
      'Hasta 5 agentes con WhatsApp propio',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Plan Corporativo',
    priceUsd: 35,
    maxImagesPerProduct: 8,
    maxAgents: 10,
    description: 'Para operaciones con varios vendedores y un inventario centralizado.',
    features: [
      'Hasta 8 fotos por producto',
      'Soporte técnico incluido durante 6 meses',
      'Publicidad en redes sociales: 4 imágenes al mes, una cada semana',
      'Al vencer el soporte incluido, puedes contratar soporte adicional por US$1 al mes',
      '2 GB de almacenamiento',
      'Inventario compartido entre tiendas',
      'Hasta 10 agentes con WhatsApp propio',
      'Panel central de pedidos y existencias',
    ],
  },
};

export const DEFAULT_PLATFORM_PLANS: PlatformSettingsRecord = {
  id: 'plans',
  freeMaxProducts: 2147483647,
  freeMaxStorageMb: 20,
  proMaxProducts: 2147483647,
  proMaxStorageMb: 250,
  businessMaxProducts: 2147483647,
  businessMaxStorageMb: 1024,
  enterpriseMaxProducts: 2147483647,
  enterpriseMaxStorageMb: 2048,
  productCapacityAddons: [50, 100, 150, 250, 400, 500, 1000, 10000].map((quantity) => ({ id: `products-${quantity}`, quantity, priceUsd: 0 })),
  toolAddons: [
    { id: 'pos', label: 'Sistema POS', priceUsd: 0 },
    { id: 'accounting', label: 'Sistema contable', priceUsd: 0 },
    { id: 'multiStore', label: 'Multitiendas', priceUsd: 0 },
    { id: 'advanced', label: 'Herramientas avanzadas', priceUsd: 0 },
  ],
  subscriptionPlans: [
    { id: 'trial-month', label: 'Mes de prueba', durationMonths: 1, priceUsd: 1, annualDiscountPercent: 0, description: 'Primer mes de prueba por $1', features: ['Acceso durante 30 días', 'Catálogo digital y pedidos por WhatsApp', 'Soporte: únicamente asistencia de instalación; no incluye soporte técnico', 'Publicidad en redes sociales: no incluida'], plan: 'free', enabled: true },
    { id: 'initial', label: 'Tienda', durationMonths: 1, priceUsd: 5, annualDiscountPercent: 20, description: 'Tienda y catálogo público, sin POS ni contabilidad.', features: ['Tienda editable y catálogo público', '50 productos publicados incluidos', 'Carrito y pedidos por WhatsApp'], maxCatalogProducts: 50, tools: { store: true, pos: false, accounting: false, multiStore: false, advanced: false }, plan: 'free', enabled: true },
    { id: 'gold', label: 'Tienda + POS', durationMonths: 1, priceUsd: 15, annualDiscountPercent: 20, description: 'Catálogo y punto de venta.', features: ['Tienda y catálogo público', '250 productos publicados incluidos', 'Sistema POS'], maxCatalogProducts: 250, tools: { store: true, pos: true, accounting: false, multiStore: false, advanced: false }, plan: 'pro', enabled: true },
    { id: 'pro-plus', label: 'Plan US$15 (legado)', durationMonths: 1, priceUsd: 15, annualDiscountPercent: 20, description: 'Opción anterior desactivada para nuevas contrataciones.', features: PLAN_CATALOG.pro.features, plan: 'pro', enabled: false },
    { id: 'business', label: 'Tienda + POS + Contabilidad', durationMonths: 1, priceUsd: 25, annualDiscountPercent: 20, description: 'Operación comercial y contabilidad integrada.', features: ['Tienda y catálogo público', '500 productos publicados incluidos', 'Sistema POS', 'Sistema contable'], maxCatalogProducts: 500, tools: { store: true, pos: true, accounting: true, multiStore: false, advanced: false }, plan: 'business', enabled: true },
    { id: 'multistore', label: 'Multitiendas', durationMonths: 1, priceUsd: 0, annualDiscountPercent: 20, description: 'Varias tiendas con POS y contabilidad.', features: ['Catálogo de hasta 5,000 productos', 'Multitiendas', 'Sistema POS', 'Sistema contable'], maxCatalogProducts: 5000, tools: { store: true, pos: true, accounting: true, multiStore: true, advanced: false }, plan: 'enterprise', enabled: false },
    { id: 'corporate', label: 'Empresarial completo', durationMonths: 1, priceUsd: 35, annualDiscountPercent: 20, description: 'Todas las herramientas de WhatsShop.', features: ['Todas las herramientas', '20,000 productos publicados incluidos', 'Multitiendas, POS y contabilidad avanzada'], maxCatalogProducts: 20000, tools: { store: true, pos: true, accounting: true, multiStore: true, advanced: true }, plan: 'enterprise', enabled: true },
  ],
  advertisingPricing: {
    category: { day: 5, week: 15, month: 25 },
    homepage: { day: 10, week: 20, month: 50 },
  },
  paymentMethods: [
    { id: 'lafise-transfer', name: 'Transferencia LAFISE', type: 'bank_transfer', details: 'Cuenta 133223229', instructions: 'Realiza la transferencia y adjunta el comprobante.', checkoutUrl: '', enabled: true, subscriptions: true, verification: true },
  ],
};

export function slugifyStoreName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 120);
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}-${Date.now()}-${rand}`);
}

export function storeToCatalogConfig(
  store: StoreRecord,
  settings: StoreSettingsRecord
): CatalogConfig {
  // Older stores can contain nullable fields from before newer storefront
  // settings were introduced. Normalize at the data boundary so one legacy
  // value cannot crash every public storefront during React rendering.
  const storeName = String(store.storeName || 'Mi Catálogo');
  const slug = String(store.slug || '');
  const whatsappNumber = String(store.whatsappNumber || '');
  const origin = getShareableOrigin();
  const digits = sanitizePhoneDigits(whatsappNumber);
  const rawCarousel = settings.imageCarousel as CatalogConfig['imageCarousel'] | null | undefined;
  const imageCarousel = rawCarousel && typeof rawCarousel === 'object'
    ? {
        ...rawCarousel,
        enabled: Boolean(rawCarousel.enabled),
        images: Array.isArray(rawCarousel.images)
          ? rawCarousel.images.filter((image) => image && typeof image.url === 'string' && image.url.trim()).slice(0, 4)
          : [],
      }
    : { enabled: false, images: [], position: 'after-hero' as const, ratio: '16:9' as const, backgroundColor: '#f3f4f6', radius: 'medium' as const, autoplay: false };
  return {
    storeName,
    storeCategory: store.storeCategory || 'tienda',
    storefrontLayout: settings.storefrontLayout || 'auto',
    tagline: String(store.tagline || ''),
    logoUrl: String(store.logoUrl || ''),
    whatsappNumber,
    whatsappCatalogUrl: `https://wa.me/c/${digits}`,
    publicCatalogUrl: origin ? `${origin}/tienda/${slug}` : `/tienda/${slug}`,
    storyTitle: String(settings.storyTitle || storeName),
    storyBody: String(settings.storyBody || ''),
    locationLine: String(settings.locationLine || ''),
    hoursLine: String(settings.hoursLine || ''),
    currency: settings.currency || 'NIO',
    showPrices: settings.showPrices !== false,
    showOutOfStock: settings.showOutOfStock !== false,
    showSku: Boolean(settings.showSku),
    deliveryNote: String(settings.deliveryNote || ''),
    orderGreeting: String(settings.orderGreeting || ''),
    heroImageUrl: String(settings.heroImageUrl || ''),
    heroCtaLabel: String(settings.heroCtaLabel || 'Explorar catálogo'),
    heroDesign: settings.heroDesign && typeof settings.heroDesign === 'object' ? settings.heroDesign : {},
    imageCarousel,
    themePreset: settings.themePreset || 'ivory-botanical',
    customAccent: settings.customAccent || undefined,
    fontPairing: settings.fontPairing || 'editorial-serif',
    heroLayout: settings.heroLayout || 'centered',
    gridColumns: settings.gridColumns === 2 ? 2 : 3,
    productDisplayMode: settings.productDisplayMode || 'grid',
    imageRatio: settings.imageRatio || '4:3',
    cardRadius: settings.cardRadius || 'rounded',
    announcementText: String(settings.announcementText || ''),
    showAnnouncement: Boolean(settings.showAnnouncement && String(settings.announcementText || '').trim()),
  };
}

export function recordToCatalogProduct(rec: ProductRecord): CatalogProduct {
  const categoryData = rec.categoryData && typeof rec.categoryData === 'object' && !Array.isArray(rec.categoryData)
    ? rec.categoryData
    : {};
  // Supabase stores the available state as "in_stock", while the editor and
  // storefront model use "available". Normalize legacy and current DB values
  // here so the select always receives a valid option after loading a product.
  const rawStockStatus = String(rec.stockStatus || '').trim().toLowerCase();
  const stockStatus: CatalogProduct['stockStatus'] =
    rawStockStatus === 'in_stock' || rawStockStatus === 'available'
      ? 'available'
      : rawStockStatus === 'preorder' || rawStockStatus === 'pre_order'
        ? 'preorder'
        : rawStockStatus === 'out_of_stock'
          ? 'out_of_stock'
          : 'available';
  return {
    id: String(rec.id || ''),
    name: String(rec.name || 'Producto'),
    category: String(rec.category || 'Otros'),
    price: Number.isFinite(Number(rec.price)) ? Number(rec.price) : 0,
    costPrice: Number(rec.costPrice ?? 0),
    unit: String(rec.unit || 'unidad'),
    taxRate: Number(rec.taxRate ?? 0),
    priceMode: rec.priceMode === 'margin' ? 'margin' : 'fixed',
    marginPercentage: Number(rec.marginPercentage ?? 0),
    compareAtPrice: Number(rec.compareAtPrice) > 0 ? Number(rec.compareAtPrice) : undefined,
    description: String(rec.description || ''),
    imageUrl: String(rec.imageUrl || ''),
    galleryUrls: Array.isArray(rec.galleryUrls) ? rec.galleryUrls.filter((url): url is string => typeof url === 'string' && Boolean(url.trim())) : [],
    variants: Array.isArray(rec.variants) ? rec.variants.filter((variant): variant is string => typeof variant === 'string' && Boolean(variant.trim())) : [],
    sku: String(rec.sku || ''),
    stockStatus,
    featured: Boolean(rec.featured),
    consultationsCount: Number(rec.consultationsCount || 0),
    isPublic: Boolean(rec.isPublic),
    stockQuantity: rec.stockQuantity ?? null,
    categoryData,
  };
}

export function getPlanLimits(
  plan: UserPlanId,
  settings: PlatformSettingsRecord = DEFAULT_PLATFORM_PLANS
): { maxProducts: number; maxStorageMb: number; maxImagesPerProduct: number; maxAgents: number } {
  switch (plan) {
    case 'enterprise':
      return {
        maxProducts: Number.POSITIVE_INFINITY,
        maxStorageMb: settings.enterpriseMaxStorageMb ?? 2048,
        maxImagesPerProduct: PLAN_CATALOG.enterprise.maxImagesPerProduct,
        maxAgents: PLAN_CATALOG.enterprise.maxAgents,
      };
    case 'business':
      return {
        maxProducts: Number.POSITIVE_INFINITY,
        maxStorageMb: settings.businessMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.business.maxImagesPerProduct,
        maxAgents: PLAN_CATALOG.business.maxAgents,
      };
    case 'pro':
      return {
        maxProducts: Number.POSITIVE_INFINITY,
        maxStorageMb: settings.proMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.pro.maxImagesPerProduct,
        maxAgents: PLAN_CATALOG.pro.maxAgents,
      };
    case 'free':
    default:
      return {
        maxProducts: Number.POSITIVE_INFINITY,
        maxStorageMb: settings.freeMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.free.maxImagesPerProduct,
        maxAgents: PLAN_CATALOG.free.maxAgents,
      };
  }
}

// ---------------------------------------------------------------------------
// Authenticated Server Calls (OTP & Validated Media Storage)
// ---------------------------------------------------------------------------
async function getAuthHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error('Debes iniciar sesión para realizar esta acción.');
  }
  const token = data.session.access_token;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function requestWhatsAppOtp(
  countryCode: string,
  phone: string
): Promise<{
  sent: boolean;
  deliveryMode: 'whatsapp_cloud' | 'preview_otp';
  previewCode?: string;
  whatsappCheckUrl?: string;
}> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/otp/request', {
    method: 'POST',
    headers,
    body: JSON.stringify({ countryCode, phone }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || 'No se pudo enviar el código de verificación.');
  }
  return data;
}

export async function verifyWhatsAppOtp(
  countryCode: string,
  phone: string,
  code: string
): Promise<{ verified: boolean; fullPhone: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/otp/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({ countryCode, phone, code }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error || 'No se pudo verificar el código.');
  }
  return data;
}

export async function uploadValidatedImage(
  dataUrl: string,
  currentBytes: number,
  maxStorageMb: number,
  purpose: 'catalog' | 'subscription_receipt' | 'onboarding' = 'catalog'
): Promise<{ url: string; bytes: number }> {
  const approxBytes = Math.ceil((dataUrl.length * 3) / 4);
  if (purpose === 'catalog' && currentBytes + approxBytes > maxStorageMb * 1024 * 1024) {
    throw new Error(
      `Superaste el límite de almacenamiento de tu plan (${maxStorageMb} MB).`
    );
  }
  // On mobile, returning from the Android/iOS file picker can interrupt the
  // extra Auth request made by getUser(), even though the persisted session is
  // still valid. Reuse the local session first and refresh only when necessary.
  let { data: authData, error: authError } = await supabase.auth.getSession();
  if (!authData.session?.user) {
    const refreshed = await supabase.auth.refreshSession();
    authData = refreshed.data;
    authError = refreshed.error;
  }
  const authenticatedUser = authData.session?.user;
  if (authError || !authenticatedUser) {
    throw new Error('Tu sesión no está disponible para subir el comprobante. Vuelve a iniciar sesión e inténtalo de nuevo.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/);
  if (!match) throw new Error('Formato de imagen no válido. Usa JPG, PNG o WebP.');
  const mimeType = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
  const filePath = purpose === 'subscription_receipt'
    ? `${authenticatedUser.id}/subscription-receipts/${makeId('receipt')}.${extension}`
    : purpose === 'onboarding'
      ? `${authenticatedUser.id}/onboarding/${makeId('image')}.${extension}`
      : `${authenticatedUser.id}/${makeId('image')}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from('catalog-media')
    .upload(filePath, new Blob([bytes], { type: mimeType }), {
      contentType: mimeType,
      cacheControl: '3600',
      upsert: false,
    });
  if (uploadError) throw new Error(uploadError.message || 'Error al subir la imagen.');
  const { data } = supabase.storage.from('catalog-media').getPublicUrl(filePath);
  return { url: data.publicUrl, bytes: bytes.byteLength };
}

// ---------------------------------------------------------------------------
// Activity Logging (Audit Trail)
// ---------------------------------------------------------------------------
export async function logSensitiveAction(action: string, targetType: string, targetId: string, details: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase.from('activity_logs').insert({
    id: makeId('log'), actor_uid:user.id, actor_email:(user.email || '').slice(0,200),
    action:action.slice(0,80), target_type:targetType.slice(0,40),
    target_id:targetId.slice(0,128), details:details.slice(0,400),
  });
  if (error) console.warn('Activity log unavailable:',error.message);
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('uid', uid).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? fromSupabaseRow<UserProfile>(data) : null;
}

export async function saveCustomerProfileContact(
  uid: string,
  input: { name: string; phone: string },
): Promise<UserProfile> {
  const normalized = normalizeCustomerProfileContact(input);
  const { data, error } = await supabase.from('profiles').update({
    owner_name: normalized.ownerName,
    whatsapp_number: normalized.whatsappNumber,
    updated_at: new Date().toISOString(),
  }).eq('uid', uid).select('*').maybeSingle();
  if (error) {
    if (error.code === '23505') throw new Error('Ese teléfono ya está asociado a otra cuenta.');
    throw new Error(error.message);
  }
  if (!data) throw new Error('No se encontró tu perfil o no tienes permiso para editarlo.');
  return fromSupabaseRow<UserProfile>(data);
}

export async function checkSlugAvailable(slug: string): Promise<boolean> {
  if (!/^[a-z0-9\\-]{3,60}$/.test(slug)) return false;
  const { data, error } = await supabase.from('stores').select('id').eq('slug', slug).maybeSingle();
  if (error) return false;
  return !data;
}

export async function incrementProfileStorage(uid: string, newTotalBytes: number): Promise<void> {
  const { error } = await supabase.from('profiles').update({ storage_used_bytes: Math.max(0,Math.round(newTotalBytes)) }).eq('uid',uid);
  if (error) throw new Error(error.message);
}

export interface OnboardingPayload {
  uid: string;
  email: string;
  ownerName: string;
  countryCode: string;
  storeCountryCode?: string;
  whatsappNumber: string;
  whatsappVerified?: boolean;
  storeName: string;
  slug: string;
  tagline: string;
  storeCategory: string;
  currency: CurrencyCode;
  seedStarterProducts: boolean;
  plan: UserPlanId;
  durationMonths: number;
  isTrial: boolean;
  receiptImageUrl?: string;
  referenceNumber?: string;
  logoUrl?: string;
  heroImageUrl?: string;
  verificationMonths?: 1 | 12;
  verificationDocuments?: Array<{ documentType: 'identity' | 'business_registration'; storagePath: string }>;
  paymentMethodId?: string;
  paymentMethodName?: string;
  paymentMethodDetails?: string;
  paymentCheckoutUrl?: string;
  referralCode?: string;
  subscriptionPlanId?: string;
  annualBilling?: boolean;
  applyPromotion?: boolean;
  branchQuantity?: number;
  storeAddress?: string;
  city?: string;
  region?: string;
  latitude?: number | null;
  longitude?: number | null;
}

export async function createAccountAndStore(payload: OnboardingPayload): Promise<StoreRecord> {
  const normalizedPhone = payload.whatsappNumber.replace(/\D/g, '');
  if (normalizedPhone.length < 8) {
    throw new Error('Ingresa un número de WhatsApp válido con código de país.');
  }
  const cleanSlug = slugifyStoreName(payload.slug);
  if (cleanSlug.length < 3) throw new Error('El enlace personalizado debe tener al menos 3 caracteres válidos.');
  if (!payload.isTrial && (!payload.receiptImageUrl || payload.durationMonths < 1)) {
    throw new Error('Selecciona un plan y adjunta el comprobante de transferencia.');
  }
  if (payload.isTrial && payload.durationMonths !== 0) {
    throw new Error('La prueba gratuita debe tener duración de 8 días.');
  }
  if (!payload.storeAddress?.trim() || !payload.city?.trim()) {
    throw new Error('Ingresa la dirección exacta y la ciudad donde está ubicado tu comercio.');
  }
  if (payload.latitude != null && (payload.latitude < -90 || payload.latitude > 90)) throw new Error('La latitud de la ubicación no es válida.');
  if (payload.longitude != null && (payload.longitude < -180 || payload.longitude > 180)) throw new Error('La longitud de la ubicación no es válida.');
  if (payload.verificationMonths && (
    !payload.receiptImageUrl
    || !payload.verificationDocuments
    || !payload.verificationDocuments.some((doc) => doc.documentType === 'identity')
    || !payload.verificationDocuments.some((doc) => doc.documentType === 'business_registration')
    || payload.verificationDocuments.some((doc) => !doc.storagePath.startsWith(`${payload.uid}/`))
  )) {
    throw new Error('Para solicitar la insignia azul debes adjuntar el comprobante, tu documento de identidad y el registro comercial.');
  }

  const existingProfile = await getProfile(payload.uid);
  const isRestaurantStore = payload.storeCategory === 'restaurante';
  const starterProducts = buildStarterCatalog(payload.storeCategory, payload.currency, payload.logoUrl);
  const safeOwnerName = payload.ownerName.trim().length >= 2 ? payload.ownerName.trim().slice(0, 100) : 'Propietario';
  const safeStoreName = payload.storeName.trim().length >= 2 ? payload.storeName.trim().slice(0, 80) : 'Mi Catálogo';
  const now = new Date();
  const nowIso = now.toISOString();
  const isPublished = payload.isTrial;
  const expiresAt = payload.isTrial
    ? new Date(now.getTime() + 8 * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const profileRow = {
    uid: payload.uid,
    email: payload.email.slice(0, 200),
    owner_name: safeOwnerName,
    country_code: payload.countryCode.trim().slice(0, 10),
    whatsapp_number: payload.whatsappNumber.trim().slice(0, 25),
    whatsapp_verified: Boolean(payload.whatsappVerified),
    plan: payload.isTrial ? 'free' : (existingProfile?.plan || 'free'),
    status: existingProfile?.status || 'active',
    storage_used_bytes: existingProfile?.storageUsedBytes || 0,
    subscription_expires_at: payload.isTrial ? expiresAt : (existingProfile?.subscriptionExpiresAt || null),
    updated_at: nowIso,
  };
  const { error: profileError } = await supabase.from('profiles').upsert(profileRow, { onConflict: 'uid' });
  if (profileError?.code === '23505') {
    throw new Error('Este número de WhatsApp ya está registrado en otra cuenta. Inicia sesión con la cuenta que ya lo utiliza.');
  }
  if (profileError) throw new Error(profileError.message);

  const store: StoreRecord = {
    id: cleanSlug,
    ownerUid: payload.uid,
    storeName: safeStoreName,
    slug: cleanSlug,
    countryCode: payload.countryCode.trim().slice(0, 10),
    storeCountryCode: (payload.storeCountryCode || payload.countryCode).trim().slice(0, 10),
    whatsappNumber: payload.whatsappNumber.trim().slice(0, 25),
    tagline: (payload.tagline.trim() || 'Explora nuestros productos y realiza tu pedido directo por WhatsApp.').slice(0, 240),
    storeCategory: payload.storeCategory || 'tienda',
    storeAddress: payload.storeAddress.trim(), city: payload.city.trim(), region: (payload.region || '').trim(),
    latitude: payload.latitude ?? null, longitude: payload.longitude ?? null,
    logoUrl: (payload.logoUrl || '').trim().slice(0, 500),
    published: isPublished,
    status: isPublished ? 'active' : 'pending_approval',
    // Paid entitlements are granted only by approval; keep requested plan on the payment.
    plan: 'free',
    productsCount: starterProducts.length,
    ordersCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const storeRow = {
    id: cleanSlug, owner_uid: payload.uid, store_name: safeStoreName, slug: cleanSlug,
    country_code: profileRow.country_code, store_country_code: store.storeCountryCode, whatsapp_number: profileRow.whatsapp_number,
    tagline: store.tagline, store_category: store.storeCategory, store_address: store.storeAddress, city: store.city, region: store.region, latitude: store.latitude, longitude: store.longitude, logo_url: store.logoUrl, published: isPublished,
    status: store.status, plan: store.plan, products_count: starterProducts.length, orders_count: 0,
    subscription_expires_at: expiresAt, is_trial: payload.isTrial,
  };
  const { error: storeError } = await supabase.from('stores').insert(storeRow);
  if (storeError) throw new Error(storeError.message);

  const cfg = DEFAULT_CATALOG_STATE.config;
  const settingsRow = {
    store_id: cleanSlug, owner_uid: payload.uid, is_public: isPublished,
    story_title: isRestaurantStore ? `Bienvenidos a ${safeStoreName}`.slice(0, 140) : safeStoreName.slice(0, 140),
    story_body: isRestaurantStore
      ? 'Descubre nuestro menú, elige tus platos favoritos y personaliza tu pedido. Preparamos cada orden con atención y cuidado.'
      : 'Atención personalizada y pedidos rápidos directamente desde nuestro catálogo.',
    location_line: isRestaurantStore ? 'Visítanos o solicita tu pedido a domicilio' : 'Envíos rápidos · Atención directa por WhatsApp',
    hours_line: cfg.hoursLine, currency: payload.currency, show_prices: true,
    show_out_of_stock: true, show_sku: !isRestaurantStore, delivery_note: isRestaurantStore
      ? 'Consulta las opciones de entrega y retiro disponibles para tu pedido.'
      : cfg.deliveryNote,
    order_greeting: isRestaurantStore
      ? `Hola ${safeStoreName}, quiero realizar este pedido:`.slice(0, 200)
      : `Hola ${safeStoreName}, te comparto mi pedido:`.slice(0, 200),
    hero_image_url: (payload.heroImageUrl || '').trim().slice(0, 500) || (isRestaurantStore ? '' : cfg.heroImageUrl),
    hero_cta_label: isRestaurantStore ? 'Explorar menú' : cfg.heroCtaLabel,
    hero_design: { height: 'large', alignment: 'left', imagePosition: 'center', backgroundColor: '#111827', textColor: '#ffffff', radius: 'large', overlay: 35 },
    image_carousel: { enabled: false, images: [], position: 'after-hero', ratio: '16:9', backgroundColor: '#f3f4f6', radius: 'medium', autoplay: false },
    theme_preset: isRestaurantStore ? 'nicaragua-forest' : cfg.themePreset,
    custom_accent: '', font_pairing: isRestaurantStore ? 'modern-sans' : cfg.fontPairing,
    hero_layout: isRestaurantStore ? 'centered' : cfg.heroLayout,
    grid_columns: isRestaurantStore ? 2 : cfg.gridColumns,
    product_display_mode: isRestaurantStore ? 'grid' : (cfg.productDisplayMode || 'grid'),
    image_ratio: isRestaurantStore ? '1:1' : cfg.imageRatio,
    card_radius: isRestaurantStore ? 'rounded' : cfg.cardRadius,
    storefront_layout: isRestaurantStore ? 'restaurant-menu' : 'auto',
    announcement_text: isRestaurantStore
      ? 'Menú preparado para ti · Haz tu pedido directamente desde WhatsShop'
      : 'Catálogo oficial · Envíos rápidos y pedidos por WhatsApp',
    show_announcement: true,
  };
  const { error: settingsError } = await supabase.from('store_settings').insert(settingsRow);
  if (settingsError) {
    await supabase.from('stores').delete().eq('id', cleanSlug);
    throw new Error(settingsError.message);
  }

  const categoryNames = Array.from(new Set(starterProducts.map(product => product.category)));
  const categoryRows = categoryNames.map((name, index) => ({
    id: makeId('cat'), store_id: cleanSlug, owner_uid: payload.uid,
    is_public: isPublished, name: name.slice(0, 60), sort_order: index + 1,
  }));
  const productRows = starterProducts.map((product, index) => ({
    id: makeId('prod'), store_id: cleanSlug, owner_uid: payload.uid, is_public: isPublished,
    name: product.name.slice(0, 120), category: product.category.slice(0, 60),
    price: product.price, compare_at_price: product.compareAtPrice || null,
    description: product.description.slice(0, 1200), image_url: product.imageUrl.slice(0, 500),
    gallery_urls: [], variants: product.variants.slice(0, 15),
    sku: `SKU-${String(index + 1).padStart(3, '0')}`,
    stock_status: product.stockStatus === 'available' ? 'in_stock' : product.stockStatus,
    featured: Boolean(product.featured), consultations_count: 0,
    category_data: product.categoryData || {},
  }));
  const { error: categoryError } = await supabase.from('categories').insert(categoryRows);
  if (categoryError) {
    await supabase.from('stores').delete().eq('id', cleanSlug);
    throw new Error(categoryError.message);
  }
  if (productRows.length) {
    const { error: productsError } = await supabase.from('products').insert(productRows);
    if (productsError) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error(productsError.message);
    }
  }

  if (payload.verificationMonths && payload.verificationDocuments?.length) {
    const { error: documentsError } = await supabase.from('store_verification_documents').insert(
      payload.verificationDocuments.map((doc) => ({
        store_id: cleanSlug,
        owner_uid: payload.uid,
        document_type: doc.documentType,
        storage_path: doc.storagePath,
        status: 'pending',
      }))
    );
    if (documentsError) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error(documentsError.message);
    }
  }

  if (!payload.isTrial) {
    const paymentConfig = await getSubscriptionConfiguration();
    const selectedSubscription = paymentConfig.subscriptionPlans.find((item) => item.id === payload.subscriptionPlanId && item.enabled);
    if (!selectedSubscription) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error('El plan seleccionado ya no está disponible. Actualiza la página e inténtalo nuevamente.');
    }
    // Submit through the database's authoritative payment workflow. It recalculates
    // the current promotion, validates the enabled payment method, and prevents
    // duplicate pending requests in one transaction.
    const { data: paymentRows, error: paymentError } = await supabase.rpc('submit_membership_payment_with_promotion_choice', {
      p_store_id: cleanSlug,
      p_subscription_plan_id: payload.subscriptionPlanId,
      p_receipt_image_url: payload.receiptImageUrl || '',
      p_reference_number: payload.referenceNumber || '',
      p_payment_method_id: payload.paymentMethodId || '',
      p_duration_months: payload.durationMonths,
      p_documents: (payload.verificationDocuments || []).map((document) => ({ document_type: document.documentType, storage_path: document.storagePath })),
      p_apply_promotion: Boolean(payload.applyPromotion),
      p_branch_quantity: Math.max(0,Math.min(100,Math.floor(payload.branchQuantity||0))),
    });
    const amountUsd = Number(Array.isArray(paymentRows) ? paymentRows[0]?.amount_usd : paymentRows?.amount_usd);
    if (!paymentError && (!Number.isFinite(amountUsd) || amountUsd <= 0)) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error('La solicitud de pago no devolvió un importe válido. No continúes con una transferencia hasta verificarlo.');
    }
    if (paymentError) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error(paymentError.message);
    }
    void trackPlatformEvent('membership_payment_submitted', '/crear', payload.countryCode, payload.uid);
    await logSensitiveAction('SUBMIT_PAYMENT', 'payment_request', cleanSlug,
      `Comprobante recibido para ${payload.durationMonths} meses por ${amountUsd} USD (${payload.annualBilling ? 'anual' : 'mensual'}).`).catch(() => {});
  } else {
    await logSensitiveAction('START_FREE_TRIAL', 'store', cleanSlug,
      `Prueba gratuita de 8 días iniciada para ${safeStoreName}.`).catch(() => {});
  }

  if (payload.verificationMonths) {
    const verificationAmount = payload.verificationMonths === 1 ? 8 : 84;
    const { error: verificationPaymentError } = await supabase.from('payment_requests').insert({
      uid: payload.uid,
      owner_name: safeOwnerName,
      owner_email: payload.email.slice(0, 200),
      whatsapp_number: payload.whatsappNumber.trim().slice(0, 25),
      store_id: cleanSlug,
      store_name: safeStoreName,
      plan: 'free',
      amount_usd: verificationAmount,
      duration_months: payload.verificationMonths,
      request_type: 'verification',
      bank_name: (payload.paymentMethodName || 'Método de pago').trim().slice(0, 120),
      bank_account: (payload.paymentMethodDetails || '').trim().slice(0, 240),
      payment_method_id: (payload.paymentMethodId || '').trim().slice(0, 100),
      payment_method_name: (payload.paymentMethodName || 'Método de pago').trim().slice(0, 120),
      payment_checkout_url: (payload.paymentCheckoutUrl || '').trim().slice(0, 500),
      reference_number: (payload.referenceNumber || '').trim().slice(0, 120),
      receipt_image_url: (payload.receiptImageUrl || '').trim().slice(0, 1000),
      status: 'pending',
    });
    if (verificationPaymentError) {
      await supabase.from('stores').delete().eq('id', cleanSlug);
      throw new Error(verificationPaymentError.message);
    }
    await logSensitiveAction('SUBMIT_VERIFICATION_REQUEST', 'payment_request', cleanSlug,
      `Complemento de insignia azul solicitado por ${verificationAmount} USD durante ${payload.verificationMonths} mes(es).`).catch(() => {});
  }

  if (payload.referralCode?.trim()) {
    const { error: referralError } = await supabase.rpc('sales_agent_apply_referral', {
      p_store_id: cleanSlug,
      p_referral_code: payload.referralCode.trim().toUpperCase(),
    });
    if (referralError) {
      console.warn('WhatsShop referral attribution was not applied:', referralError.message);
    }
  }

  return store;
}

export async function getUserStores(uid: string): Promise<StoreRecord[]> {
  const [ownedResult, assignedResult] = await Promise.all([
    supabase.from('stores').select('*').eq('owner_uid', uid).is('parent_store_id', null).order('created_at', { ascending: true }),
    supabase.from('store_user_role_assignments')
      .select('store_id, stores(*)')
      .eq('user_id', uid)
      .eq('is_active', true),
  ]);
  if (ownedResult.error) throw new Error(ownedResult.error.message);
  if (assignedResult.error) throw new Error(assignedResult.error.message);
  const owned = (ownedResult.data || []).map((row) => fromSupabaseRow<StoreRecord>(row));
  const assigned = (assignedResult.data || []).flatMap((row) => {
    const related = (row as { stores?: Record<string, unknown> | Record<string, unknown>[] | null }).stores;
    const storeRow = Array.isArray(related) ? related[0] : related;
    return storeRow ? [fromSupabaseRow<StoreRecord>(storeRow)] : [];
  });
  const unique = new Map<string, StoreRecord>();
  [...owned, ...assigned].forEach((store) => unique.set(store.id, store));
  return Array.from(unique.values()).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

export async function getStoreAgents(ownerStoreId: string): Promise<StoreAgentRecord[]> {
  const { data, error } = await supabase
    .from('store_agents')
    .select('*')
    .eq('owner_store_id', ownerStoreId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data || []).map((row) => fromSupabaseRow<StoreAgentRecord>(row));
}

export async function createStoreAgent(
  ownerStoreId: string,
  displayName: string,
  whatsappNumber: string,
  slug: string
): Promise<{ agentId: string; agentStoreId: string; agentSlug: string }> {
  const { data, error } = await supabase.rpc('create_store_agent', {
    p_owner_store_id: ownerStoreId,
    p_display_name: displayName.trim(),
    p_whatsapp_number: whatsappNumber.trim(),
    p_slug: slugifyStoreName(slug),
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('No se pudo crear el agente.');
  return {
    agentId: row.agent_id,
    agentStoreId: row.agent_store_id,
    agentSlug: row.agent_slug,
  };
}

export async function getPublicStoresDirectory(): Promise<StoreRecord[]> {
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('stores').select('*')
    .eq('published', true).eq('status', 'active').eq('is_business_branch', false)
    .or(`subscription_expires_at.is.null,subscription_expires_at.gt.${now}`)
    .order('created_at', { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  return (data || []).map((row) => fromSupabaseRow<StoreRecord>(row));
}

export interface PublicMarketplaceProduct {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  storeCategory: string;
  storeLogoUrl: string;
  name: string;
  category: string;
  description: string;
  imageUrl: string;
  price: number;
  currency: string;
  consultationsCount: number;
}

export async function getPublicMarketplaceProducts(storeIds: string[]): Promise<PublicMarketplaceProduct[]> {
  if (!storeIds.length) return [];
  const [{ data, error }, { data: storeRows }, { data: settingsRows }] = await Promise.all([
    supabase.from('products').select('id,store_id,name,category,description,image_url,price,consultations_count')
      .in('store_id', storeIds).eq('is_public', true).neq('stock_status', 'out_of_stock')
      .order('created_at', { ascending: false }).limit(1000),
    supabase.from('stores').select('id,store_name,slug,store_category,logo_url,plan').in('id', storeIds),
    supabase.from('store_settings').select('store_id,currency').in('store_id', storeIds),
  ]);
  if (error) throw new Error(error.message);
  const productCaps: Record<string, number> = { free: 1, pro: 2, business: 3, enterprise: 5 };
  const storeById = new Map((storeRows || []).map((row) => [String(row.id), {
    name: String(row.store_name || ''), slug: String(row.slug || ''), category: String(row.store_category || 'tienda'),
    logoUrl: String(row.logo_url || ''), productCap: productCaps[String(row.plan || 'free')] || 1,
  }]));
  const visibleCountByStore = new Map<string, number>();
  const currencyByStore = new Map((settingsRows || []).map((row) => [String(row.store_id), String(row.currency || 'NIO')]));
  return (data || []).flatMap((row) => {
    const storeId = String(row.store_id);
    const store = storeById.get(storeId);
    if (!store) return [];
    const visibleCount = visibleCountByStore.get(storeId) || 0;
    if (visibleCount >= store.productCap) return [];
    visibleCountByStore.set(storeId, visibleCount + 1);
    return [{
      id: String(row.id), storeId: String(row.store_id), storeName: store.name, storeSlug: store.slug, storeCategory: store.category, storeLogoUrl: store.logoUrl,
      name: String(row.name || ''), category: String(row.category || ''),
      description: String(row.description || ''), imageUrl: String(row.image_url || ''),
      price: Number(row.price || 0), currency: currencyByStore.get(String(row.store_id)) || 'NIO',
      consultationsCount: Number(row.consultations_count || 0),
    }];
  });
}
export async function getStoreBundle(
  slug: string,
  publicOnly: boolean
): Promise<{ store: StoreRecord; settings: StoreSettingsRecord; categories: CategoryRecord[]; products: ProductRecord[] } | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9\\-]{3,60}$/.test(cleanSlug)) return null;
  const { data: storeRow, error: storeError } = await supabase.from('stores').select('*').eq('slug', cleanSlug).maybeSingle();
  if (storeError || !storeRow) return null;
  const store = fromSupabaseRow<StoreRecord>(storeRow);
  if (publicOnly && (!store.published || store.status !== 'active')) return null;
  // A child storefront follows the parent subscription and publication status,
  // so renewing or suspending the main store applies to every agent immediately.
  const catalogStoreId = store.parentStoreId || store.id;
  if (publicOnly && store.parentStoreId) {
    const { data: parentRow, error: parentError } = await supabase
      .from('stores')
      .select('published,status,subscription_expires_at')
      .eq('id', catalogStoreId)
      .maybeSingle();
    if (parentError || !parentRow || !parentRow.published || parentRow.status !== 'active') return null;
    const parentExpiry = parentRow.subscription_expires_at as string | null | undefined;
    if (parentExpiry && new Date(parentExpiry).getTime() <= Date.now()) return null;
  } else if (publicOnly) {
    const subscriptionExpiry = storeRow.subscription_expires_at as string | null | undefined;
    if (subscriptionExpiry && new Date(subscriptionExpiry).getTime() <= Date.now()) return null;
  }
  const { data: settingsRow, error: settingsError } = await supabase.from('store_settings').select('*').eq('store_id', store.id).maybeSingle();
  if (settingsError || !settingsRow) return null;
  // Agent storefronts display the parent store's canonical catalog.
  // Stock is never copied into agent stores.
  let categoriesQuery = supabase.from('categories').select('*').eq('store_id', catalogStoreId);
  let productsQuery = supabase.from('products').select('*').eq('store_id', catalogStoreId);
  if (publicOnly) {
    categoriesQuery = categoriesQuery.eq('is_public', true);
    productsQuery = productsQuery.eq('is_public', true).neq('stock_status', 'out_of_stock').or('stock_quantity.is.null,stock_quantity.gt.0');
  } else {
    categoriesQuery = categoriesQuery.eq('owner_uid', store.ownerUid);
    productsQuery = productsQuery.eq('owner_uid', store.ownerUid);
  }
  const [{ data: categoryRows, error: categoryError }, { data: productRows, error: productError }] = await Promise.all([categoriesQuery.order('sort_order'), productsQuery.order('created_at', { ascending: false })]);
  if (categoryError) throw new Error(categoryError.message);
  if (productError) throw new Error(productError.message);
  return {
    store,
    settings: fromSupabaseRow<StoreSettingsRecord>(settingsRow),
    categories: (categoryRows || []).map((row) => fromSupabaseRow<CategoryRecord>(row)),
    products: (productRows || []).map((row) => fromSupabaseRow<ProductRecord>(row)),
  };
}

export async function saveStoreAndSettings(
  store: StoreRecord, config: CatalogConfig, published: boolean,
  categories: CategoryRecord[], products: ProductRecord[],
  requireSettingsPermission = false
): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    throw new Error('Tu sesión expiró. Inicia sesión nuevamente para guardar los cambios.');
  }

  const isStoreOwner = authData.user.id === store.ownerUid;
  const { data: adminResult, error: adminCheckError } = await supabase.rpc('is_platform_admin');
  if (adminCheckError) throw new Error(adminCheckError.message);
  const isPlatformAdmin = adminResult === true;
  const { data: closerResult, error: closerCheckError } = await supabase.rpc('is_whatsapp_closer');
  if (closerCheckError) throw new Error(closerCheckError.message);
  const isDemoCloser = store.id === 'whatshop' && closerResult === true;
  let canEditSettings = isStoreOwner || isPlatformAdmin || isDemoCloser;
  if (!isStoreOwner && !isPlatformAdmin && !isDemoCloser) {
    const { data: accessRow, error: accessError } = await supabase.from('store_user_role_assignments')
      .select('store_access_roles(permissions)')
      .eq('store_id', store.id)
      .eq('user_id', authData.user.id)
      .eq('is_active', true)
      .maybeSingle();
    if (accessError) throw new Error(accessError.message);
    const linkedRole = accessRow?.store_access_roles as { permissions?: Record<string, string[]> } | null;
    canEditSettings = (linkedRole?.permissions?.settings || []).includes('edit');
  }
  if (!canEditSettings && requireSettingsPermission) {
    throw new Error('Tu usuario no tiene permiso para editar el diseño y la configuración de esta tienda. Solicita al propietario el permiso de edición de ajustes.');
  }

  const effectivePublished = store.status === 'active' ? published : false;
  const isPublic = effectivePublished && store.status === 'active';
  if (isStoreOwner || isPlatformAdmin || isDemoCloser) {
    let storeUpdate = supabase.from('stores').update({
      store_name: config.storeName.trim().slice(0,80) || store.storeName,
      whatsapp_number: (config.whatsappNumber ?? '').trim().slice(0,25) || store.whatsappNumber,
      tagline: config.tagline.trim().slice(0,240), logo_url: (config.logoUrl || '').slice(0,500),
      published: effectivePublished, products_count: products.length,
    }).eq('id', store.id);
    if (!isDemoCloser || isStoreOwner || isPlatformAdmin) storeUpdate = storeUpdate.eq('owner_uid', store.ownerUid);
    const { data: savedStore, error: storeError } = await storeUpdate.select('id').maybeSingle();
    if (storeError) throw new Error(storeError.message);
    if (!savedStore) throw new Error('No se pudo guardar la tienda. Verifica que sigues teniendo acceso como administrador.');
  }

  const { data: savedSettings, error: settingsError } = canEditSettings
    ? await supabase.from('store_settings').update({
    is_public:isPublic, story_title:config.storyTitle.trim().slice(0,140),
    story_body:config.storyBody.trim().slice(0,600), location_line:config.locationLine.trim().slice(0,140),
    hours_line:config.hoursLine.trim().slice(0,120), currency:config.currency,
    show_prices:config.showPrices, show_out_of_stock:config.showOutOfStock, show_sku:config.showSku,
    delivery_note:config.deliveryNote.trim().slice(0,200), order_greeting:config.orderGreeting.trim().slice(0,200),
    hero_image_url:config.heroImageUrl.slice(0,500), hero_cta_label:config.heroCtaLabel.trim().slice(0,50),
    hero_design:config.heroDesign || {}, image_carousel: { ...(config.imageCarousel || {}), images: (config.imageCarousel?.images || []).slice(0,4) },
    theme_preset:config.themePreset, custom_accent:(config.customAccent || '').slice(0,20),
    font_pairing:config.fontPairing, hero_layout:config.heroLayout, grid_columns:config.gridColumns,
    product_display_mode:config.productDisplayMode || 'grid', image_ratio:config.imageRatio, card_radius:config.cardRadius, storefront_layout:config.storefrontLayout || 'auto',
    announcement_text:config.announcementText.trim().slice(0,160), show_announcement:config.showAnnouncement,
    }).eq('store_id',store.id).eq('owner_uid',store.ownerUid).select('store_id').maybeSingle()
    : { data: null, error: null };
  if (settingsError) throw new Error(settingsError.message);
  if (canEditSettings && !savedSettings) {
    throw new Error('No se guardó la configuración: no se encontró el registro de ajustes de esta tienda o no tienes permiso para modificarlo.');
  }

  if ((isStoreOwner || isPlatformAdmin || isDemoCloser) && published !== store.published) {
    const { error: categoriesPublishError } = await supabase
      .from('categories')
      .update({ is_public: isPublic })
      .eq('store_id', store.id)
      .eq('owner_uid', store.ownerUid);
    if (categoriesPublishError) throw new Error(categoriesPublishError.message);

    // Publishing a store must not publish every internal inventory item.
    // Product visibility is managed per product and remains independent of
    // the store-level switch. Unpublishing the store still hides all products.
    if (!published) {
      const { error: productsUnpublishError } = await supabase
        .from('products')
        .update({ is_public: false })
        .eq('store_id', store.id)
        .eq('owner_uid', store.ownerUid);
      if (productsUnpublishError) throw new Error(productsUnpublishError.message);
    }
  }
}

export async function updateStorePickupLocation(
  store: StoreRecord,
  location: { address: string; city: string; region?: string; latitude: number; longitude: number }
): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
  const { data: adminResult, error: adminError } = await supabase.rpc('is_platform_admin');
  if (adminError) throw new Error(adminError.message);
  const { data: closerResult, error: closerError } = await supabase.rpc('is_whatsapp_closer');
  if (closerError) throw new Error(closerError.message);
  const isDemoCloser = store.id === 'whatshop' && closerResult === true;
  if (authData.user.id !== store.ownerUid && adminResult !== true && !isDemoCloser) {
    throw new Error('Solo el propietario, el administrador general o un Closer aprobado puede cambiar la ubicación de la tienda demo.');
  }
  const address = location.address.trim().slice(0, 240);
  const city = location.city.trim().slice(0, 100);
  const region = (location.region || '').trim().slice(0, 100);
  if (address.length < 6 || city.length < 2) throw new Error('Completa la dirección y el municipio del comercio.');
  if (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90 ||
      !Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180) {
    throw new Error('Captura coordenadas GPS válidas estando en el local.');
  }
  let locationUpdate = supabase.from('stores').update({
    store_address: address, city, region,
    latitude: location.latitude, longitude: location.longitude,
    store_country_code: store.storeCountryCode || store.countryCode,
    updated_at: new Date().toISOString(),
  }).eq('id', store.id);
  if (!isDemoCloser || authData.user.id === store.ownerUid || adminResult === true) locationUpdate = locationUpdate.eq('owner_uid', store.ownerUid);
  const { data, error } = await locationUpdate.select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo guardar la ubicación. Verifica los permisos de tu tienda.');
}


/**
 * Publishes the merchant's live pickup GPS while the store is online.
 * The store row's updated_at is used as a heartbeat so delivery quotation
 * can reject coordinates after the merchant dashboard stops transmitting.
 */
export async function updateStoreLiveGps(
  store: StoreRecord,
  location: { latitude: number; longitude: number; city?: string; region?: string }
): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getSession();
  const user = authData.session?.user;
  if (authError || !user) throw new Error('Tu sesión expiró. Inicia sesión nuevamente.');
  // Never broadcast an administrator's device location as if it were the store.
  if (user.id !== store.ownerUid) {
    throw new Error('Solo el propietario del comercio puede transmitir su GPS.');
  }
  if (!Number.isFinite(location.latitude) || Math.abs(location.latitude) > 90 ||
      !Number.isFinite(location.longitude) || Math.abs(location.longitude) > 180) {
    throw new Error('El dispositivo no entregó coordenadas GPS válidas.');
  }
  const patch: Record<string, unknown> = {
    latitude: location.latitude,
    longitude: location.longitude,
    store_country_code: store.storeCountryCode || store.countryCode,
    updated_at: new Date().toISOString(),
  };
  if (!store.city?.trim() && location.city?.trim()) {
    patch.city = location.city.trim().slice(0, 100);
    patch.region = (location.region || '').trim().slice(0, 100);
  }
  const { data, error } = await supabase.from('stores').update(patch)
    .eq('id', store.id).eq('owner_uid', store.ownerUid).select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo transmitir la ubicación GPS del comercio. Verifica los permisos de la tienda.');
}

export async function saveStoreCheckoutOptions(
  store: StoreRecord,
  options: {
    paymentEnabled: boolean;
    paymentMethods: Array<{ id: string; name: string; bankName?: string; accountNumber?: string; recipientName?: string; instructions: string; checkoutUrl?: string; requiresProof: boolean; enabled: boolean }>;
    shippingEnabled: boolean;
    shippingMethods: Array<{ id: string; name: string; description: string; pricingMode?: 'fixed' | 'zone' | 'distance'; zoneName?: string; price: number; basePrice?: number; pricePerKm?: number; distanceKm?: number; enabled: boolean }>;
  }
): Promise<void> {
  const { data, error } = await supabase.from('store_settings').update({
    checkout_payment_enabled: options.paymentEnabled,
    checkout_payment_methods: options.paymentMethods.slice(0, 12),
    checkout_shipping_enabled: options.shippingEnabled,
    checkout_shipping_methods: options.shippingMethods.slice(0, 12),
    updated_at: new Date().toISOString(),
  }).eq('store_id', store.id).eq('owner_uid', store.ownerUid).select('store_id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo guardar la configuración de pago y envío de esta tienda.');
}

export async function upsertProductRecord(store: StoreRecord, product: CatalogProduct, isNew: boolean): Promise<ProductRecord> {
  const requestedCategory = product.category.trim();
  const { data: storeCategories, error: categoriesError } = await supabase.from('categories').select('name').eq('store_id', store.id);
  if (categoriesError) throw new Error(categoriesError.message);
  // An existing product may have lost its category (deleted by the owner): it can
  // still be saved, and it is moved only when a real store category was chosen.
  const chosenCategory = resolveProductCategory(requestedCategory, (storeCategories || []).map((item) => String(item.name || '')), isNew);
  const id = sanitizeId(product.id || makeId('prod'));
  const isPublic = store.published && store.status === 'active' && product.isPublic === true;
  const payload: ProductRecord = {
    id, storeId: store.id, ownerUid: store.ownerUid, isPublic,
    name: product.name.trim().slice(0,120), category: (chosenCategory ?? '').slice(0,60),
    price: Number.isFinite(product.price) ? Math.max(0,product.price) : 0,
    compareAtPrice: product.compareAtPrice && product.compareAtPrice > 0 ? product.compareAtPrice : 0,
    description: product.description.trim().slice(0,1200), imageUrl: product.imageUrl.slice(0,500),
    galleryUrls: (product.galleryUrls || []).slice(0,5).map(u=>u.slice(0,500)),
    variants: product.variants.slice(0,15).map(v=>v.trim().slice(0,60)).filter(Boolean),
    sku: product.sku.trim().slice(0,40), stockStatus: product.stockStatus,
    stockQuantity: product.stockQuantity,
    costPrice: Number.isFinite(product.costPrice) ? Math.max(0, Number(product.costPrice)) : 0,
    unit: String(product.unit || 'unidad').trim().slice(0,30) || 'unidad',
    taxRate: Number.isFinite(product.taxRate) ? Math.min(100, Math.max(0, Number(product.taxRate))) : 0,
    priceMode: product.priceMode === 'margin' ? 'margin' : 'fixed',
    marginPercentage: Number.isFinite(product.marginPercentage) ? Math.max(0, Number(product.marginPercentage)) : 0,
    categoryData: { ...(product.categoryData || {}) },
    featured: Boolean(product.featured), consultationsCount: product.consultationsCount || 0,
    updatedAt: new Date().toISOString(),
  };
  const row = {
    id, store_id: store.id, owner_uid: store.ownerUid, is_public: isPublic,
    name: payload.name, category: payload.category, price: payload.price,
    compare_at_price: payload.compareAtPrice || null, description: payload.description,
    image_url: payload.imageUrl, gallery_urls: payload.galleryUrls, variants: payload.variants,
    sku: payload.sku,
    stock_status: payload.stockStatus === 'available' ? 'in_stock' : payload.stockStatus,
    stock_quantity: payload.stockQuantity,
    cost_price: payload.costPrice,
    unit: payload.unit,
    tax_rate: payload.taxRate,
    price_mode: payload.priceMode,
    margin_percentage: payload.marginPercentage,
    featured: payload.featured, consultations_count: isNew ? 0 : payload.consultationsCount,
    category_data: payload.categoryData,
  };
  // Persist inventory fields edited explicitly in the product editor.
  const catalogPatch = {
    // Name and offer price are editable from the full editor (catalog and inventory).
    ...buildProductIdentityPatch(payload),
    is_public: isPublic,
    description: payload.description,
    image_url: payload.imageUrl,
    gallery_urls: payload.galleryUrls,
    variants: payload.variants,
    featured: payload.featured,
    price: payload.price,
    cost_price: payload.costPrice,
    unit: payload.unit,
    tax_rate: payload.taxRate,
    price_mode: payload.priceMode,
    margin_percentage: payload.marginPercentage,
    stock_quantity: payload.stockQuantity,
    stock_status: payload.stockStatus === 'available' ? 'in_stock' : payload.stockStatus,
    sku: payload.sku,
    updated_at: payload.updatedAt,
  };
  // Dish details (options, notes and linked complements) are edited in the
  // catalog, so they are merged over the stored row; inventory-owned keys
  // such as the brand always keep the stored value.
  let categoryDataPatch: Record<string, string> | null = null;
  if (!isNew) {
    const { data: current, error: currentError } = await supabase.from('products').select('category_data').eq('id', id).eq('store_id', store.id).maybeSingle();
    if (currentError) throw new Error(currentError.message);
    if (!current) throw new Error('No se pudo guardar el producto en esta tienda. Tu borrador se conserva.');
    categoryDataPatch = mergeCatalogCategoryData(current.category_data, payload.categoryData);
  }
  const { data: saved, error } = isNew
    ? await supabase.from('products').insert(row).select('*').single()
    : await supabase.from('products').update({ ...catalogPatch, ...(chosenCategory ? { category: payload.category } : {}), category_data: categoryDataPatch }).eq('id', id).eq('store_id', store.id).eq('owner_uid', store.ownerUid).select('*').single();
  if (error) throw new Error(error.message);
  if (!saved) throw new Error('No se pudo guardar el producto en esta tienda. Tu borrador se conserva.');
  return fromSupabaseRow<ProductRecord>(saved);
}

/** Reads the stored product of this store, so an editor never starts from a stale copy. */
export async function getProductRecord(store: StoreRecord, productId: string): Promise<ProductRecord | null> {
  const { data, error } = await supabase.from('products').select('*').eq('id', productId).eq('store_id', store.id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? fromSupabaseRow<ProductRecord>(data) : null;
}

export async function deleteProductRecord(productId: string): Promise<void> {
  const { error } = await supabase.from('products').delete().eq('id', productId);
  if (error) throw new Error(error.message);
}

export async function saveCategoryRecord(store: StoreRecord, name: string, sortOrder: number, existingId?: string): Promise<CategoryRecord> {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Escribe el nombre de la categoría.');
  const { data: currentCategories, error: lookupError } = await supabase.from('categories').select('id,name').eq('store_id', store.id);
  if (lookupError) throw new Error(lookupError.message);
  const duplicate = (currentCategories || []).some((item) => String(item.id) !== String(existingId || '') && String(item.name || '').trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase());
  if (duplicate) throw new Error('Ya existe una categoría con ese nombre en tu catálogo.');
  const id = sanitizeId(existingId || makeId('cat'));
  const isPublic = store.published && store.status === 'active';
  const row = { id, store_id: store.id, owner_uid: store.ownerUid, is_public: isPublic, name: cleanName, sort_order: sortOrder };
  const previousName = (currentCategories || []).find((item) => String(item.id) === String(existingId || ''))?.name as string | undefined;
  const { error } = existingId
    ? await supabase.from('categories').update({name:row.name,sort_order:sortOrder,is_public:isPublic}).eq('id',id).eq('store_id',store.id)
    : await supabase.from('categories').insert(row);
  if (error) throw new Error(error.message);
  if (existingId && previousName && previousName !== row.name) {
    const { error: productsError } = await supabase.from('products').update({ category: row.name }).eq('store_id', store.id).eq('category', previousName);
    if (productsError) throw new Error(productsError.message);
  }
  return { id, storeId:store.id, ownerUid:store.ownerUid, isPublic, name:row.name, sortOrder };
}

/**
 * Deletes one category of `store`. Products are never deleted: the ones that
 * used the category are moved to "Sin categoría" first (see categoryDeletion.ts).
 * Every statement is filtered by the store id, so another store's rows are
 * never touched; the access rules in the database still have the last word.
 */
export async function deleteCategoryRecord(store: StoreRecord, categoryId: string): Promise<CategoryDeletionResult> {
  const gateway: CategoryDeletionGateway = {
    async findCategory(storeId, id) {
      const { data, error } = await supabase.from('categories').select('*').eq('id', id).eq('store_id', storeId).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      let primaryCategoryId = (data as { primary_category_id?: string | null }).primary_category_id || null;
      if (primaryCategoryId) {
        // A mirrored category is protected only while the main store still has the original.
        const { data: primary, error: primaryError } = await supabase.from('categories').select('id').eq('id', primaryCategoryId).maybeSingle();
        if (primaryError) throw primaryError;
        if (!primary) primaryCategoryId = null;
      }
      return { id: String(data.id), storeId: String(data.store_id), name: String(data.name || ''), primaryCategoryId };
    },
    async listProducts(storeId) {
      const rows: Array<{ id: string; category: string }> = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('products').select('id,category').eq('store_id', storeId).order('id').range(from, from + 999);
        if (error) throw error;
        rows.push(...(data || []).map((row) => ({ id: String(row.id), category: String(row.category || '') })));
        if (!data || data.length < 1000) return rows;
      }
    },
    async setProductsCategory(storeId, productIds, category) {
      let updated = 0;
      for (let index = 0; index < productIds.length; index += 100) {
        const { data, error } = await supabase.from('products').update({ category }).eq('store_id', storeId).in('id', productIds.slice(index, index + 100)).select('id');
        if (error) throw error;
        updated += (data || []).length;
      }
      return updated;
    },
    async deleteCategory(storeId, id) {
      const { data, error } = await supabase.from('categories').delete().eq('id', id).eq('store_id', storeId).select('id');
      if (error) throw error;
      return (data || []).length;
    },
  };
  return deleteStoreCategory(gateway, store.id, categoryId);
}

export async function submitPublicOrder(store: StoreRecord, currency: CurrencyCode, cartItems: CartItem[], products: CatalogProduct[], customer: OrderCustomerDetails, customOrderId?: string): Promise<string> {
  const orderId = customOrderId ? sanitizeId(customOrderId) : makeId('ord');
  const trackingCode = crypto.randomUUID();
  const enriched = cartItems
    .map((item) => {
      const product = products.find((candidate) => candidate.id === item.productId);
      return product ? { ...item, product } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (!enriched.length) throw new Error('Tu bolsa no tiene artículos válidos.');
  if (enriched.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 999)) {
    throw new Error('La cantidad de un producto no es válida.');
  }

  // El servidor vuelve a consultar precios y existencias, bloquea las filas y
  // crea pedido, detalle y seguimiento dentro de una sola transacción SQL.
  const { error } = await supabase.rpc('submit_public_order_atomic', {
    p_store_id: store.id,
    p_order_id: orderId,
    p_tracking_code: trackingCode,
    p_currency: currency,
    p_customer: {
      name: customer.name,
      // Accept Nicaragua's local 8-digit WhatsApp number; the country prefix is added internally.
      phone: (() => { const digits = customer.phone.replace(/\D/g, ''); return digits.length === 8 ? `505${digits}` : customer.phone.trim(); })(),
      address: customer.address,
      paymentMethod: customer.paymentMethod,
      shippingMethod: customer.shippingMethod || '',
      notes: customer.notes,
    },
    p_items: enriched.map((item) => ({
      productId: item.product.id,
      quantity: item.quantity,
      variant: item.variant || 'Estándar',
      selectedExtras: item.selectedExtras || [],
    })),
  });

  if (error) throw new Error(error.message);
  if (Number.isFinite(customer.deliveryLatitude) && Number.isFinite(customer.deliveryLongitude)) {
    const { error: locationError } = await supabase.rpc('set_public_order_delivery_location', {
      p_order_id: orderId, p_tracking_code: trackingCode,
      p_latitude: customer.deliveryLatitude, p_longitude: customer.deliveryLongitude,
    });
    if (locationError) throw new Error('El pedido se guardó, pero no se pudo guardar la ubicación. Comparte tu dirección por WhatsApp para coordinar la entrega.');
  }
  if (customer.deliveryProvider === 'ober') {
    if (!Number.isFinite(customer.deliveryLatitude) || !Number.isFinite(customer.deliveryLongitude)) {
      throw new Error('Comparte tu ubicación GPS para solicitar OBER.');
    }
    const { error: preferenceError } = await supabase.rpc('set_public_order_delivery_preference', {
      p_order_id: orderId,
      p_tracking_code: trackingCode,
      p_delivery_preference: 'ober',
    });
    if (preferenceError) throw new Error('El pedido se guardó, pero no se pudo registrar la solicitud de OBER. Contacta al comercio antes de repetir el pedido.');
  }
  // The RPC's return value is not the public tracking token. The UUID
  // generated above is the exact token passed into the atomic insert and
  // subsequently used by location, preference, proof, and tracking APIs.
  return trackingCode;
}

export async function uploadOrderPaymentProof(
  file: File,
  storeId: string,
  orderId: string,
  trackingCode: string
): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const mimeByExtension: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    webp: 'image/webp', pdf: 'application/pdf',
  };
  const allowedMimeTypes = ['image/jpeg','image/png','image/webp','application/pdf'];
  // Android browsers sometimes report application/octet-stream or an empty
  // MIME type; trust only an allowed MIME, otherwise infer from the extension.
  const mime = allowedMimeTypes.includes(file.type) ? file.type : (mimeByExtension[extension] || '');
  if (!allowedMimeTypes.includes(mime)) {
    throw new Error('El comprobante debe ser JPG, PNG, WebP o PDF.');
  }
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('El comprobante debe pesar 5 MB o menos.');
  }
  const safeExtension = mime === 'application/pdf' ? 'pdf' : mime.split('/')[1];
  const path = `${storeId}/${orderId}/${makeId('proof')}.${safeExtension}`;
  const { error: uploadError } = await supabase.storage.from('order-payment-proofs').upload(path, file, {
    contentType: mime, cacheControl: '0', upsert: false,
  });
  if (uploadError) throw new Error(uploadError.message || 'No se pudo subir el comprobante.');
  const { error } = await supabase.rpc('attach_public_order_payment_proof', {
    p_order_id: orderId, p_tracking_code: trackingCode, p_storage_path: path,
  });
  if (error) throw new Error(error.message);
  // Share only a compact WhatsShop URL. The tracking UUID is validated by
  // the server-side proof endpoint before it creates a short-lived Storage URL.
  return `${window.location.origin}/comprobante/${encodeURIComponent(orderId)}?token=${encodeURIComponent(trackingCode)}`;
}

export async function getOrderPaymentProofUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('order-payment-proofs').createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error(error?.message || 'No se pudo abrir el comprobante.');
  return data.signedUrl;
}

export async function updateOrderPaymentStatusRecord(
  orderId: string,
  paymentStatus: 'verified' | 'rejected'
): Promise<void> {
  const { data, error } = await supabase
    .from('orders')
    .update({ payment_status: paymentStatus, updated_at: new Date().toISOString() })
    .eq('id', sanitizeId(orderId))
    .eq('payment_status', 'submitted')
    .select('id,delivery_preference,status')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo actualizar el comprobante. Verifica que el pedido pertenezca a tu tienda y siga pendiente de revisión.');
  if (paymentStatus === 'verified' && data.delivery_preference === 'ober' && data.status === 'confirmed') {
    try { await requestOberDelivery(orderId); }
    catch (dispatchError) { throw new Error('El pago quedó verificado, pero OBER no pudo recibir el despacho. Reintenta el envío desde el pedido o contacta soporte: ' + (dispatchError instanceof Error ? dispatchError.message : 'Error desconocido')); }
  }
}

export async function recordProductConsultation(store: StoreRecord, product: CatalogProduct, source: 'view' | 'whatsapp'): Promise<void> {
  const { error } = await supabase.from('consultations').insert({
    id: makeId('con'), store_id: store.parentStoreId || store.id, owner_uid: store.ownerUid,
    product_id: sanitizeId(product.id), product_name: product.name.slice(0,120), source,
  });
  if (error) console.warn('Consultation analytics unavailable:', error.message);
}

export async function getStoreOrdersAndAnalytics(storeId: string, _ownerUid: string, _isPlatformAdmin = false): Promise<{orders:OrderRecord[];orderItems:OrderItemRecord[];consultations:ConsultationRecord[]}> {
  // The database RLS policies are authoritative: owners and delegated team
  // members can only see rows permitted for this store and their assigned role.
  const [orders, items, consultations, tracking] = await Promise.all([
    supabase.from('orders').select('*').eq('store_id',storeId).order('created_at',{ascending:false}),
    supabase.from('order_items').select('*').eq('store_id',storeId),
    supabase.from('consultations').select('*').eq('store_id',storeId).order('created_at',{ascending:false}),
    supabase.from('order_tracking').select('order_id,tracking_code').eq('store_id',storeId),
  ]);
  for (const result of [orders,items,consultations,tracking]) if (result.error) throw new Error(result.error.message);
  const trackingCodes = new Map((tracking.data || []).map(row => [String(row.order_id), String(row.tracking_code)]));
  return {
    // Public tracking links must use the unguessable tracking UUID, not the
    // internal order ID. Attach it to each dashboard order in the same read.
    orders:(orders.data||[]).map(row=>({ ...fromSupabaseRow<OrderRecord>(row), trackingCode: trackingCodes.get(String(row.id)) })),
    orderItems:(items.data||[]).map(row=>fromSupabaseRow<OrderItemRecord>(row)),
    consultations:(consultations.data||[]).map(row=>fromSupabaseRow<ConsultationRecord>(row)),
  };
}

export async function issueAgentOrderActionToken(orderId: string): Promise<string> {
  const { data, error } = await supabase.rpc('issue_agent_order_action_token', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  if (typeof data !== 'string' || data.length < 40) throw new Error('No se pudo crear el enlace privado del agente.');
  return data;
}

export async function issueOwnerOrderActionToken(orderId: string): Promise<string> {
  const { data, error } = await supabase.rpc('issue_owner_order_action_token', { p_order_id: orderId });
  if (error) throw new Error(error.message);
  if (typeof data !== 'string' || data.length < 40) throw new Error('No se pudo crear el enlace privado del propietario.');
  return data;
}

export async function updateOrderStatusByOwnerToken(orderId: string, token: string, status: OrderStatus, shippingNote = ''): Promise<{ customerName: string; customerPhone: string; storeName: string; status: OrderStatus; shippingNote: string }> {
  const { data, error } = await supabase.rpc('update_order_status_by_owner_token', {
    p_order_id: orderId, p_token: token, p_status: status, p_shipping_note: shippingNote.trim().slice(0, 240),
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo actualizar el pedido.');
  return { customerName: data.customer_name, customerPhone: data.customer_phone, storeName: data.store_name, status: data.status, shippingNote: data.shipping_note || '' };
}

export async function updateOrderStatusByAgentToken(
  orderId: string,
  token: string,
  status: OrderStatus,
  shippingNote = ''
): Promise<{ customerName: string; customerPhone: string; storeName: string; status: OrderStatus; shippingNote: string }> {
  const { data, error } = await supabase.rpc('update_order_status_by_agent_token', {
    p_order_id: orderId,
    p_token: token,
    p_status: status,
    p_shipping_note: shippingNote.trim().slice(0, 240),
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo actualizar el pedido.');
  return {
    customerName: data.customer_name,
    customerPhone: data.customer_phone,
    storeName: data.store_name,
    status: data.status,
    shippingNote: data.shipping_note || '',
  };
}

export async function updateOrderItemStatusRecord(itemId: string, status: OrderStatus): Promise<void> {
  const allowedStatuses: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'shipped', 'completed', 'cancelled'];
  if (!allowedStatuses.includes(status)) throw new Error('El estado seleccionado no es válido.');

  const { data, error } = await supabase
    .from('order_items')
    .update({
      status,
      status_updated_at: new Date().toISOString(),
    })
    .eq('id', sanitizeId(itemId))
    .select('id')
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo actualizar el estado del artículo. Verifica que pertenezca a tu tienda y vuelve a intentarlo.');
}

export async function requestOberDelivery(orderId: string): Promise<{
  delivery_id: string;
  status: string;
  fee_minor?: number;
  currency?: string;
}> {
  const { data, error } = await supabase.functions.invoke('request-ober-delivery', {
    body: { order_id: sanitizeId(orderId) },
  });
  if (error) {
    let message = error.message || 'No se pudo solicitar el delivery a OBER.';
    // FunctionsHttpError carries the server response body in context. Show the
    // real validation/dispatch reason instead of the generic non-2xx message.
    try {
      const response = (error as { context?: Response }).context;
      if (response && typeof response.json === 'function') {
        const payload = await response.clone().json() as { error?: string };
        if (payload?.error) message = payload.error;
      }
    } catch {
      // Keep the SDK message when the response body is unavailable.
    }
    throw new Error(message);
  }
  if (!data?.delivery_id) throw new Error(data?.error || 'OBER no devolvió una referencia de entrega válida.');
  return data as { delivery_id: string; status: string; fee_minor?: number; currency?: string };
}

export async function updateOrderStatusRecord(orderId: string, status: OrderStatus, shippingNote = ''): Promise<{ customerName: string; customerPhone: string }> {
  const cleanId = sanitizeId(orderId);
  const cleanNote = shippingNote.trim().slice(0,240);
  // Completed orders are terminal. The conditional update prevents a stale
  // dashboard or a reopened voucher from rolling a delivered order backwards.
  let update = supabase
    .from('orders')
    .update({ status, shipping_note: cleanNote, updated_at: new Date().toISOString() })
    .eq('id', cleanId);
  if (status !== 'completed') update = update.neq('status', 'completed');
  const { data, error } = await update
    .select('id,customer_name,customer_phone,delivery_preference,payment_status')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) {
    const { data: current } = await supabase.from('orders').select('status').eq('id', cleanId).maybeSingle();
    if (current?.status === 'completed') throw new Error('Este pedido ya está FINALIZADO y no se puede reabrir ni volver a despachar.');
    throw new Error('No se pudo actualizar el pedido. Verifica que la tienda sea tuya y vuelve a intentarlo.');
  }
  if (status === 'confirmed' && data.delivery_preference === 'ober' && ['verified', 'not_required'].includes(String(data.payment_status))) {
    try { await requestOberDelivery(cleanId); }
    catch (dispatchError) { throw new Error('El pedido quedó confirmado, pero OBER no pudo recibir el despacho. Reintenta el envío desde el pedido o contacta soporte: ' + (dispatchError instanceof Error ? dispatchError.message : 'Error desconocido')); }
  }
  return { customerName: data.customer_name, customerPhone: data.customer_phone };
}

export function subscribeOrderTracking(orderId:string,storeSlug:string,onData:(tracking:OrderTrackingRecord|null)=>void,onError?:(err:Error)=>void):()=>void {
 const id=orderId.trim();const slug=storeSlug.trim().toLowerCase();
 const isOrderId=/^ord-[a-z0-9-]{8,80}$/i.test(id);
 const isTrackingUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
 if((!isOrderId&&!isTrackingUuid)||!slug){onData(null);return ()=>{};}
 let active=true;
 const load=async()=>{
   const {data,error}=await supabase.rpc('get_public_order_tracking_by_id',{p_order_id:id,p_store_slug:slug});
   if(!active)return;
   if(error){onError?.(new Error(error.message));return;}
   const row=Array.isArray(data)?data[0]:data;
   if(!row){onData(null);return;}
   const record={...fromSupabaseRow<OrderTrackingRecord>(row),id:String(row.id||'')};
   let resolvedStoreId=record.storeId;
   if(!resolvedStoreId){
     const {data:storeRow}=await supabase.from('stores').select('id')
       .eq('slug',slug).eq('status','active').eq('published',true).maybeSingle();
     resolvedStoreId=storeRow?.id?String(storeRow.id):'';
   }
   // Preserve the resolved store ID on the tracking record. The customer
   // handoff to Ober requires both tracking_code and store_id.
   if(resolvedStoreId) record.storeId=resolvedStoreId;
   if(record.trackingCode&&resolvedStoreId){
     const {data:deliveryResult}=await supabase.functions.invoke('get-ober-order-tracking',{
       body:{tracking_code:record.trackingCode,store_id:resolvedStoreId},
     });
     if(!active)return;
     record.oberDelivery=deliveryResult?.delivery??null;
   }
   onData(record);
 };
 void load();
 const channel=supabase.channel('order-tracking-'+slug+'-'+id);
 const changes={event:'*' as const,schema:'public',table:'order_tracking' as const,...(isOrderId?{filter:'order_id=eq.'+id}:{})};
 channel.on('postgres_changes',changes,()=>void load()).subscribe();
 const refreshTimer=window.setInterval(()=>void load(),5000);
 return ()=>{active=false;window.clearInterval(refreshTimer);void supabase.removeChannel(channel);};
}

export function subscribeStoreOrders(
 storeId:string,
 ownerUid:string,
 onData:(data:{orders:OrderRecord[];orderItems:OrderItemRecord[];consultations:ConsultationRecord[]})=>void,
 isPlatformAdmin = false
):()=>void {
 let active=true;
 const refresh=async()=>{
   try {
     const data=await getStoreOrdersAndAnalytics(storeId,ownerUid,isPlatformAdmin);
     if(active)onData(data);
   } catch(error) {
     console.warn('No se pudieron sincronizar los pedidos en tiempo real:',error);
   }
 };
 const channel=supabase.channel('store-orders-'+storeId)
   .on('postgres_changes',{event:'*',schema:'public',table:'orders',filter:'store_id=eq.'+storeId},()=>void refresh())
   .on('postgres_changes',{event:'*',schema:'public',table:'order_items',filter:'store_id=eq.'+storeId},()=>void refresh())
   .subscribe();
 return ()=>{active=false;void supabase.removeChannel(channel);};
}

export async function getAllPlatformOrdersForAdmin(): Promise<{orders:OrderRecord[];orderItems:OrderItemRecord[]}> {
  const [orders,items] = await Promise.all([
    supabase.from('orders').select('*').order('created_at',{ascending:false}),
    supabase.from('order_items').select('*'),
  ]);
  if (orders.error) throw new Error(orders.error.message);
  if (items.error) throw new Error(items.error.message);
  return {orders:(orders.data||[]).map(row=>fromSupabaseRow<OrderRecord>(row)),orderItems:(items.data||[]).map(row=>fromSupabaseRow<OrderItemRecord>(row))};
}

export async function getPlatformSettings(): Promise<PlatformSettingsRecord> {
  const { data, error } = await supabase.from('platform_settings').select('*').eq('id','plans').maybeSingle();
  if (error || !data) return DEFAULT_PLATFORM_PLANS;
  const saved = fromSupabaseRow<PlatformSettingsRecord>(data);
  const defaults = DEFAULT_PLATFORM_PLANS;
  const savedPlans = saved.subscriptionPlans || [];
  const mergedPlans = savedPlans.map((plan) => {
    const fallback = (defaults.subscriptionPlans || []).find((item) => item.id === plan.id);
    if (!fallback) return plan;
    const legacyFeatures = (plan.features || []).filter((feature) =>
      !feature.toLowerCase().includes('pos incluido como beneficio de la membresía')
    );
    return {
      ...fallback,
      ...plan,
      maxCatalogProducts: plan.maxCatalogProducts ?? fallback.maxCatalogProducts,
      tools: { ...(fallback.tools || {}), ...(plan.tools || {}) },
      features: Array.from(new Set([...legacyFeatures, ...(fallback.features || [])])),
    };
  });
  // Introduce the new multistore option without deleting or reordering any
  // existing administrator-configured plans.
  const missingMultistore = (defaults.subscriptionPlans || []).find((item) => item.id === 'multistore');
  if (missingMultistore && !mergedPlans.some((item) => item.id === 'multistore')) mergedPlans.push(missingMultistore);
  return {
    ...defaults,
    ...saved,
    subscriptionPlans: mergedPlans.length ? mergedPlans : defaults.subscriptionPlans,
    productCapacityAddons: saved.productCapacityAddons?.length ? saved.productCapacityAddons : defaults.productCapacityAddons,
    toolAddons: saved.toolAddons?.length ? saved.toolAddons : defaults.toolAddons,
  };
}

export async function savePlatformSettings(settings: Omit<PlatformSettingsRecord,'id'|'updatedAt'>): Promise<void> {
  const { error } = await supabase.from('platform_settings').upsert({ id:'plans', ...{
    free_max_products: settings.freeMaxProducts, free_max_storage_mb: settings.freeMaxStorageMb,
    pro_max_products: settings.proMaxProducts, pro_max_storage_mb: settings.proMaxStorageMb,
    business_max_products: settings.businessMaxProducts, business_max_storage_mb: settings.businessMaxStorageMb,
    enterprise_max_products: settings.enterpriseMaxProducts ?? 5000,
    enterprise_max_storage_mb: settings.enterpriseMaxStorageMb ?? 2048,
    subscription_plans: settings.subscriptionPlans ?? DEFAULT_PLATFORM_PLANS.subscriptionPlans,
    product_capacity_addons: settings.productCapacityAddons ?? DEFAULT_PLATFORM_PLANS.productCapacityAddons,
    tool_addons: settings.toolAddons ?? DEFAULT_PLATFORM_PLANS.toolAddons,
    payment_methods: settings.paymentMethods ?? DEFAULT_PLATFORM_PLANS.paymentMethods,
    advertising_pricing: settings.advertisingPricing ?? DEFAULT_PLATFORM_PLANS.advertisingPricing,
  }});
  if (error) throw new Error(error.message);
  await logSensitiveAction('UPDATE_PLATFORM_PLANS_AND_PAYMENTS','platform_settings','plans','Límites, precios, duraciones y métodos de pago actualizados');
}

export async function getSubscriptionConfiguration(): Promise<{ subscriptionPlans: SubscriptionPlanConfig[]; paymentMethods: PaymentMethodConfig[]; productCapacityAddons: ProductCapacityAddonConfig[]; toolAddons: ToolAddonConfig[] }> {
  const settings = await getPlatformSettings();
  return {
    subscriptionPlans: settings.subscriptionPlans || DEFAULT_PLATFORM_PLANS.subscriptionPlans || [],
    paymentMethods: settings.paymentMethods || DEFAULT_PLATFORM_PLANS.paymentMethods || [],
    productCapacityAddons: settings.productCapacityAddons || DEFAULT_PLATFORM_PLANS.productCapacityAddons || [],
    toolAddons: settings.toolAddons || DEFAULT_PLATFORM_PLANS.toolAddons || [],
  };
}
export async function requestStoreCatalogAddonPayment(
  profile: UserProfile, store: StoreRecord, addonType: 'products' | 'tool', addonId: string,
  receiptImageUrl: string, referenceNumber: string, paymentMethod: PaymentMethodConfig
): Promise<PaymentRequestRecord> {
  if (store.ownerUid !== profile.uid) throw new Error('No tienes permiso para comprar complementos para esta tienda.');
  if (!receiptImageUrl.trim()) throw new Error('Adjunta el comprobante de pago.');
  if (!paymentMethod.enabled || !paymentMethod.subscriptions) throw new Error('El método de pago no acepta complementos.');
  const { data, error } = await supabase.rpc('submit_store_catalog_addon_payment', {
    p_store_id: store.id, p_addon_type: addonType, p_addon_id: addonId,
    p_receipt_image_url: receiptImageUrl.trim().slice(0, 1000),
    p_reference_number: referenceNumber.trim().slice(0, 120), p_payment_method_id: paymentMethod.id,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se recibió confirmación de la solicitud del complemento.');
  await logSensitiveAction('SUBMIT_CATALOG_ADDON_PAYMENT','payment_request',String(data.id),
    'Solicitud de complemento ' + addonId + ' para tienda ' + store.slug + '; pendiente de aprobación.');
  return fromSupabaseRow<PaymentRequestRecord>(data);
}

export async function requestSubscriptionUpgrade(profile: UserProfile, store: StoreRecord, option: SubscriptionPlanConfig, receiptImageUrl: string, referenceNumber: string, paymentMethod: PaymentMethodConfig, annualBilling = false, documents?: { documentType: 'identity' | 'business_registration'; storagePath: string }[]): Promise<PaymentRequestRecord> {
  if (store.ownerUid !== profile.uid) throw new Error('No tienes permiso para cambiar la membresía de esta tienda.');
  const planOrder: UserPlanId[] = ['free', 'pro', 'business', 'enterprise'];
  if (planOrder.indexOf(option.plan) < planOrder.indexOf(store.plan)) throw new Error('Selecciona el plan actual o uno superior.');
  if (!option.enabled || option.durationMonths !== 1 || option.priceUsd <= 0) throw new Error('Esta opción de membresía no está disponible.');
  if (!paymentMethod.enabled || !paymentMethod.subscriptions) throw new Error('El método de pago seleccionado no acepta membresías.');
  if (!receiptImageUrl.trim()) throw new Error('Adjunta el comprobante de pago para continuar.');
  if (annualBilling && (!documents || documents.length !== 2 || !documents.some((d) => d.documentType === 'identity' && d.storagePath) || !documents.some((d) => d.documentType === 'business_registration' && d.storagePath))) {
    throw new Error('La membresía anual requiere cédula y RUC o registro comercial.');
  }
  const durationMonths = annualBilling ? 12 : 1;
  const { data, error } = await supabase.rpc('submit_membership_payment_with_promotions', {
    p_store_id: store.id,
    p_subscription_plan_id: option.id,
    p_receipt_image_url: receiptImageUrl.trim().slice(0, 1000),
    p_reference_number: referenceNumber.trim().slice(0, 120),
    p_payment_method_id: paymentMethod.id,
    p_duration_months: durationMonths,
    p_documents: annualBilling ? documents?.map((document) => ({ document_type: document.documentType, storage_path: document.storagePath })) : [],
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error('No se recibió la confirmación de la solicitud de membresía.');
  await logSensitiveAction(
    annualBilling ? 'SUBMIT_ANNUAL_SUBSCRIPTION_WITH_DOCUMENTS' : 'SUBMIT_SUBSCRIPTION_PAYMENT',
    'payment_request',
    String(row.id),
    'Solicitud de membresía ' + option.label + ' (' + option.plan + ') por ' + String(row.amount_usd) + ' USD durante ' + String(durationMonths) + ' meses para tienda ' + store.slug + '; promociones aplicadas por el servidor y pendiente de aprobación.'
  );
  return fromSupabaseRow<PaymentRequestRecord>(row);
}

export type StoreMembershipChangeSource = 'store' | 'payment_request';

export function subscribeStoreMembership(
  storeId: string,
  onChange: (source: StoreMembershipChangeSource) => void
): () => void {
  let active = true;
  const channel = supabase.channel('store-membership-' + storeId)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: 'id=eq.' + storeId }, () => {
      if (active) onChange('store');
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_requests', filter: 'store_id=eq.' + storeId }, () => {
      if (active) onChange('payment_request');
    })
    .subscribe();
  return () => {
    active = false;
    void supabase.removeChannel(channel);
  };
}

export async function getPlatformAdminOverview(): Promise<{
  profiles: UserProfile[]; stores: StoreRecord[]; logs: ActivityLogRecord[]; plans: PlatformSettingsRecord;
}> {
  const [profiles,stores,logs,plans]=await Promise.all([
    supabase.from('profiles').select('*').order('created_at',{ascending:false}),
    supabase.from('stores').select('*').order('created_at',{ascending:false}),
    supabase.from('activity_logs').select('*').order('created_at',{ascending:false}).limit(60),
    getPlatformSettings(),
  ]);
  for(const result of [profiles,stores,logs])if(result.error)throw new Error(result.error.message);
  return {
    profiles:(profiles.data||[]).map(row=>fromSupabaseRow<UserProfile>(row)),
    stores:(stores.data||[]).map(row=>fromSupabaseRow<StoreRecord>(row)),
    logs:(logs.data||[]).map(row=>fromSupabaseRow<ActivityLogRecord>(row)),
    plans,
  };
}

export async function adminToggleProfileStatus(profile:UserProfile,nextStatus:AccountStatus,nextPlan:UserPlanId):Promise<void>{
  const {data,error}=await supabase.from('profiles').update({status:nextStatus,plan:nextPlan}).eq('uid',profile.uid).select('uid').maybeSingle();
  if(error)throw new Error(error.message);
  if(!data)throw new Error('No se encontró el usuario o no tienes permisos para modificarlo.');
  await logSensitiveAction(nextStatus==='suspended'?'SUSPEND_USER':'UPDATE_USER','profile',profile.uid,
    `Usuario ${profile.email} actualizado a estado=${nextStatus}, plan=${nextPlan}`);
}

export async function adminToggleStoreStatus(store:StoreRecord,nextStatus:StoreStatus,nextPlan:UserPlanId,suspensionMessage=''):Promise<void>{
  const isSuspending = nextStatus === 'suspended';
  const isReactivating = nextStatus === 'active';
  const {data,error}=await supabase.from('stores').update({
    status:nextStatus, plan:nextPlan,
    ...(isSuspending
      ? { published:false, suspension_message:suspensionMessage.trim().slice(0,1000) }
      : isReactivating
        ? { published:true, suspension_message:null }
        : {}),
  }).eq('id',store.id).select('id').maybeSingle();
  if(error)throw new Error(error.message);
  if(!data)throw new Error('No se encontró la tienda o no tienes permisos para modificarla.');

  // Public visibility must be restored together with the store status. Otherwise
  // the dashboard says "active" while the public catalog remains hidden.
  const shouldBePublic = isReactivating;
  const {error:settingsError}=await supabase.from('store_settings')
    .update({is_public:shouldBePublic}).eq('store_id',store.id);
  if(settingsError)throw new Error(settingsError.message);

  const [categories,products]=await Promise.all([
    supabase.from('categories').update({is_public:shouldBePublic}).eq('store_id',store.id),
    supabase.from('products').update({is_public:shouldBePublic}).eq('store_id',store.id),
  ]);
  if(categories.error)throw new Error(categories.error.message);
  if(products.error)throw new Error(products.error.message);

  await logSensitiveAction(isSuspending?'SUSPEND_STORE':'UPDATE_STORE','store',store.id,
    `Tienda ${store.slug} actualizada a estado=${nextStatus}, plan=${nextPlan}${isSuspending ? `; mensaje al propietario: ${suspensionMessage.trim().slice(0,1000) || 'Sin mensaje adicional'}` : isReactivating ? '; publicación, configuración, categorías y productos restaurados' : ''}`);
}

export async function updateStoreCategory(store: StoreRecord, storeCategory: string): Promise<void> {
  if (!isStoreCategory(storeCategory)) throw new Error('Selecciona una categoría de comercio válida.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || !sessionData.session?.user) throw new Error('Inicia sesión para cambiar la categoría del comercio.');
  const currentUserId = sessionData.session.user.id;
  let isPlatformAdmin = false;
  if (currentUserId !== store.ownerUid) {
    const { data: adminResult, error: adminError } = await supabase.rpc('is_platform_admin');
    isPlatformAdmin = !adminError && adminResult === true;
  }
  if (currentUserId !== store.ownerUid && !isPlatformAdmin) {
    throw new Error('No tienes permiso para cambiar la categoría de este comercio.');
  }
  const { data, error } = await supabase.from('stores')
    .update({ store_category: storeCategory, updated_at: new Date().toISOString() })
    .eq('id', store.id)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo cambiar la categoría. Verifica tus permisos.');
  await logSensitiveAction(
    'UPDATE_STORE_CATEGORY',
    'store',
    store.id,
    `Categoría de /tienda/${store.slug} cambiada a ${storeCategory}.`
  );
}

export async function adminUpdateStoreCategory(store: StoreRecord, storeCategory: string): Promise<void> {
  return updateStoreCategory(store, storeCategory);
}

export async function adminCreateStoreForUser(
  profile: UserProfile,
  storeName: string,
  slug: string,
  storeCategory: string,
  plan: UserPlanId,
  durationMonths: number
): Promise<{ id: string; slug: string; expiresAt: string }> {
  if (!isStoreCategory(storeCategory)) throw new Error('Selecciona una categoría comercial válida.');
  const cleanName = storeName.trim();
  const cleanSlug = slugifyStoreName(slug);
  if (cleanName.length < 2 || cleanName.length > 80) throw new Error('El nombre de la tienda debe tener entre 2 y 80 caracteres.');
  if (!/^[a-z0-9-]{3,60}$/.test(cleanSlug)) throw new Error('El enlace de la tienda no es válido.');
  if (!['free', 'pro', 'business', 'enterprise'].includes(plan)) throw new Error('Selecciona un plan de membresía válido.');
  if (![1, 3, 6, 12].includes(durationMonths)) throw new Error('La duración debe ser de 1, 3, 6 o 12 meses.');
  const { data, error } = await supabase.rpc('admin_create_store_with_membership', {
    p_owner_uid: profile.uid,
    p_store_name: cleanName,
    p_slug: cleanSlug,
    p_store_category: storeCategory,
    p_plan: plan,
    p_duration_months: durationMonths,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.store_id || !row?.store_slug || !row?.expires_at) throw new Error('La base de datos no confirmó la creación de la tienda y su membresía.');
  await logSensitiveAction('ADMIN_CREATE_STORE_WITH_MEMBERSHIP', 'store', row.store_id,
    `Tienda /tienda/${row.store_slug} creada para ${profile.email}; plan=${plan}; duración=${durationMonths} meses; categoría=${storeCategory}; vence=${row.expires_at}.`);
  return { id: row.store_id, slug: row.store_slug, expiresAt: row.expires_at };
}


export async function adminToggleStoreVisibility(store:StoreRecord,makePublic:boolean):Promise<void>{
  if(store.status!=='active' && makePublic) throw new Error('No se puede publicar una tienda suspendida o pendiente de aprobación.');
  const {data,error}=await supabase.from('stores').update({published:makePublic}).eq('id',store.id).eq('status','active').select('id').maybeSingle();
  if(error)throw new Error(error.message);
  if(!data)throw new Error('No se encontró la tienda activa o no tienes permisos para cambiar su visibilidad.');
  const {error:settingsError}=await supabase.from('store_settings').update({is_public:makePublic}).eq('store_id',store.id);
  if(settingsError)throw new Error(settingsError.message);
  const {error:categoryError}=await supabase.from('categories').update({is_public:makePublic}).eq('store_id',store.id);
  if(categoryError)throw new Error(categoryError.message);
  // Enabling a store must preserve each product's own publication state.
  // Disabling a store hides all products but never deletes inventory.
  if(!makePublic){
    const {error:productError}=await supabase.from('products').update({is_public:false}).eq('store_id',store.id);
    if(productError)throw new Error(productError.message);
  }
  await logSensitiveAction(makePublic?'PUBLISH_STORE':'UNPUBLISH_STORE','store',store.id,
    `Visibilidad pública de la tienda ${store.slug}: ${makePublic?'activada':'desactivada'} por el administrador.`);
}

export async function getUserPaymentRequests(uid:string,storeId?:string):Promise<PaymentRequestRecord[]>{
  let request=supabase.from('payment_requests').select('*').eq('uid',uid);
  if(storeId)request=request.eq('store_id',storeId);
  const {data,error}=await request.order('created_at',{ascending:false});
  if(error)throw new Error(error.message);
  return (data||[]).map(row=>fromSupabaseRow<PaymentRequestRecord>(row));
}

export type StoreVerificationDocumentType = 'identity' | 'business_registration' | 'additional';

export interface StoreVerificationDocumentRecord {
  id: string;
  storeId: string;
  ownerUid: string;
  documentType: StoreVerificationDocumentType;
  storagePath: string;
  status: 'pending' | 'approved' | 'rejected';
  adminNote: string;
  signedUrl?: string;
  createdAt?: unknown;
}

export async function uploadStoreVerificationDocument(file: File): Promise<string> {
  if (file.size <= 0) throw new Error('El archivo está vacío. Selecciona otra imagen.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Cada documento debe pesar 8 MB o menos.');
  // Android/iOS pickers can return an empty or generic MIME type for valid images.
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const mimeByExtension: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' };
  const declaredMime = file.type.toLowerCase();
  const normalizedMime = declaredMime === 'image/jpg' ? 'image/jpeg' : declaredMime;
  const mime = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(normalizedMime) ? normalizedMime : mimeByExtension[extension];
  if (!mime) throw new Error('No se reconoce el formato. Selecciona una imagen JPG, PNG o WebP, o un PDF.');
  // Use the browser-persisted Supabase session first. getUser() makes an
  // extra Auth network request that can fail on mobile after returning from
  // Android/iOS file pickers even while the local session is still valid.
  let { data: authData, error: authError } = await supabase.auth.getSession();
  if (!authData.session?.user) {
    const refreshed = await supabase.auth.refreshSession();
    authData = refreshed.data;
    authError = refreshed.error;
  }
  const authenticatedUser = authData.session?.user;
  if (authError || !authenticatedUser) throw new Error('No se pudo recuperar tu sesión. Vuelve a iniciar sesión y conserva esta solicitud para adjuntar el documento.');
  const normalizedFile = file.type === mime ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified });
  const storagePath = `${authenticatedUser.id}/${makeId('verification') }.${mime === 'application/pdf' ? 'pdf' : mime.split('/')[1]}`;
  const { error } = await supabase.storage.from('store-verification-documents').upload(storagePath, normalizedFile, { contentType: mime, cacheControl: '0', upsert: false });
  if (error) throw new Error(`No se pudo guardar el documento (${error.message}). Verifica tu conexión e inténtalo de nuevo.`);
  return storagePath;
}

export async function getStoreVerificationDocumentsForAdmin(storeId: string): Promise<StoreVerificationDocumentRecord[]> {
  const { data, error } = await supabase.from('store_verification_documents').select('*').eq('store_id', storeId).order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  const latestByType = new Map<string, NonNullable<typeof data>[number]>();
  for (const row of data || []) latestByType.set(row.document_type, row);
  return Promise.all([...latestByType.values()].map(async (row) => {
    const { data: signed, error: signedError } = await supabase.storage.from('store-verification-documents').createSignedUrl(row.storage_path, 300);
    return {
      id: row.id,
      storeId: row.store_id,
      ownerUid: row.owner_uid,
      documentType: row.document_type,
      storagePath: row.storage_path,
      status: row.status,
      adminNote: row.admin_note || '',
      createdAt: row.created_at,
      signedUrl: signedError ? undefined : signed?.signedUrl,
    } as StoreVerificationDocumentRecord;
  }));
}

export async function setStoreVerificationDocumentStatus(
  documentId: string,
  status: 'approved' | 'rejected',
  adminNote = ''
): Promise<void> {
  const { data, error } = await supabase.from('store_verification_documents')
    .update({ status, admin_note: adminNote.trim().slice(0, 240), updated_at: new Date().toISOString() })
    .eq('id', documentId).select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se pudo actualizar el documento. Verifica tus permisos.');
}

export async function submitStoreVerificationRequest(
  profile: UserProfile,
  store: StoreRecord,
  durationMonths: 1 | 12,
  receiptImageUrl: string,
  referenceNumber: string,
  documents: Array<{ documentType: 'identity' | 'business_registration'; storagePath: string }>,
  paymentMethod?: PaymentMethodConfig
): Promise<PaymentRequestRecord> {
  if (store.ownerUid !== profile.uid) throw new Error('No tienes permiso para solicitar la verificación de esta tienda.');
  if (!paymentMethod?.id || !paymentMethod.enabled || !paymentMethod.verification) {
    throw new Error('Selecciona un método de pago activo para la verificación azul.');
  }
  if (durationMonths !== 1 && durationMonths !== 12) throw new Error('Selecciona una duración válida para la verificación.');
  if (!receiptImageUrl.trim()) throw new Error('Debes adjuntar el comprobante de pago.');
  if (documents.length !== 2
    || !documents.some((doc) => doc.documentType === 'identity')
    || !documents.some((doc) => doc.documentType === 'business_registration')) {
    throw new Error('Adjunta la identificación y el registro comercial para continuar.');
  }
  if (documents.some((doc) => !doc.storagePath.startsWith(`${profile.uid}/`))) {
    throw new Error('Uno de los documentos no pertenece a esta cuenta. Vuelve a cargarlo.');
  }

  // One database transaction creates both document records and the payment request.
  // If any validation fails, the database rolls back the entire submission.
  const { data, error } = await supabase.rpc('submit_store_verification_request', {
    p_store_id: store.id,
    p_duration_months: durationMonths,
    p_receipt_image_url: receiptImageUrl.trim(),
    p_reference_number: referenceNumber.trim().slice(0, 120),
    p_payment_method_id: paymentMethod.id,
    p_payment_method_name: paymentMethod.name,
    p_payment_method_details: paymentMethod.details || '',
    p_payment_checkout_url: paymentMethod.checkoutUrl || '',
    p_owner_name: profile.ownerName,
    p_owner_email: profile.email,
    p_whatsapp_number: store.whatsappNumber,
    p_documents: documents.map((doc) => ({
      document_type: doc.documentType,
      storage_path: doc.storagePath,
    })),
  }).single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('No se recibió confirmación del servidor. Actualiza la lista de solicitudes antes de volver a enviar.');
  const paymentRequest = data as Record<string, unknown>;
  await logSensitiveAction(
    'SUBMIT_VERIFICATION_PAYMENT',
    'payment_request',
    String(paymentRequest.id),
    `Solicitud de insignia azul para /tienda/${store.slug}: ${durationMonths === 1 ? 8 : 84} USD por ${durationMonths} mes(es).`
  ).catch(() => {});
  return fromSupabaseRow<PaymentRequestRecord>(paymentRequest);
}

export async function submitResubmittedPaymentReceipt(
  _profile: UserProfile,
  _store: StoreRecord,
  _plan: UserPlanId,
  _receiptImageUrl: string,
  _referenceNumber: string
): Promise<PaymentRequestRecord> {
  throw new Error('Los pagos y comprobantes están desactivados. La creación de catálogos es gratuita.');
}

export async function getAllPaymentRequestsForAdmin():Promise<PaymentRequestRecord[]>{
  const {data,error}=await supabase.from('payment_requests').select('*').order('created_at',{ascending:false});
  if(error)throw new Error(error.message);
  const requests = await Promise.all((data||[]).map(async (row) => {
    const request = fromSupabaseRow<PaymentRequestRecord>(row);
    const privateProofPrefix = 'storage://promoter-store-payment-proofs/';
    if (!request.receiptImageUrl?.startsWith(privateProofPrefix)) return request;
    const path = request.receiptImageUrl.slice(privateProofPrefix.length);
    const { data: signed, error: signedError } = await supabase.storage
      .from('promoter-store-payment-proofs')
      .createSignedUrl(path, 10 * 60);
    return { ...request, receiptImageUrl: signedError ? '' : (signed?.signedUrl || '') };
  }));
  return requests.sort((a,b)=>{
    if(a.status==='pending'&&b.status!=='pending')return -1;
    if(b.status==='pending'&&a.status!=='pending')return 1;
    return String(b.id).localeCompare(String(a.id));
  });
}

export async function adminApprovePaymentRequest(req:PaymentRequestRecord):Promise<void>{
  const rpcName = req.requestType === 'catalog_addon' || req.requestType === 'tool_addon'
    ? 'admin_approve_catalog_addon_payment'
    : 'admin_approve_payment_request';
  const {error}=await supabase.rpc(rpcName,{p_request_id:req.id});
  if(error)throw new Error(error.message);
}


export async function adminRejectPaymentRequest(req:PaymentRequestRecord,reason:string):Promise<void>{
  const cleanReason=reason.trim().slice(0,240)||'Comprobante no verificado. Sube una imagen legible del depósito.';
  const {data,error}=await supabase.from('payment_requests').update({status:'rejected',admin_note:cleanReason})
    .eq('id',req.id).eq('status','pending').select('id').maybeSingle();
  if(error)throw new Error(error.message);
  if(!data)throw new Error('La solicitud ya fue procesada o no existe.');
  await logSensitiveAction('REJECT_PAYMENT','payment_request',req.id,
    `Comprobante rechazado para /tienda/${req.storeId}: ${cleanReason}`);
}


export interface OrderReviewProduct {
  productId: string;
  productName: string;
  imageUrl: string;
}

export interface OrderReviewContext {
  eligible: boolean;
  message?: string;
  storeId?: string;
  storeName?: string;
  products?: OrderReviewProduct[];
  alreadyReviewed?: boolean;
}

export interface PublicRatingSummary {
  average: number;
  count: number;
}

export async function getOrderReviewContext(trackingCode: string): Promise<OrderReviewContext> {
  const { data, error } = await supabase.rpc('get_order_review_context', {
    p_tracking_code: trackingCode.trim(),
  });
  if (error) throw new Error(error.message);
  return data as OrderReviewContext;
}

export async function submitOrderReviews(
  trackingCode: string,
  storeRating: number,
  storeComment: string,
  productRatings: Array<{ productId: string; rating: number; comment: string }>
): Promise<void> {
  const { error } = await supabase.rpc('submit_order_reviews', {
    p_tracking_code: trackingCode.trim(),
    p_store_rating: storeRating,
    p_store_comment: storeComment.trim().slice(0, 1000),
    p_product_ratings: productRatings.map((item) => ({
      productId: item.productId,
      rating: item.rating,
      comment: item.comment.trim().slice(0, 1000),
    })),
  });
  if (error) throw new Error(error.message);
}

export async function getPublicCatalogRatings(
  storeId: string,
  productIds: string[]
): Promise<{ store: PublicRatingSummary; products: Record<string, PublicRatingSummary> }> {
  const [storeResult, productResult] = await Promise.all([
    supabase.from('store_reviews_public').select('rating').eq('store_id', storeId),
    productIds.length
      ? supabase.from('product_reviews_public').select('product_id,rating').in('product_id', productIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (storeResult.error) throw new Error(storeResult.error.message);
  if (productResult.error) throw new Error(productResult.error.message);

  const summarize = (values: number[]): PublicRatingSummary => ({
    average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0,
    count: values.length,
  });

  const grouped: Record<string, number[]> = {};
  for (const row of productResult.data || []) {
    const id = String(row.product_id || '');
    if (!id) continue;
    (grouped[id] ||= []).push(Number(row.rating));
  }

  const products: Record<string, PublicRatingSummary> = {};
  for (const [id, values] of Object.entries(grouped)) products[id] = summarize(values);

  return {
    store: summarize((storeResult.data || []).map((row) => Number(row.rating))),
    products,
  };
}


export interface ManagedReview {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  productId?: string;
  productName?: string;
  response: string;
}

export async function getStoreReviewManagementData(
  storeId: string,
  products: CatalogProduct[]
): Promise<{ productReviews: ManagedReview[]; storeReviews: ManagedReview[] }> {
  const [productReviews, storeReviews, productResponses, storeResponses] = await Promise.all([
    supabase.from('product_reviews_public').select('id,product_id,rating,comment,created_at').eq('store_id', storeId).order('created_at', { ascending: false }),
    supabase.from('store_reviews_public').select('id,rating,comment,created_at').eq('store_id', storeId).order('created_at', { ascending: false }),
    supabase.from('product_review_responses_public').select('review_id,response').eq('store_id', storeId),
    supabase.from('store_review_responses_public').select('review_id,response').eq('store_id', storeId),
  ]);
  for (const result of [productReviews, storeReviews, productResponses, storeResponses]) {
    if (result.error) throw new Error(result.error.message);
  }
  const productResponseMap = new Map((productResponses.data || []).map((row) => [String(row.review_id), String(row.response)]));
  const storeResponseMap = new Map((storeResponses.data || []).map((row) => [String(row.review_id), String(row.response)]));
  return {
    productReviews: (productReviews.data || []).map((row) => ({
      id: String(row.id),
      productId: String(row.product_id),
      productName: products.find((product) => product.id === String(row.product_id))?.name || 'Producto',
      rating: Number(row.rating),
      comment: String(row.comment || ''),
      createdAt: String(row.created_at),
      response: productResponseMap.get(String(row.id)) || '',
    })),
    storeReviews: (storeReviews.data || []).map((row) => ({
      id: String(row.id),
      rating: Number(row.rating),
      comment: String(row.comment || ''),
      createdAt: String(row.created_at),
      response: storeResponseMap.get(String(row.id)) || '',
    })),
  };
}

export async function saveStoreReviewResponse(
  kind: 'product' | 'store',
  reviewId: string,
  storeId: string,
  response: string
): Promise<void> {
  const { error } = await supabase.rpc('save_review_response', {
    p_review_type: kind,
    p_review_id: reviewId,
    p_store_id: storeId,
    p_response: response.trim().slice(0, 1000),
  });
  if (error) throw new Error(error.message);
}
