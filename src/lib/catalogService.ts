import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_CATALOG_STATE } from '../data/defaultCatalog';
import type {
  AccountStatus,
  ActivityLogRecord,
  CartItem,
  CatalogConfig,
  CatalogProduct,
  CategoryRecord,
  ConsultationRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  OrderTrackingRecord,
  PaymentRequestRecord,
  PlatformSettingsRecord,
  ProductRecord,
  StoreRecord,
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
import { auth, db } from './firebase';
import { supabase } from './supabase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export const PLAN_CATALOG: Record<
  UserPlanId,
  {
    id: UserPlanId;
    name: string;
    priceUsd: number;
    maxImagesPerProduct: number;
    description: string;
    features: string[];
  }
> = {
  free: {
    id: 'free',
    name: 'Plan Inicial',
    priceUsd: 1,
    maxImagesPerProduct: 2,
    description: 'Ideal para emprender con tu primer catálogo y recibir pedidos por WhatsApp.',
    features: [
      'Hasta 25 productos',
      'Hasta 2 fotos por producto',
      '20 MB en fotografías optimizadas',
      'Enlace único /tienda/tu-marca',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Plan Pro',
    priceUsd: 5,
    maxImagesPerProduct: 3,
    description: 'Para comercios en crecimiento con mayor inventario y múltiples catálogos.',
    features: [
      'Hasta 250 productos',
      'Hasta 3 fotos por producto',
      '250 MB de almacenamiento',
      'Analítica de productos consultados',
    ],
  },
  business: {
    id: 'business',
    name: 'Plan Empresas',
    priceUsd: 10,
    maxImagesPerProduct: 5,
    description: 'Para distribuidoras y marcas con catálogos extensos y exportación Meta.',
    features: [
      'Hasta 2,000 productos',
      'Hasta 5 fotos por producto',
      '1 GB de almacenamiento',
      'Respaldos y exportación CSV Meta',
    ],
  },
};

export const DEFAULT_PLATFORM_PLANS: PlatformSettingsRecord = {
  id: 'plans',
  freeMaxProducts: 25,
  freeMaxStorageMb: 20,
  proMaxProducts: 250,
  proMaxStorageMb: 250,
  businessMaxProducts: 2000,
  businessMaxStorageMb: 1024,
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
  const origin = getShareableOrigin();
  const digits = sanitizePhoneDigits(store.whatsappNumber);
  return {
    storeName: store.storeName,
    tagline: store.tagline,
    logoUrl: store.logoUrl || '',
    whatsappNumber: store.whatsappNumber,
    whatsappCatalogUrl: `https://wa.me/c/${digits}`,
    publicCatalogUrl: origin ? `${origin}/tienda/${store.slug}` : `/tienda/${store.slug}`,
    storyTitle: settings.storyTitle,
    storyBody: settings.storyBody,
    locationLine: settings.locationLine,
    hoursLine: settings.hoursLine,
    currency: settings.currency,
    showPrices: settings.showPrices,
    showOutOfStock: settings.showOutOfStock,
    showSku: settings.showSku,
    deliveryNote: settings.deliveryNote,
    orderGreeting: settings.orderGreeting,
    heroImageUrl: settings.heroImageUrl,
    heroCtaLabel: settings.heroCtaLabel,
    themePreset: settings.themePreset,
    customAccent: settings.customAccent || undefined,
    fontPairing: settings.fontPairing,
    heroLayout: settings.heroLayout,
    gridColumns: settings.gridColumns,
    imageRatio: settings.imageRatio,
    cardRadius: settings.cardRadius,
    announcementText: settings.announcementText,
    showAnnouncement: settings.showAnnouncement,
  };
}

export function recordToCatalogProduct(rec: ProductRecord): CatalogProduct {
  return {
    id: rec.id,
    name: rec.name,
    category: rec.category,
    price: rec.price,
    compareAtPrice: rec.compareAtPrice > 0 ? rec.compareAtPrice : undefined,
    description: rec.description,
    imageUrl: rec.imageUrl,
    galleryUrls: rec.galleryUrls || [],
    variants: rec.variants || [],
    sku: rec.sku,
    stockStatus: rec.stockStatus,
    featured: rec.featured,
    consultationsCount: rec.consultationsCount || 0,
  };
}

export function getPlanLimits(
  plan: UserPlanId,
  settings: PlatformSettingsRecord = DEFAULT_PLATFORM_PLANS
): { maxProducts: number; maxStorageMb: number; maxImagesPerProduct: number } {
  switch (plan) {
    case 'business':
      return {
        maxProducts: settings.businessMaxProducts,
        maxStorageMb: settings.businessMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.business.maxImagesPerProduct,
      };
    case 'pro':
      return {
        maxProducts: settings.proMaxProducts,
        maxStorageMb: settings.proMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.pro.maxImagesPerProduct,
      };
    case 'free':
    default:
      return {
        maxProducts: settings.freeMaxProducts,
        maxStorageMb: settings.freeMaxStorageMb,
        maxImagesPerProduct: PLAN_CATALOG.free.maxImagesPerProduct,
      };
  }
}

// ---------------------------------------------------------------------------
// Authenticated Server Calls (OTP & Validated Media Storage)
// ---------------------------------------------------------------------------
async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Debes iniciar sesión para realizar esta acción.');
  }
  const token = await user.getIdToken();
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
  maxStorageMb: number
): Promise<{ url: string; bytes: number }> {
  const approxBytes = Math.ceil((dataUrl.length * 3) / 4);
  if (currentBytes + approxBytes > maxStorageMb * 1024 * 1024) {
    throw new Error(
      `Superaste el límite de almacenamiento de tu plan (${maxStorageMb} MB).`
    );
  }
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    throw new Error('Debes iniciar sesión para subir imágenes.');
  }
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([\s\S]+)$/);
  if (!match) throw new Error('Formato de imagen no válido. Usa JPG, PNG o WebP.');
  const mimeType = match[1];
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
  const filePath = `${authData.user.id}/${makeId('image')}.${extension}`;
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
export async function logSensitiveAction(
  action: string,
  targetType: string,
  targetId: string,
  details: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const logId = makeId('log');
  const path = `activity_logs/${logId}`;
  try {
    await setDoc(doc(db, 'activity_logs', logId), {
      id: logId,
      actorUid: user.uid,
      actorEmail: user.email.slice(0, 200),
      action: action.slice(0, 80),
      targetType: targetType.slice(0, 40),
      targetId: targetId.slice(0, 128),
      details: details.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ---------------------------------------------------------------------------
// Profiles & Onboarding
// ---------------------------------------------------------------------------
export async function getProfile(uid: string): Promise<UserProfile | null> {
  const path = `profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'profiles', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function checkSlugAvailable(slug: string): Promise<boolean> {
  if (!/^[a-z0-9\-]{3,60}$/.test(slug)) return false;
  const path = `stores/${slug}`;
  try {
    const snap = await getDoc(doc(db, 'stores', slug));
    return !snap.exists();
  } catch {
    // Non-published existing stores reject public read -> slug is already taken
    return false;
  }
}

export async function incrementProfileStorage(
  uid: string,
  newTotalBytes: number
): Promise<void> {
  const path = `profiles/${uid}`;
  try {
    await updateDoc(doc(db, 'profiles', uid), {
      storageUsedBytes: Math.max(0, Math.round(newTotalBytes)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface OnboardingPayload {
  uid: string;
  email: string;
  ownerName: string;
  countryCode: string;
  whatsappNumber: string;
  whatsappVerified?: boolean;
  storeName: string;
  slug: string;
  tagline: string;
  currency: 'NIO' | 'USD';
  seedStarterProducts: boolean;
  plan?: UserPlanId;
  receiptImageUrl?: string;
  referenceNumber?: string;
  logoUrl?: string;
  heroImageUrl?: string;
}

export async function createAccountAndStore(
  payload: OnboardingPayload
): Promise<StoreRecord> {
  const cleanSlug = slugifyStoreName(payload.slug);
  if (cleanSlug.length < 3) {
    throw new Error('El enlace personalizado debe tener al menos 3 caracteres válidos.');
  }
  const existingProfile = await getProfile(payload.uid);

  const starterProducts = payload.seedStarterProducts
    ? DEFAULT_CATALOG_STATE.products.slice(0, 3)
    : [];

  const safeOwnerName =
    payload.ownerName.trim().length >= 2
      ? payload.ownerName.trim().slice(0, 100)
      : 'Propietario';
  const safeStoreName =
    payload.storeName.trim().length >= 2
      ? payload.storeName.trim().slice(0, 80)
      : 'Mi Catálogo';

  const setupBatch = writeBatch(db);

  if (!existingProfile) {
    setupBatch.set(doc(db, 'profiles', payload.uid), {
      uid: payload.uid,
      email: payload.email.slice(0, 200),
      ownerName: safeOwnerName,
      countryCode: payload.countryCode.trim().slice(0, 10),
      whatsappNumber: payload.whatsappNumber.trim().slice(0, 25),
      whatsappVerified: Boolean(payload.whatsappVerified),
      plan: 'free',
      status: 'active',
      storageUsedBytes: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    setupBatch.update(doc(db, 'profiles', payload.uid), {
      ownerName: safeOwnerName,
      countryCode: payload.countryCode.trim().slice(0, 10),
      whatsappNumber: payload.whatsappNumber.trim().slice(0, 25),
      whatsappVerified: Boolean(payload.whatsappVerified),
      updatedAt: serverTimestamp(),
    });
  }

  const initialStoreData: StoreRecord = {
    id: cleanSlug,
    ownerUid: payload.uid,
    storeName: safeStoreName,
    slug: cleanSlug,
    countryCode: payload.countryCode.trim().slice(0, 10),
    whatsappNumber: payload.whatsappNumber.trim().slice(0, 25),
    tagline: (
      payload.tagline.trim() ||
      'Explora nuestros productos y realiza tu pedido directo por WhatsApp.'
    ).slice(0, 240),
    logoUrl: (payload.logoUrl || '').trim().slice(0, 500),
    published: true,
    status: 'active',
    plan: 'free',
    productsCount: 0,
    ordersCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  setupBatch.set(doc(db, 'stores', cleanSlug), initialStoreData);

  const defCfg = DEFAULT_CATALOG_STATE.config;
  setupBatch.set(doc(db, 'store_settings', cleanSlug), {
    storeId: cleanSlug,
    ownerUid: payload.uid,
    isPublic: true,
    storyTitle: initialStoreData.storeName.slice(0, 140),
    storyBody: 'Atención personalizada y pedidos rápidos directamente desde nuestro catálogo.',
    locationLine: 'Envíos rápidos · Atención directa por WhatsApp',
    hoursLine: defCfg.hoursLine,
    currency: payload.currency,
    showPrices: true,
    showOutOfStock: true,
    showSku: true,
    deliveryNote: defCfg.deliveryNote,
    orderGreeting: `Hola ${initialStoreData.storeName}, te comparto mi pedido:`.slice(0, 200),
    heroImageUrl: (payload.heroImageUrl || '').trim().slice(0, 500) || defCfg.heroImageUrl,
    heroCtaLabel: defCfg.heroCtaLabel,
    themePreset: defCfg.themePreset,
    customAccent: '',
    fontPairing: defCfg.fontPairing,
    heroLayout: defCfg.heroLayout,
    gridColumns: defCfg.gridColumns,
    imageRatio: defCfg.imageRatio,
    cardRadius: defCfg.cardRadius,
    announcementText: 'Catálogo oficial · Envíos rápidos y pedidos por WhatsApp',
    showAnnouncement: true,
    updatedAt: serverTimestamp(),
  });

  try {
    await setupBatch.commit();

    const seedBatch = writeBatch(db);
    const uniqueCats = Array.from(
      new Set(
        starterProducts.length > 0
          ? starterProducts.map((p) => p.category)
          : ['Destacados', 'General']
      )
    );
    uniqueCats.forEach((catName, idx) => {
      const catId = makeId('cat');
      seedBatch.set(doc(db, 'categories', catId), {
        id: catId,
        storeId: cleanSlug,
        ownerUid: payload.uid,
        isPublic: true,
        name: catName.slice(0, 60),
        sortOrder: idx + 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    starterProducts.forEach((prod, idx) => {
      const prodId = makeId('prod');
      seedBatch.set(doc(db, 'products', prodId), {
        id: prodId,
        storeId: cleanSlug,
        ownerUid: payload.uid,
        isPublic: true,
        name: prod.name.slice(0, 120),
        category: prod.category.slice(0, 60),
        price: prod.price,
        compareAtPrice: prod.compareAtPrice || 0,
        description: prod.description.slice(0, 1200),
        imageUrl: prod.imageUrl.slice(0, 500),
        galleryUrls: [],
        variants: prod.variants.slice(0, 15),
        sku: `SKU-${String(idx + 1).padStart(3, '0')}`,
        stockStatus: prod.stockStatus,
        featured: prod.featured,
        consultationsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    if (starterProducts.length > 0) {
      seedBatch.update(doc(db, 'stores', cleanSlug), {
        productsCount: starterProducts.length,
        updatedAt: serverTimestamp(),
      });
    }

    await seedBatch.commit();

    await logSensitiveAction(
      'CREATE_STORE_PENDING',
      'store',
      cleanSlug,
      `Catálogo gratuito creado: ${initialStoreData.storeName}`
    );
    return {
      ...initialStoreData,
      productsCount: starterProducts.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stores/${cleanSlug}`);
  }
}

// ---------------------------------------------------------------------------
// Store & Settings Queries & Mutations
// ---------------------------------------------------------------------------
export async function getUserStores(uid: string): Promise<StoreRecord[]> {
  const path = 'stores';
  try {
    const q = query(collection(db, 'stores'), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StoreRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getPublicStoresDirectory(): Promise<StoreRecord[]> {
  const path = 'stores';
  try {
    const q = query(
      collection(db, 'stores'),
      where('published', '==', true),
      where('status', '==', 'active'),
      limit(12)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as StoreRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getStoreBundle(
  slug: string,
  publicOnly: boolean
): Promise<{
  store: StoreRecord;
  settings: StoreSettingsRecord;
  categories: CategoryRecord[];
  products: ProductRecord[];
} | null> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9\-]{3,60}$/.test(cleanSlug)) return null;

  try {
    const storeSnap = await getDoc(doc(db, 'stores', cleanSlug));
    if (!storeSnap.exists()) return null;
    const store = storeSnap.data() as StoreRecord;

    const settingsSnap = await getDoc(doc(db, 'store_settings', cleanSlug));
    if (!settingsSnap.exists()) return null;
    const settings = settingsSnap.data() as StoreSettingsRecord;

    const catQuery = publicOnly
      ? query(
          collection(db, 'categories'),
          where('storeId', '==', cleanSlug),
          where('isPublic', '==', true)
        )
      : query(
          collection(db, 'categories'),
          where('storeId', '==', cleanSlug),
          where('ownerUid', '==', store.ownerUid)
        );
    const catSnap = await getDocs(catQuery);
    const categories = catSnap.docs
      .map((d) => d.data() as CategoryRecord)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const prodQuery = publicOnly
      ? query(
          collection(db, 'products'),
          where('storeId', '==', cleanSlug),
          where('isPublic', '==', true)
        )
      : query(
          collection(db, 'products'),
          where('storeId', '==', cleanSlug),
          where('ownerUid', '==', store.ownerUid)
        );
    const prodSnap = await getDocs(prodQuery);
    const products = prodSnap.docs.map((d) => d.data() as ProductRecord);

    return { store, settings, categories, products };
  } catch (error) {
    // Public read on unpublished/suspended store throws permission-denied
    if (
      publicOnly &&
      error instanceof Error &&
      error.message.toLowerCase().includes('permission')
    ) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, `stores/${cleanSlug}`);
  }
}

export async function saveStoreAndSettings(
  store: StoreRecord,
  config: CatalogConfig,
  published: boolean,
  categories: CategoryRecord[],
  products: ProductRecord[]
): Promise<void> {
  const batch = writeBatch(db);
  const effectivePublished = store.status === 'active' ? published : false;
  const isPublic = effectivePublished && store.status === 'active';

  batch.update(doc(db, 'stores', store.id), {
    storeName: config.storeName.trim().slice(0, 80) || store.storeName,
    whatsappNumber: config.whatsappNumber.trim().slice(0, 25) || store.whatsappNumber,
    tagline: config.tagline.trim().slice(0, 240),
    logoUrl: (config.logoUrl || '').slice(0, 500),
    published: effectivePublished,
    productsCount: products.length,
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'store_settings', store.id), {
    isPublic,
    storyTitle: config.storyTitle.trim().slice(0, 140),
    storyBody: config.storyBody.trim().slice(0, 600),
    locationLine: config.locationLine.trim().slice(0, 140),
    hoursLine: config.hoursLine.trim().slice(0, 120),
    currency: config.currency,
    showPrices: config.showPrices,
    showOutOfStock: config.showOutOfStock,
    showSku: config.showSku,
    deliveryNote: config.deliveryNote.trim().slice(0, 200),
    orderGreeting: config.orderGreeting.trim().slice(0, 200),
    heroImageUrl: config.heroImageUrl.slice(0, 500),
    heroCtaLabel: config.heroCtaLabel.trim().slice(0, 50),
    themePreset: config.themePreset,
    customAccent: (config.customAccent || '').slice(0, 20),
    fontPairing: config.fontPairing,
    heroLayout: config.heroLayout,
    gridColumns: config.gridColumns,
    imageRatio: config.imageRatio,
    cardRadius: config.cardRadius,
    announcementText: config.announcementText.trim().slice(0, 160),
    showAnnouncement: config.showAnnouncement,
    updatedAt: serverTimestamp(),
  });

  if (published !== store.published) {
    for (const cat of categories) {
      batch.update(doc(db, 'categories', cat.id), {
        isPublic,
        updatedAt: serverTimestamp(),
      });
    }
    for (const prod of products) {
      batch.update(doc(db, 'products', prod.id), {
        isPublic,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `stores/${store.id}`);
  }
}

export async function upsertProductRecord(
  store: StoreRecord,
  product: CatalogProduct,
  isNew: boolean
): Promise<ProductRecord> {
  const id = sanitizeId(product.id || makeId('prod'));
  const isPublic = store.published && store.status === 'active';
  const payload: ProductRecord = {
    id,
    storeId: store.id,
    ownerUid: store.ownerUid,
    isPublic,
    name: product.name.trim().slice(0, 120),
    category: (product.category.trim() || 'General').slice(0, 60),
    price: Number.isFinite(product.price) ? Math.max(0, product.price) : 0,
    compareAtPrice:
      product.compareAtPrice && product.compareAtPrice > 0
        ? product.compareAtPrice
        : 0,
    description: product.description.trim().slice(0, 1200),
    imageUrl: product.imageUrl.slice(0, 500),
    galleryUrls: (product.galleryUrls || []).slice(0, 5).map((u) => u.slice(0, 500)),
    variants: product.variants.slice(0, 15).map((v) => v.trim().slice(0, 60)).filter(Boolean),
    sku: product.sku.trim().slice(0, 40),
    stockStatus: product.stockStatus,
    featured: Boolean(product.featured),
    consultationsCount: product.consultationsCount || 0,
    updatedAt: serverTimestamp(),
  };

  const path = `products/${id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'products', id), {
        ...payload,
        consultationsCount: 0,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'products', id), {
        isPublic: payload.isPublic,
        name: payload.name,
        category: payload.category,
        price: payload.price,
        compareAtPrice: payload.compareAtPrice,
        description: payload.description,
        imageUrl: payload.imageUrl,
        galleryUrls: payload.galleryUrls,
        variants: payload.variants,
        sku: payload.sku,
        stockStatus: payload.stockStatus,
        featured: payload.featured,
        updatedAt: serverTimestamp(),
      });
    }
    return payload;
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function deleteProductRecord(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCategoryRecord(
  store: StoreRecord,
  name: string,
  sortOrder: number,
  existingId?: string
): Promise<CategoryRecord> {
  const id = sanitizeId(existingId || makeId('cat'));
  const isPublic = store.published && store.status === 'active';
  const path = `categories/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'categories', id), {
        name: name.trim().slice(0, 60),
        sortOrder,
        isPublic,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'categories', id), {
        id,
        storeId: store.id,
        ownerUid: store.ownerUid,
        isPublic,
        name: name.trim().slice(0, 60),
        sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      id,
      storeId: store.id,
      ownerUid: store.ownerUid,
      isPublic,
      name: name.trim().slice(0, 60),
      sortOrder,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      existingId ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function deleteCategoryRecord(categoryId: string): Promise<void> {
  const path = `categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Public Shopper Orders & Product Consultations
// ---------------------------------------------------------------------------
export async function submitPublicOrder(
  store: StoreRecord,
  currency: 'NIO' | 'USD',
  cartItems: CartItem[],
  products: CatalogProduct[],
  customer: OrderCustomerDetails,
  customOrderId?: string
): Promise<string> {
  const orderId = customOrderId ? sanitizeId(customOrderId) : makeId('ord');
  const enriched = cartItems
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      return {
        ...item,
        product,
        subtotal: product.price * item.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (enriched.length === 0) {
    throw new Error('Tu bolsa no tiene artículos válidos.');
  }

  const totalAmount = enriched.reduce((sum, entry) => sum + entry.subtotal, 0);
  const itemsCount = enriched.reduce((sum, entry) => sum + entry.quantity, 0);
  const itemsSummary = enriched
    .map(
      (entry) =>
        `${entry.quantity}x ${entry.product.name}${entry.variant ? ` (${entry.variant})` : ''}`
    )
    .join(', ')
    .slice(0, 1000);
  const coverImageUrl = (enriched[0]?.product.imageUrl || '').slice(0, 500);

  const batch = writeBatch(db);
  batch.set(doc(db, 'orders', orderId), {
    id: orderId,
    storeId: store.id,
    ownerUid: store.ownerUid,
    customerName: (customer.name.trim() || 'Cliente Web').slice(0, 100),
    customerPhone: customer.phone.trim().slice(0, 30),
    customerAddress: customer.address.trim().slice(0, 240),
    paymentMethod: (customer.paymentMethod.trim() || 'Efectivo contra entrega').slice(0, 60),
    notes: customer.notes.trim().slice(0, 400),
    shippingNote: '',
    totalAmount,
    currency,
    itemsCount: Math.min(100, Math.max(1, itemsCount)),
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  enriched.forEach((entry, idx) => {
    const itemId = makeId(`oi${idx}`);
    batch.set(doc(db, 'order_items', itemId), {
      id: itemId,
      orderId,
      storeId: store.id,
      ownerUid: store.ownerUid,
      productId: sanitizeId(entry.product.id),
      productName: entry.product.name.slice(0, 120),
      productImageUrl: (entry.product.imageUrl || '').slice(0, 500),
      variant: (entry.variant || 'Estándar').slice(0, 60),
      quantity: Math.min(999, Math.max(1, entry.quantity)),
      unitPrice: Math.max(0, entry.product.price),
      subtotal: Math.max(0, entry.subtotal),
      createdAt: serverTimestamp(),
    });
  });

  batch.set(doc(db, 'order_tracking', orderId), {
    id: orderId,
    storeId: store.id,
    storeName: (store.storeName || 'Tienda').slice(0, 80),
    ownerUid: store.ownerUid,
    status: 'pending',
    shippingNote: '',
    itemsSummary,
    coverImageUrl,
    totalAmount,
    currency,
    itemsCount: Math.min(100, Math.max(1, itemsCount)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function recordProductConsultation(
  store: StoreRecord,
  product: CatalogProduct,
  source: 'view' | 'whatsapp'
): Promise<void> {
  const consultId = makeId('con');
  try {
    await setDoc(doc(db, 'consultations', consultId), {
      id: consultId,
      storeId: store.id,
      ownerUid: store.ownerUid,
      productId: sanitizeId(product.id),
      productName: product.name.slice(0, 120),
      source,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking analytics event
  }
}

export async function getStoreOrdersAndAnalytics(
  storeId: string,
  ownerUid: string
): Promise<{
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
  consultations: ConsultationRecord[];
}> {
  try {
    const ordersSnap = await getDocs(
      query(
        collection(db, 'orders'),
        where('storeId', '==', storeId),
        where('ownerUid', '==', ownerUid)
      )
    );
    const itemsSnap = await getDocs(
      query(
        collection(db, 'order_items'),
        where('storeId', '==', storeId),
        where('ownerUid', '==', ownerUid)
      )
    );
    const consultSnap = await getDocs(
      query(
        collection(db, 'consultations'),
        where('storeId', '==', storeId),
        where('ownerUid', '==', ownerUid)
      )
    );

    return {
      orders: ordersSnap.docs.map((d) => d.data() as OrderRecord),
      orderItems: itemsSnap.docs.map((d) => d.data() as OrderItemRecord),
      consultations: consultSnap.docs.map((d) => d.data() as ConsultationRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `orders?storeId=${storeId}`);
  }
}

export async function updateOrderStatusRecord(
  orderId: string,
  status: OrderStatus,
  shippingNote = ''
): Promise<void> {
  const cleanOrderId = sanitizeId(orderId);
  const cleanNote = shippingNote.trim().slice(0, 240);
  const path = `orders/${cleanOrderId}`;
  try {
    let hasTrackingDoc = false;
    try {
      const trackingSnap = await getDoc(doc(db, 'order_tracking', cleanOrderId));
      hasTrackingDoc = trackingSnap.exists();
    } catch {
      hasTrackingDoc = false;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', cleanOrderId), {
      status,
      shippingNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
    if (hasTrackingDoc) {
      batch.update(doc(db, 'order_tracking', cleanOrderId), {
        status,
        shippingNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeOrderTracking(
  orderId: string,
  onData: (tracking: OrderTrackingRecord | null) => void,
  onError?: (err: Error) => void
): () => void {
  const cleanId = sanitizeId(orderId.trim());
  if (!cleanId) {
    onData(null);
    return () => {};
  }
  return onSnapshot(
    doc(db, 'order_tracking', cleanId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as OrderTrackingRecord) : null);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function getAllPlatformOrdersForAdmin(): Promise<{
  orders: OrderRecord[];
  orderItems: OrderItemRecord[];
}> {
  try {
    const [ordersSnap, itemsSnap] = await Promise.all([
      getDocs(collection(db, 'orders')),
      getDocs(collection(db, 'order_items')),
    ]);
    const orders = ordersSnap.docs
      .map((d) => d.data() as OrderRecord)
      .sort((a, b) => String(b.id).localeCompare(String(a.id)));
    return {
      orders,
      orderItems: itemsSnap.docs.map((d) => d.data() as OrderItemRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

// ---------------------------------------------------------------------------
// General Platform Admin Functions
// ---------------------------------------------------------------------------
export async function getPlatformSettings(): Promise<PlatformSettingsRecord> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'plans'));
    if (snap.exists()) return snap.data() as PlatformSettingsRecord;
    return DEFAULT_PLATFORM_PLANS;
  } catch {
    return DEFAULT_PLATFORM_PLANS;
  }
}

export async function savePlatformSettings(
  settings: Omit<PlatformSettingsRecord, 'id' | 'updatedAt'>
): Promise<void> {
  const path = 'platform_settings/plans';
  try {
    await setDoc(doc(db, 'platform_settings', 'plans'), {
      id: 'plans',
      ...settings,
      updatedAt: serverTimestamp(),
    });
    await logSensitiveAction(
      'UPDATE_PLATFORM_PLANS',
      'platform_settings',
      'plans',
      `Límites actualizados: Free(${settings.freeMaxProducts}p/${settings.freeMaxStorageMb}MB), Pro(${settings.proMaxProducts}p/${settings.proMaxStorageMb}MB)`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getPlatformAdminOverview(): Promise<{
  profiles: UserProfile[];
  stores: StoreRecord[];
  logs: ActivityLogRecord[];
  plans: PlatformSettingsRecord;
}> {
  try {
    const [profilesSnap, storesSnap, logsSnap, plans] = await Promise.all([
      getDocs(collection(db, 'profiles')),
      getDocs(collection(db, 'stores')),
      getDocs(
        query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(60))
      ),
      getPlatformSettings(),
    ]);

    return {
      profiles: profilesSnap.docs.map((d) => d.data() as UserProfile),
      stores: storesSnap.docs.map((d) => d.data() as StoreRecord),
      logs: logsSnap.docs.map((d) => d.data() as ActivityLogRecord),
      plans,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'platform_admin_overview');
  }
}

export async function adminToggleProfileStatus(
  profile: UserProfile,
  nextStatus: AccountStatus,
  nextPlan: UserPlanId
): Promise<void> {
  const path = `profiles/${profile.uid}`;
  try {
    await updateDoc(doc(db, 'profiles', profile.uid), {
      status: nextStatus,
      plan: nextPlan,
      updatedAt: serverTimestamp(),
    });
    await logSensitiveAction(
      nextStatus === 'suspended' ? 'SUSPEND_USER' : 'UPDATE_USER',
      'profile',
      profile.uid,
      `Usuario ${profile.email} actualizado a estado=${nextStatus}, plan=${nextPlan}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminToggleStoreStatus(
  store: StoreRecord,
  nextStatus: StoreStatus,
  nextPlan: UserPlanId
): Promise<void> {
  const path = `stores/${store.id}`;
  try {
    await updateDoc(doc(db, 'stores', store.id), {
      status: nextStatus,
      plan: nextPlan,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'store_settings', store.id), {
      isPublic: store.published && nextStatus === 'active',
      updatedAt: serverTimestamp(),
    });
    await logSensitiveAction(
      nextStatus === 'suspended' ? 'SUSPEND_STORE' : 'UPDATE_STORE',
      'store',
      store.id,
      `Tienda ${store.slug} actualizada a estado=${nextStatus}, plan=${nextPlan}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ---------------------------------------------------------------------------
// Payment Receipts & Store Activation Workflow
// ---------------------------------------------------------------------------
export async function getUserPaymentRequests(
  uid: string,
  storeId?: string
): Promise<PaymentRequestRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'payment_requests'), where('uid', '==', uid))
    );
    const list = snap.docs
      .map((d) => d.data() as PaymentRequestRecord)
      .filter((req) => (storeId ? req.storeId === storeId : true));
    return list.sort((a, b) => String(b.id).localeCompare(String(a.id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payment_requests');
  }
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

export async function getAllPaymentRequestsForAdmin(): Promise<PaymentRequestRecord[]> {
  try {
    const snap = await getDocs(collection(db, 'payment_requests'));
    return snap.docs
      .map((d) => d.data() as PaymentRequestRecord)
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (b.status === 'pending' && a.status !== 'pending') return 1;
        return String(b.id).localeCompare(String(a.id));
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'payment_requests');
  }
}

export async function adminApprovePaymentRequest(
  req: PaymentRequestRecord
): Promise<void> {
  const path = `payment_requests/${req.id}`;
  try {
    const [catSnap, prodSnap, profSnap, settingsSnap] = await Promise.all([
      getDocs(query(collection(db, 'categories'), where('storeId', '==', req.storeId))),
      getDocs(query(collection(db, 'products'), where('storeId', '==', req.storeId))),
      getDoc(doc(db, 'profiles', req.uid)),
      getDoc(doc(db, 'store_settings', req.storeId)),
    ]);

    const batch = writeBatch(db);
    batch.update(doc(db, 'payment_requests', req.id), {
      status: 'approved',
      adminNote: 'Depósito verificado y catálogo activado',
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'stores', req.storeId), {
      status: 'active',
      published: true,
      plan: req.plan,
      updatedAt: serverTimestamp(),
    });
    if (settingsSnap.exists()) {
      batch.update(doc(db, 'store_settings', req.storeId), {
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    }
    if (profSnap.exists()) {
      batch.update(doc(db, 'profiles', req.uid), {
        plan: req.plan,
        updatedAt: serverTimestamp(),
      });
    }
    catSnap.docs.forEach((d) => {
      batch.update(doc(db, 'categories', d.id), {
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    });
    prodSnap.docs.forEach((d) => {
      batch.update(doc(db, 'products', d.id), {
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    await logSensitiveAction(
      'APPROVE_PAYMENT',
      'payment_request',
      req.id,
      `Comprobante aprobado ($${req.amountUsd} USD · ${req.plan}) y tienda /tienda/${req.storeId} activada`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRejectPaymentRequest(
  req: PaymentRequestRecord,
  reason: string
): Promise<void> {
  const path = `payment_requests/${req.id}`;
  const cleanReason =
    reason.trim().slice(0, 240) ||
    'Comprobante no verificado. Sube una imagen legible del depósito.';
  try {
    await updateDoc(doc(db, 'payment_requests', req.id), {
      status: 'rejected',
      adminNote: cleanReason,
      updatedAt: serverTimestamp(),
    });
    await logSensitiveAction(
      'REJECT_PAYMENT',
      'payment_request',
      req.id,
      `Comprobante rechazado para /tienda/${req.storeId}: ${cleanReason}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
