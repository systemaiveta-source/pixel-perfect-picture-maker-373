export interface StoreAppIdentity {
  storeName: string;
  slug: string;
  tagline?: string;
}

export interface StoreAppIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

export function buildStoreAppManifest(
  identity: StoreAppIdentity,
  origin: string,
  icons: StoreAppIcon[]
) {
  // Keep start_url inside the exact store scope. A missing trailing slash here
  // previously put start_url outside scope (which makes Chrome treat the page
  // like a browser shortcut instead of a properly scoped store PWA).
  const storeUrl = new URL(
    `/tienda/${encodeURIComponent(identity.slug)}/`,
    origin
  ).toString();
  const storeName = identity.storeName.trim() || 'Tienda WhatsShop';

  return {
    id: storeUrl,
    name: storeName,
    short_name: storeName.slice(0, 24),
    description:
      identity.tagline?.trim() ||
      `Catálogo digital de ${storeName} con pedidos por WhatsApp.`,
    lang: 'es',
    start_url: storeUrl,
    // Give every store its own isolated install scope so one shop's PWA does not
    // open or claim another shop's catalog.
    scope: storeUrl,
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#FAF9F6',
    theme_color: '#1B5E3A',
    icons,
  };
}

export function getStoreImageMime(rawUrl: string): string {
  if (rawUrl.startsWith('data:image/png')) return 'image/png';
  if (rawUrl.startsWith('data:image/webp')) return 'image/webp';
  if (rawUrl.startsWith('data:image/svg+xml')) return 'image/svg+xml';
  const pathname = rawUrl.split('?')[0].toLowerCase();
  if (pathname.endsWith('.png')) return 'image/png';
  if (pathname.endsWith('.webp')) return 'image/webp';
  if (pathname.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

export async function createStorePngIcons(
  logoUrl: string
): Promise<StoreAppIcon[]> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = logoUrl;
  await image.decode();

  return [192, 512].map((size) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar el ícono de la tienda.');

    // A safe inset keeps the complete store logo visible in both square and
    // maskable home-screen icon shapes without cropping its edges.
    context.fillStyle = '#FAF9F6';
    context.fillRect(0, 0, size, size);
    const inset = Math.round(size * 0.1);
    const available = size - inset * 2;
    const scale = Math.min(available / image.naturalWidth, available / image.naturalHeight);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.drawImage(
      image,
      Math.round((size - width) / 2),
      Math.round((size - height) / 2),
      width,
      height
    );

    return {
      src: canvas.toDataURL('image/png'),
      sizes: `${size}x${size}`,
      type: 'image/png',
      purpose: 'any maskable',
    };
  });
}
