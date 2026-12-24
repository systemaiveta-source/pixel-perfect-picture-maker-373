import type {
  CardRadiusId,
  CatalogConfig,
  CatalogProduct,
  CartItem,
  CurrencyCode,
  OrderStatus,
} from '../types/catalog';
import { getCategoryExperience } from '../data/categoryExperiences';
import { getRestaurantSelectedOptions, getRestaurantSelectionPrice, getRestaurantUnitBasePrice, parseRestaurantOptionGroups } from './restaurantOptions';

export function isVeterinaryServiceProduct(product: Pick<CatalogProduct, 'name' | 'categoryData'>): boolean {
  const data = product.categoryData || {};
  const explicitType = [data.itemType, data.item_type, data.productType, data.product_type, data.serviceType, data.service_type]
    .some((value) => /^(service|servicio)$/i.test(String(value || '').trim()));
  return explicitType || Boolean(String(data.service_duration || '').trim() || String(data.service_type || '').trim())
    || /^(consulta|servicio|atenci[oó]n)\b/i.test(String(product.name || '').trim());
}

export const DEFAULT_PUBLIC_APP_ORIGIN = 'https://whatsshop.app';
export const SOCIAL_PREVIEW_FUNCTION_URL = 'https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/social-preview';

export function getShareableOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const { protocol, hostname, origin } = window.location;
    if (hostname.startsWith('ais-dev-')) {
      return `${protocol}//${hostname.replace(/^ais-dev-/, 'ais-pre-')}`;
    }
    return origin;
  }
  return DEFAULT_PUBLIC_APP_ORIGIN;
}

export function sanitizeCustomerPhoneDigits(phone: string | null | undefined): string {
  // WhatsApp click-to-chat requires country code + subscriber number, digits only.
  // Accept values entered with spaces, punctuation, +, or the international 00 prefix.
  let digits = (phone ?? '').trim().replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Normalize Nicaragua numbers entered in local format (8 digits), with a
  // national trunk zero (0 + 8 digits), or with an extra zero after 505.
  if (digits.length === 8) digits = '505' + digits;
  else if (digits.length === 9 && digits.startsWith('0')) digits = '505' + digits.slice(1);
  else if (digits.length === 12 && digits.startsWith('5050')) digits = '505' + digits.slice(4);

  // Do not create wa.me links for incomplete or malformed destinations.
  // WhatsApp itself determines whether the number is registered.
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return '';
  return digits;
}

export function sanitizePhoneDigits(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  // Nicaragua local numbers have 8 digits; wa.me requires the 505 country prefix.
  const normalized = digits.length === 8 ? `505${digits}` : digits;
  return normalized || '50589964700';
}

export function formatPrice(amount: number, currency: CurrencyCode): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const code = /^[A-Z]{3}$/.test(currency) ? currency : 'NIO';
  try {
    return new Intl.NumberFormat('es-NI', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'symbol',
      minimumFractionDigits: 0,
    }).format(safe);
  } catch {
    return `${code} ${safe.toLocaleString('es-NI', { maximumFractionDigits: 4 })}`;
  }
}

export function getRadiusClass(radius: CardRadiusId): string {
  switch (radius) {
    case 'sharp':
      return 'rounded-none';
    case 'rounded':
      return 'rounded-2xl';
    case 'soft':
    default:
      return 'rounded-lg';
  }
}

export function getStockLabel(status: CatalogProduct['stockStatus']): string {
  switch (status) {
    case 'preorder':
      return 'Bajo pedido';
    case 'out_of_stock':
      return 'Agotado';
    case 'available':
    default:
      return 'Disponible';
  }
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'confirmed':
      return 'Confirmado';
    case 'preparing':
      return 'En preparación';
    case 'shipped':
      return 'Enviado';
    case 'completed':
      return 'Entregado';
    case 'cancelled':
      return 'Cancelado';
    case 'pending':
    default:
      return 'Pendiente';
  }
}

