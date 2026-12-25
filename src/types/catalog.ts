export type ThemePresetId = 'ivory-botanical' | 'obsidian-amber' | 'paper-cobalt' | 'nicaragua-forest';
export type FontPairingId = 'editorial-serif' | 'modern-sans' | 'urban-geometric';
export type HeroLayoutId = 'split' | 'centered' | 'compact';
export type CardRadiusId = 'sharp' | 'soft' | 'rounded';
export type ImageRatioId = '4:3' | '1:1';
export type ProductDisplayMode = 'mosaic' | 'grid' | 'list' | 'compact';
export type StorefrontLayoutId = 'auto' | 'grocery-market' | 'restaurant-menu' | 'variety-store' | 'property-portal' | 'vehicle-market' | 'rental-car-booking' | 'travel-booking' | 'hotel-booking' | 'fashion-editorial' | 'service-booking' | 'classic-store';
export type CurrencyCode = string;
export type StockStatus = 'available' | 'preorder' | 'out_of_stock';
export type UserPlanId = 'free' | 'pro' | 'business' | 'enterprise';
export type AccountStatus = 'active' | 'suspended';
export type StoreStatus = 'active' | 'pending_approval' | 'suspended';
export type StoreWeekday = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';
export interface StoreDayHours { enabled: boolean; open: string; close: string; }
export type StoreWeeklyHours = Record<StoreWeekday, StoreDayHours>;
export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';
export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'shipped'
  | 'completed'
  | 'cancelled';

export interface CatalogProduct {
  id: string;
  /** Internal publication state; omitted for legacy imports. */
  isPublic?: boolean;
  name: string;
  category: string;
  price: number;
  /** Purchase cost used by accounting and cost-of-goods calculations. */
  costPrice?: number;
  /** Inventory unit label, e.g. unidad, kg, litro, caja. */
  unit?: string;
  taxRate?: number;
  priceMode?: 'fixed' | 'margin';
  marginPercentage?: number;
  compareAtPrice?: number;
  description: string;
  imageUrl: string;
  galleryUrls?: string[];
  variants: string[];
  sku: string;
  stockStatus: StockStatus;
  featured: boolean;
  consultationsCount?: number;
  stockQuantity?: number | null;
  whatsappUrl?: string;
  categoryData?: Record<string, string>;
}

export interface HeroDesignCard { icon?: string; title: string; description: string; }

export type StorefrontHeroPosition = 'after-header' | 'before-categories' | 'after-categories' | 'before-products' | 'after-products' | 'bottom';

export type HeroImageTransition = 'fade' | 'slide' | 'crossfade' | 'zoom';
export interface HeroDesignConfig { images?: string[]; transition?: HeroImageTransition; intervalSeconds?: number; position?: StorefrontHeroPosition; height?: 'small' | 'medium' | 'large' | 'full'; alignment?: 'left' | 'center' | 'right'; imagePosition?: 'left' | 'center' | 'right' | 'top' | 'bottom'; backgroundColor?: string; textColor?: string; radius?: 'none' | 'small' | 'medium' | 'large'; frameEnabled?: boolean; frameColor?: string; frameEndColor?: string; frameStyle?: 'solid' | 'gradient' | 'double' | 'dashed' | 'dotted'; frameWidth?: number; overlay?: number; eyebrow?: string; title?: string; description?: string; ctaLabel?: string; chips?: string[]; cards?: HeroDesignCard[]; width?: 'standard' | 'wide' | 'full'; verticalPosition?: 'top' | 'center' | 'bottom'; cardPosition?: 'left' | 'right'; showChips?: boolean; showCta?: boolean; showCards?: boolean; accentColor?: string; cardBackgroundColor?: string; }


export type StorefrontCarouselPosition = 'after-hero' | 'before-categories' | 'after-categories' | 'before-products' | 'after-products' | 'bottom';
export type StorefrontCarouselRatio = '16:9' | '16:7' | '4:3' | '1:1';
export interface StorefrontImageCarouselConfig { enabled: boolean; images: Array<{ url: string; alt?: string }>; position: StorefrontCarouselPosition; ratio: StorefrontCarouselRatio; backgroundColor: string; radius: 'none' | 'small' | 'medium' | 'large'; autoplay: boolean; }

export interface CatalogConfig {
  storeName: string;
  storeCategory?: string;
  storefrontLayout?: StorefrontLayoutId;
  tagline: string;
  storyTitle: string;
  storyBody: string;
  locationLine: string;
  hoursLine: string;
  whatsappNumber: string | null;
  whatsappCatalogUrl: string;
  publicCatalogUrl?: string;
  logoUrl?: string;
  currency: CurrencyCode;
  showPrices: boolean;
  showOutOfStock: boolean;
  showSku: boolean;
  deliveryNote: string;
  orderGreeting: string;
  heroImageUrl: string;
  heroCtaLabel: string;
  heroDesign?: HeroDesignConfig;
  imageCarousel?: StorefrontImageCarouselConfig;
  themePreset: ThemePresetId;
  customAccent?: string;
  fontPairing: FontPairingId;
  heroLayout: HeroLayoutId;
  gridColumns: 2 | 3;
  productDisplayMode?: ProductDisplayMode;
  imageRatio: ImageRatioId;
  cardRadius: CardRadiusId;
  announcementText: string;
  showAnnouncement: boolean;
}