export function toAbsoluteMediaUrl(
  rawUrl: string | undefined,
  config?: CatalogConfig
): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.startsWith('data:')) {
    return '';
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const mediaUrl = new URL(trimmed);
      if (mediaUrl.pathname.startsWith('/storage/v1/object/public/catalog-media/')) {
        // Normalize legacy rows that accidentally saved the app domain as the
        // storage host. Public catalog objects live on the Supabase Storage host.
        mediaUrl.protocol = 'https:';
        mediaUrl.host = 'uozukxwezkqpfhjlzwjz.supabase.co';
        return mediaUrl.toString();
      }
    } catch {
      return '';
    }
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    let origin = getShareableOrigin();
    if (config?.publicCatalogUrl) {
      try {
        origin = new URL(getEffectivePublicUrl(config)).origin;
      } catch {
        // Keep shareable origin fallback
      }
    }
    return origin ? `${origin.replace(/\/+$/, '')}${trimmed}` : trimmed;
  }
  return '';
}

export function buildOrderTrackingUrl(
  config: CatalogConfig,
  orderId: string,
  storeSlug?: string
): string {
  // Customer-facing order links must always resolve to the public store route.
  // The configured catalog URL may be only the app root or a legacy preview URL.
  const slug = (storeSlug || '').trim().toLowerCase();
  if (/^[a-z0-9-]{3,60}$/.test(slug)) {
    // A path-based deep link survives iOS Safari/WhatsApp in-app browser
    // query-string handling and is routed explicitly by App.tsx.
    return `https://whatsshop.app/seguimiento/${encodeURIComponent(slug)}/${encodeURIComponent(orderId)}`;
  }
  const base = getEffectivePublicUrl(config).split('?')[0].replace(/\/+$/, '');
  return `${base}?pedido=${encodeURIComponent(orderId)}`;
}

export function buildWhatsAppCatalogUrl(config: CatalogConfig): string {
  const trimmed = config.whatsappCatalogUrl.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `https://wa.me/c/${sanitizePhoneDigits(config.whatsappNumber)}`;
}

function getCategoryDataLabel(category: string | undefined, key: string): string {
  const field = getCategoryExperience(category || '').fields.find((item) => item.key === key);
  return field?.label || key.replace(/_/g, ' ');
}

export interface RestaurantExtraOption { name: string; price: number }

export function parseRestaurantExtras(raw: string | undefined): RestaurantExtraOption[] {
  return (raw || '').split(/[\n,;]+/).map((line) => {
    const separator = line.indexOf(':');
    if (separator < 1) return null;
    const name = line.slice(0, separator).trim();
    const priceText = line.slice(separator + 1).replace(/[^0-9.]/g, '');
    const price = Number(priceText);
    return name && Number.isFinite(price) && price >= 0 ? { name, price } : null;
  }).filter((item): item is RestaurantExtraOption => item !== null);
}