export interface CatalogState {
  config: CatalogConfig;
  products: CatalogProduct[];
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  variant: string;
  quantity: number;
  selectedExtras?: string[];
}

export interface ThemePalette {
  id: ThemePresetId;
  name: string;
  description: string;
  isDark: boolean;
  canvas: string;
  surface: string;
  surfaceMuted: string;
  ink: string;
  inkMuted: string;
  hairline: string;
  accent: string;
  accentInk: string;
}

// ---------------------------------------------------------------------------
// Multi-Tenant Supabase Records
// ---------------------------------------------------------------------------
export interface UserProfile {
  uid: string;
  email: string;
  ownerName: string;
  countryCode: string;
  storeCountryCode?: string;
  whatsappNumber: string;
  whatsappVerified: boolean;
  plan: UserPlanId;
  status: AccountStatus;
  storageUsedBytes: number;
  subscriptionExpiresAt?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreRecord {
  id: string;
  ownerUid: string;
  storeName: string;
  slug: string;
  countryCode: string;
  storeCountryCode?: string;
  whatsappNumber: string;
  tagline: string;
  storeCategory?: string;
  logoUrl: string;
  published: boolean;
  status: StoreStatus;
  suspensionMessage?: string;
  plan: UserPlanId;
  subscriptionExpiresAt?: string | null;
  membershipStatus?: 'active' | 'removed' | 'blocked' | 'suspended' | null;
  membershipReason?: string | null;
  membershipAssignedAt?: string | null;
  membershipSource?: string | null;
  isVerified?: boolean;
  verificationExpiresAt?: string | null;
  isTrial?: boolean;
  openingTime?: string | null;
  closingTime?: string | null;
  storeTimezone?: string;
  weeklyHours?: StoreWeeklyHours | null;
  storeAddress?: string;
  city?: string;
  region?: string;
  latitude?: number | null;
  longitude?: number | null;
  parentStoreId?: string | null;
  agentId?: string | null;
  businessGroupId?: string | null;
  isBusinessBranch?: boolean;
  primaryStoreId?: string | null;
  membershipPlanId?: string | null;
  productsCount: number;
  ordersCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreAgentRecord {
  id: string;
  ownerUid: string;
  ownerStoreId: string;
  agentStoreId: string;
  displayName: string;
  whatsappNumber: string;
  active: boolean;
  createdAt?: unknown;
}

export interface StoreCheckoutPaymentMethod {
  id: string;
  name: string;
  type?: 'bank_transfer' | 'cryptocurrency';
  cryptoCurrency?: string;
  cryptoNetwork?: string;
  walletAddress?: string;
  bankName?: string;
  accountNumber?: string;
  recipientName?: string;
  instructions: string;
  checkoutUrl?: string;
  requiresProof: boolean;
  enabled: boolean;
}

export type ShippingPricingMode = 'fixed' | 'zone' | 'distance';

export interface StoreCheckoutShippingMethod {
  id: string;
  name: string;
  description: string;
  pricingMode?: ShippingPricingMode;
  zoneName?: string;
  price: number;
  basePrice?: number;
  pricePerKm?: number;
  distanceKm?: number;
  enabled: boolean;
}

export interface StoreSettingsRecord {
  checkoutPaymentEnabled?: boolean;
  checkoutPaymentMethods?: StoreCheckoutPaymentMethod[];
  checkoutShippingEnabled?: boolean;
  checkoutShippingMethods?: StoreCheckoutShippingMethod[];
  storeId: string;
  ownerUid: string;
  isPublic: boolean;
  storyTitle: string;
  storyBody: string;
  locationLine: string;
  hoursLine: string;
  currency: CurrencyCode;
  showPrices: boolean;
  showOutOfStock: boolean;
  showSku: boolean;
  deliveryNote: string;
  orderGreeting: string;
  heroImageUrl: string;
  heroCtaLabel: string;
  heroDesign?: HeroDesignConfig;
  imageCarousel?: StorefrontImageCarouselConfig;
  themePreset: ThemePresetId;
  customAccent: string;
  fontPairing: FontPairingId;
  heroLayout: HeroLayoutId;
  gridColumns: 2 | 3;
  productDisplayMode?: ProductDisplayMode;
  imageRatio: ImageRatioId;
  cardRadius: CardRadiusId;
  announcementText: string;
  showAnnouncement: boolean;
  storefrontLayout?: StorefrontLayoutId;
  updatedAt?: unknown;
}

export interface CategoryRecord {
  id: string;
  storeId: string;
  ownerUid: string;
  isPublic: boolean;
  name: string;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProductRecord {
  id: string;
  storeId: string;
  ownerUid: string;
  isPublic: boolean;
  name: string;
  category: string;
  price: number;
  compareAtPrice: number;
  description: string;
  imageUrl: string;
  galleryUrls: string[];
  variants: string[];
  sku: string;
  stockStatus: StockStatus;
  featured: boolean;
  consultationsCount: number;
  categoryData?: Record<string, string>;
  stockQuantity?: number | null;
  costPrice?: number;
  unit?: string;
  taxRate?: number;
  priceMode?: 'fixed' | 'margin';
  marginPercentage?: number;
  reorderLevel?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderRecord {
  id: string;
  trackingCode?: string;
  storeId: string;
  ownerUid: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod: string;
  paymentProofPath?: string;
  paymentStatus?: 'not_required' | 'awaiting_proof' | 'submitted' | 'verified' | 'rejected';
  shippingMethod?: string;
  deliveryPreference?: 'store' | 'ober';
  externalDeliveryStatus?: string;
  externalDeliveryId?: string;
  externalDeliveryProvider?: string;
  externalDeliveryFeeMinor?: number | null;
  externalDeliveryCurrency?: string;
  shippingFee?: number;
  notes: string;
  shippingNote: string;
  totalAmount: number;
  currency: CurrencyCode;
  itemsCount: number;
  status: OrderStatus;
  agentId?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  storeId: string;
  ownerUid: string;
  productId: string;
  productName: string;
  productImageUrl: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  selectedExtras?: Array<{ name: string; unitPrice: number }>;
  extrasAmount?: number;
  unitCostSnapshot?: number;
  status: OrderStatus;
  statusNote?: string;
  statusUpdatedAt?: string;
  createdAt?: unknown;
}

export interface OrderTrackingRecord {
  id: string;
  trackingCode: string;
  storeId: string;
  storeName: string;
  ownerUid: string;
  status: OrderStatus;
  shippingNote: string;
  itemsSummary: string;
  coverImageUrl: string;
  totalAmount: number;
  currency: CurrencyCode;
  itemsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  oberDelivery?: {
    status: string;
    rating_submitted?: boolean;
    store_name?: string;
    driver?: {
      name: string;
      phone: string | null;
      rating: number | null;
      completed_trips: number;
      vehicle: { type: string; make: string; model: string; year: number; color: string; plate: string } | null;
    } | null;
    location?: { latitude: number; longitude: number; heading_degrees: number | null; recorded_at: string } | null;
  } | null;
}

export interface ConsultationRecord {
  id: string;
  storeId: string;
  ownerUid: string;
  productId: string;
  productName: string;
  source: 'view' | 'whatsapp';
  createdAt?: unknown;
}

export interface ActivityLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface SubscriptionPlanConfig {
  id: string;
  label: string;
  durationMonths: number;
  priceUsd: number;
  annualDiscountPercent?: number;
  description?: string;
  features?: string[];
  /** Maximum public catalog products included in a newly purchased plan. */
  maxCatalogProducts?: number;
  /** Independent modules granted by this plan; omitted on legacy plans to preserve existing access. */
  tools?: { store?: boolean; pos?: boolean; accounting?: boolean; multiStore?: boolean; advanced?: boolean };
  plan: UserPlanId;
  enabled: boolean;
}

export interface PaymentMethodConfig {
  id: string;
  name: string;
  type: 'bank_transfer' | 'digital_wallet' | 'payment_link' | 'cryptocurrency';
  cryptoCurrency?: string;
  cryptoNetwork?: string;
  walletAddress?: string;
  details: string;
  instructions: string;
  checkoutUrl: string;
  enabled: boolean;
  subscriptions: boolean;
  verification: boolean;
}

export interface AdvertisingPricingConfig {
  category: { day: number; week: number; month: number };
  homepage: { day: number; week: number; month: number };
}

export interface ProductCapacityAddonConfig { id: string; quantity: number; priceUsd: number; }
export interface ToolAddonConfig { id: string; label: string; priceUsd: number; }

export interface PlatformSettingsRecord {
  id: string;
  freeMaxProducts: number;
  freeMaxStorageMb: number;
  proMaxProducts: number;
  proMaxStorageMb: number;
  businessMaxProducts: number;
  businessMaxStorageMb: number;
  enterpriseMaxProducts?: number;
  enterpriseMaxStorageMb?: number;
  subscriptionPlans?: SubscriptionPlanConfig[];
  productCapacityAddons?: ProductCapacityAddonConfig[];
  toolAddons?: ToolAddonConfig[];
  paymentMethods?: PaymentMethodConfig[];
  advertisingPricing: AdvertisingPricingConfig;
  updatedAt?: unknown;
}

export interface PaymentRequestRecord {
  id: string;
  uid: string;
  ownerName: string;
  ownerEmail: string;
  whatsappNumber: string;
  storeId: string;
  storeName: string;
  plan: UserPlanId;
  amountUsd: number;
  durationMonths: number;
  requestType?: 'subscription' | 'verification' | 'catalog_addon' | 'tool_addon';
  subscriptionPlanId?: string;
  promotionSnapshot?: Record<string, unknown>;
  paymentMethodId?: string;
  paymentMethodName?: string;
  paymentCheckoutUrl?: string;
  bankName: string;
  bankAccount: string;
  referenceNumber: string;
  receiptImageUrl: string;
  status: PaymentRequestStatus;
  adminNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}