export function buildSingleProductWhatsAppUrl(
  config: CatalogConfig,
  product: CatalogProduct,
  variant: string,
  quantity: number,
  selectedImageUrl?: string
): string {
  const digits = sanitizePhoneDigits(config.whatsappNumber);
  const priceText = config.showPrices
    ? ` (${formatPrice(product.price * quantity, config.currency)})`
    : '';
  const variantText = variant ? ` — Opción: ${variant}` : '';
  const skuText = config.showSku && product.sku ? ` [${product.sku}]` : '';
  const imageLink = toAbsoluteMediaUrl(selectedImageUrl || product.imageUrl, config);
  const lines = [
    config.orderGreeting || 'Hola, te escribo desde tu catálogo:',
    '',
    `• ${quantity}x ${product.name}${variantText}${skuText}${priceText}`,
  ];
  if (product.categoryData) {
    for (const [key, value] of Object.entries(product.categoryData)) {
      if (['optionGroups', 'extras', 'menuItemType', 'menuSection', 'linkedExtraProductIds'].includes(key)) continue;
      const cleanValue = String(value || '').trim();
      if (cleanValue) lines.push(`  ${getCategoryDataLabel(config.storeCategory, key)}: ${cleanValue}`);
    }
  }
  if (imageLink) {
    lines.push(`  Foto del artículo: ${imageLink}`);
  }
  lines.push('', '¿Me confirmas disponibilidad, condiciones y próximos pasos?');
  return `https://wa.me/${digits}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export interface OrderCustomerDetails {
  name: string;
  phone: string;
  address: string;
  paymentMethod: string;
  shippingMethod?: string;
  shippingFee?: number;
  deliveryProvider?: 'store' | 'ober';
  notes: string;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
  oberDeliveryFee?: number;
  oberDeliveryCurrency?: string;
  oberDeliveryDistanceMeters?: number;
}

export function buildOrderSummaryText(
  config: CatalogConfig,
  cartItems: CartItem[],
  products: CatalogProduct[],
  customer: OrderCustomerDetails,
  trackingUrl?: string,
  paymentProofUrl?: string
): string {
  const lines: string[] = [
    config.orderGreeting || 'Hola, te comparto mi pedido desde el catálogo web:',
    '',
  ];

  let total = 0;
  for (const item of cartItems) {
    const product = products.find((p) => p.id === item.productId);
    if (!product) continue;
    const selectedExtras = parseRestaurantExtras(product.categoryData?.extras).filter((extra) => (item.selectedExtras || []).includes(extra.name));
    const configuredOptions = getRestaurantSelectedOptions(product.categoryData?.optionGroups, item.selectedExtras || []);
    const linkedProductExtras = Array.from(new Set((item.selectedExtras || []).filter(value => value.startsWith('linked-product-extra::'))))
      .map(value => products.find(extra => extra.id === value.slice('linked-product-extra::'.length)))
      .filter((extra): extra is CatalogProduct => Boolean(extra));
    const optionKeys = (item.selectedExtras || []).filter(value => value.startsWith('restaurant-option::')).map(value => value.slice('restaurant-option::'.length));
    const extrasUnit = selectedExtras.reduce((sum, extra) => sum + extra.price, 0) + getRestaurantSelectionPrice(parseRestaurantOptionGroups(product.categoryData?.optionGroups), optionKeys) + linkedProductExtras.reduce((sum, extra) => sum + extra.price, 0);
    const selectedBasePrice = getRestaurantUnitBasePrice(product.price, product.categoryData?.optionGroups, item.selectedExtras || []);
    const subtotal = (selectedBasePrice + extrasUnit) * item.quantity;
    total += subtotal;
    const variantStr = item.variant ? ` (${item.variant})` : '';
    const skuStr = config.showSku && product.sku ? ` [${product.sku}]` : '';
    const priceStr = config.showPrices
      ? ` — ${formatPrice(subtotal, config.currency)}`
      : '';
    lines.push(`• ${item.quantity}x ${product.name}${variantStr}${skuStr}${priceStr}`);
    for (const extra of [...selectedExtras, ...configuredOptions, ...linkedProductExtras]) lines.push(`  + ${extra.name}: ${formatPrice(extra.price * item.quantity, config.currency)}`);
    if (product.categoryData) {
      for (const [key, value] of Object.entries(product.categoryData)) {
        if (key === 'optionGroups' || key === 'extras' || key === 'linkedExtraProductIds') continue;
        const cleanValue = String(value || '').trim();
        if (cleanValue) lines.push(`  ${getCategoryDataLabel(config.storeCategory, key)}: ${cleanValue}`);
      }
    }
    const imageLink = toAbsoluteMediaUrl(product.imageUrl, config);
    if (imageLink) {
      lines.push(`  Foto: ${imageLink}`);
    }
  }

  if (customer.shippingFee && customer.shippingFee > 0) {
    total += customer.shippingFee;
    lines.push(`Envío: ${formatPrice(customer.shippingFee, config.currency)}`);
  }

  lines.push('');
  if (config.showPrices) {
    lines.push(`Total estimado: ${formatPrice(total, config.currency)}`);
  }

  if (customer.name.trim()) {
    lines.push(`Cliente: ${customer.name.trim()}`);
  }
  if (customer.phone.trim()) {
    lines.push(`Teléfono: ${customer.phone.trim()}`);
  }
  if (customer.address.trim()) {
    lines.push(`Entrega: ${customer.address.trim()}`);
  }
  if (customer.paymentMethod.trim()) {
    lines.push(customer.deliveryProvider === 'ober' ? `Pago de productos al comercio: ${customer.paymentMethod.trim()}` : `Pago: ${customer.paymentMethod.trim()}`);
    if (paymentProofUrl) lines.push(`Comprobante de pago: ${paymentProofUrl}`);
  }
  if (customer.deliveryProvider === 'ober') {
    lines.push('Entrega solicitada: OBER (sujeta a confirmación del comercio y disponibilidad de conductor).');
    if (Number.isFinite(customer.oberDeliveryFee) && Number(customer.oberDeliveryFee) >= 0) {
      lines.push(`Tarifa estimada de OBER: ${formatPrice(Number(customer.oberDeliveryFee), (customer.oberDeliveryCurrency as CurrencyCode) || config.currency)}.`);
      if (Number.isFinite(customer.oberDeliveryDistanceMeters)) lines.push(`Distancia estimada: ${(Number(customer.oberDeliveryDistanceMeters) / 1000).toFixed(1)} km.`);
    }
    lines.push('IMPORTANTE: el delivery de OBER se paga directamente al conductor al recibir el pedido. No pagar esta tarifa al comercio. El pago al comercio corresponde únicamente a los productos.');
  } else if (customer.shippingMethod?.trim()) {
    lines.push(`Método de envío: ${customer.shippingMethod.trim()}`);
  }
  if (customer.notes.trim()) {
    lines.push(`Notas: ${customer.notes.trim()}`);
  }
  if (trackingUrl) {
    lines.push('');
    lines.push(`Seguir estado del envío: ${trackingUrl}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppOrderUrl(
  config: CatalogConfig,
  cartItems: CartItem[],
  products: CatalogProduct[],
  customer: OrderCustomerDetails,
  trackingUrl?: string,
  paymentProofUrl?: string
): string {
  const digits = sanitizePhoneDigits(config.whatsappNumber);
  const message = buildOrderSummaryText(config, cartItems, products, customer, trackingUrl, paymentProofUrl);
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function parseBulkWhatsAppCatalogText(
  rawText: string,
  fallbackImage: string
): CatalogProduct[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed: CatalogProduct[] = [];
  const baseStamp = Date.now();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Skip obvious CSV headers
    if (
      i === 0 &&
      /^(nombre|producto|title|name)[,;|]/i.test(line)
    ) {
      continue;
    }

    // Format 1: Pipe, semicolon, or CSV delimited -> Name | Price | Category | Description | Variants
    if (line.includes('|') || line.includes(';') || (line.match(/,/g)?.length ?? 0) >= 2) {
      const separator = line.includes('|') ? '|' : line.includes(';') ? ';' : ',';
      const parts = line.split(separator).map((p) => p.trim());
      const name = parts[0];
      if (!name) continue;
      const rawPrice = (parts[1] || '0').replace(/[^0-9.]/g, '');
      const price = Number.parseFloat(rawPrice) || 0;
      const category = parts[2] || 'General';
      const description =
        parts[3] || 'Artículo importado desde tu catálogo de WhatsApp.';
      const variants = parts[4]
        ? parts[4]
            .split('/')
            .map((v) => v.trim())
            .filter(Boolean)
        : ['Estándar'];

      parsed.push({
        id: `imp-${baseStamp}-${i}`,
        name,
        price,
        category,
        description,
        imageUrl: fallbackImage,
        variants,
        sku: `WA-${String(parsed.length + 1).padStart(3, '0')}`,
        stockStatus: 'available',
        featured: false,
      });
      continue;
    }

    // Format 2: Free-form line with price e.g. "Camisa Polo Negra C$ 650" or "Zapatos Deportivos - $45"
    const priceMatch = line.match(/(?:C\$|\$|NIO|USD)?\s*(\d+(?:[.,]\d{1,2})?)\s*$/i);
    if (priceMatch) {
      const cleanName = line
        .slice(0, priceMatch.index)
        .replace(/[-–:|•]+$/, '')
        .trim();
      const priceVal = Number.parseFloat(priceMatch[1].replace(',', '.')) || 0;
      if (cleanName) {
        parsed.push({
          id: `imp-${baseStamp}-${i}`,
          name: cleanName,
          price: priceVal,
          category: 'Catálogo WhatsApp',
          description: 'Artículo importado desde texto de WhatsApp.',
          imageUrl: fallbackImage,
          variants: ['Estándar'],
          sku: `WA-${String(parsed.length + 1).padStart(3, '0')}`,
          stockStatus: 'available',
          featured: false,
        });
        continue;
      }
    }

    // Format 3: Simple product title per line
    parsed.push({
      id: `imp-${baseStamp}-${i}`,
      name: line.replace(/^[•\-*]\s*/, ''),
      price: 0,
      category: 'Catálogo WhatsApp',
      description: 'Edita el precio, foto y detalles desde el editor de productos.',
      imageUrl: fallbackImage,
      variants: ['Estándar'],
      sku: `WA-${String(parsed.length + 1).padStart(3, '0')}`,
      stockStatus: 'available',
      featured: false,
    });
  }

  return parsed;
}

export async function compressImageFile(file: File, maxDimension = 960): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no compatible.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function escapeCsvCell(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim();
  if (clean.includes(',') || clean.includes('"')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function buildSocialPreviewUrl(
  config: CatalogConfig,
  productId?: string
): string {
  const configuredUrl = new URL(getEffectivePublicUrl(config));
  const pathMatch = configuredUrl.pathname.match(/\/tienda\/([a-z0-9-]{3,60})\/?$/i);
  // Some existing stores still have the Supabase preview endpoint saved as
  // publicCatalogUrl. Read its slug, but never expose that technical URL.
  const legacySlug = configuredUrl.pathname.endsWith('/functions/v1/social-preview')
    ? configuredUrl.searchParams.get('slug')
    : null;
  const slug = (pathMatch?.[1] || legacySlug || '').trim().toLowerCase();

  if (!/^[a-z0-9-]{3,60}$/.test(slug)) {
    return DEFAULT_PUBLIC_APP_ORIGIN;
  }

  // The public WhatsShop domain is served by the Node social server. Its
  // /tienda/:slug route injects store/product Open Graph metadata for crawlers
  // and serves the actual storefront to people. Keep Supabase URLs private.
  // Social crawlers must reach the Render server, which injects per-store/product Open Graph tags.
  // The apex domain remains the canonical public URL; media subdomain serves the preview HTML.
  const shareUrl = new URL(`/tienda/${encodeURIComponent(slug)}`, 'https://media.whatsshop.app');
  if (productId) shareUrl.searchParams.set('producto', productId);
  return shareUrl.toString();
}

export function getEffectivePublicUrl(config: CatalogConfig): string {
  const custom = config.publicCatalogUrl?.trim();
  if (custom && (custom.startsWith('http://') || custom.startsWith('https://'))) {
    if (custom.includes('ais-dev-')) {
      return custom.replace('ais-dev-', 'ais-pre-');
    }

    // Legacy stores may still have the internal Supabase Edge Function URL
    // saved as their public catalog address. Keep that endpoint operational,
    // but never expose it in customer-facing WhatsShop links.
    try {
      const parsed = new URL(custom);
      if (
        parsed.pathname.replace(/\/+$/, '').endsWith('/functions/v1/social-preview') ||
        parsed.hostname.endsWith('.supabase.co') && parsed.pathname.includes('/functions/v1/social-preview')
      ) {
        const slug = (parsed.searchParams.get('slug') || '').trim().toLowerCase();
        if (/^[a-z0-9-]{3,60}$/.test(slug)) {
          return new URL(`/tienda/${encodeURIComponent(slug)}`, DEFAULT_PUBLIC_APP_ORIGIN).toString();
        }
      }
    } catch {
      // Preserve the configured URL if it cannot be parsed as an absolute URL.
    }

    return custom;
  }
  return getShareableOrigin();
}

export function buildPlatformInviteMessage(inviteUrl: string): string {
  return [
    '¡Hola! Te invito a crear tu propia tienda y catálogo digital con pedidos directo a tu WhatsApp.',
    '',
    'Cómo abrir tu tienda en minutos:',
    `1. Entra aquí: ${inviteUrl}`,
    '2. Inicia sesión con Google y agrega tu número de WhatsApp.',
    '3. Personaliza tu tienda con tu logotipo, portada y productos.',
    '4. Comparte tu enlace y recibe pedidos directamente en WhatsApp.',
  ].join('\n');
}

export function buildPlatformInviteWhatsAppUrl(
  inviteUrl: string,
  targetPhone?: string,
  customMessage?: string
): string {
  const message = (customMessage || '').trim() || buildPlatformInviteMessage(inviteUrl);
  const cleanDigits = (targetPhone || '').replace(/\D/g, '');
  if (cleanDigits.length >= 7) {
    return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(message)}`;
  }
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppWelcomeSnippet(
  config: CatalogConfig,
  publicUrl: string
): string {
  return [
    `¡Hola! Gracias por escribir a *${config.storeName}*.`,
    'Aquí puedes ver nuestro catálogo completo actualizado con precios, fotos y hacer tu pedido directo:',
    publicUrl,
    '',
    'Si buscas algo específico, dime qué necesitas y con gusto te atiendo.',
  ].join('\n');
}

export function buildWhatsAppShareCatalogUrl(
  config: CatalogConfig,
  publicUrl: string
): string {
  const text = `Mira el catálogo de *${config.storeName}* y haz tu pedido directo por WhatsApp:\n${publicUrl}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildMetaCommerceCsv(
  config: CatalogConfig,
  products: CatalogProduct[],
  baseUrl: string
): string {
  const header = [
    'id',
    'title',
    'description',
    'availability',
    'condition',
    'price',
    'link',
    'image_link',
    'brand',
  ];

  const cleanBase = (baseUrl || getEffectivePublicUrl(config)).replace(/\/+$/, '');
  const currency = config.currency;
  const rows = products.map((product) => {
    const availability =
      product.stockStatus === 'out_of_stock'
        ? 'out of stock'
        : product.stockStatus === 'preorder'
          ? 'available for order'
          : 'in stock';

    const price = Number(product.price);
    const priceStr = Math.max(0, Number.isFinite(price) ? price : 0).toFixed(2) + ' ' + currency;
    // The public storefront reads ?producto=<id> and opens the matching product.
    const productLink = buildSocialPreviewUrl(config, product.id);
    const rawImage = (product.imageUrl || product.galleryUrls?.[0] || '').trim();
    const imageLink = toAbsoluteMediaUrl(rawImage, config);

    return [
      product.sku || product.id,
      product.name,
      product.description || product.name,
      availability,
      'new',
      priceStr,
      productLink || (cleanBase + '/#catalogo'),
      imageLink,
      config.storeName || 'Tienda',
    ].map((value) => escapeCsvCell(String(value ?? '')));
  });

  // UTF-8 BOM and CRLF keep accents and rows compatible with spreadsheet importers.
  return '\uFEFF' + [header, ...rows].map((row) => row.join(',')).join('\r\n');
}
