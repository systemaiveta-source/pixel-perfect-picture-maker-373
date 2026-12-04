import type { StorefrontImageCarouselConfig } from '../types/catalog';

interface Props { config: StorefrontImageCarouselConfig; storeName: string; }

export function StorefrontImageCarousel({ config, storeName }: Props) {
  const images = (Array.isArray(config.images) ? config.images : [])
    .map((entry: any): { url: string; alt?: string } | null => {
      const url = typeof entry === 'string'
        ? entry
        : entry?.url || entry?.imageUrl || entry?.image_url || entry?.src || entry?.publicUrl;
      return typeof url === 'string'
        ? { url: url.trim(), alt: typeof entry === 'object' && typeof entry?.alt === 'string' ? entry.alt : undefined }
        : null;
    })
    .filter((entry): entry is { url: string; alt?: string } => entry !== null && Boolean(entry.url))
    .slice(0, 5);

  const defaultSlides = [
    { eyebrow: 'PROMOCIONES DE LA TIENDA', title: 'Ofertas especiales', description: 'Destaca aquí tus descuentos y promociones para tus clientes.', symbol: '🏷️', accent: 'from-emerald-950 via-emerald-800 to-green-600' },
    { eyebrow: 'NOVEDADES Y PRODUCTOS', title: 'Descubre lo nuevo', description: 'Presenta tus productos favoritos y las novedades de tu comercio.', symbol: '🛍️', accent: 'from-slate-950 via-slate-800 to-emerald-700' },
    { eyebrow: 'LO MEJOR DE LA TIENDA', title: 'Productos destacados', description: 'Este espacio está listo para que subas tus propias imágenes promocionales.', symbol: '✨', accent: 'from-teal-950 via-teal-800 to-lime-700' },
  ];

  if (!config.enabled) return null;

  const slideCount = images.length || defaultSlides.length;
  const repeatedImages = [...images, ...images];
  const repeatedDefaults = [...defaultSlides, ...defaultSlides];
  const radius = config.radius === 'none' ? '0px' : config.radius === 'small' ? '10px' : config.radius === 'large' ? '24px' : '16px';
  // Each slide occupies 82% of the banner viewport. This lets the next
  // promotion enter before the previous one has fully left, without adding
  // gaps. Duplicating the exact sequence makes the -50% loop seamless.
  const slideViewportWidth = 82;
  const trackWidth = `${slideCount * 2 * slideViewportWidth}%`;
  const slideWidth = `${100 / (slideCount * 2)}%`;
  const duration = `${slideCount * 6.5}s`;

  return (
    <section aria-label={`Promociones de ${storeName}`} className="mx-auto w-full min-w-0 max-w-[760px] px-3 py-1.5 sm:px-4 sm:py-2">
      <style>{`
        @keyframes storefront-billboard-marquee {
          from { transform: translate3d(0, 0, 0); }
          to { transform: translate3d(-50%, 0, 0); }
        }
        .storefront-billboard-track {
          animation-name: storefront-billboard-marquee;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .storefront-billboard-track { animation: none !important; }
        }
      `}</style>
      <div
        className="relative mx-auto h-[clamp(104px,19vw,132px)] w-full min-w-0 overflow-hidden border border-black/[0.07] shadow-[0_4px_14px_rgba(20,35,24,.09)] ring-1 ring-black/[0.025] sm:h-[clamp(116px,13vw,140px)]"
        style={{ backgroundColor: config.backgroundColor || '#f3f4f6', borderRadius: radius }}
      >
        <div
          className="storefront-billboard-track flex h-full will-change-transform"
          style={{ width: trackWidth, animationDuration: duration }}
        >
          {images.length > 0
            ? repeatedImages.map((image, index) => (
                <div
                  key={`${index}-${image.url}`}
                  className="relative h-full shrink-0 overflow-hidden"
                  style={{ flex: `0 0 ${slideWidth}`, backgroundColor: config.backgroundColor || '#f3f4f6' }}
                >
                  <img
                    src={image.url}
                    alt=""
                    aria-hidden="true"
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
                  />
                  <img
                    src={image.url}
                    alt={image.alt || `Imagen promocional ${(index % slideCount) + 1} de ${storeName}`}
                    loading="eager"
                    decoding="async"
                    fetchPriority={index === 0 ? 'high' : 'auto'}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="absolute inset-0 z-[1] block h-full w-full object-contain object-center [image-rendering:auto]"
                  />
                </div>
              ))
            : repeatedDefaults.map((slide, index) => (
                <div
                  key={`${index}-${slide.title}`}
                  className={`relative flex h-full shrink-0 items-center overflow-hidden bg-gradient-to-r ${slide.accent} px-4 py-3 text-white sm:px-8 sm:py-4`}
                  style={{ flex: `0 0 ${slideWidth}` }}
                >
                  <div className="absolute -right-8 -top-12 h-36 w-36 rounded-full border-[16px] border-white/10 sm:-right-10 sm:-top-16 sm:h-48 sm:w-48 sm:border-[20px]" />
                  <div className="absolute -bottom-16 right-1/4 h-32 w-32 rounded-full bg-lime-300/10 blur-2xl sm:-bottom-24 sm:h-40 sm:w-40" />
                  <div className="relative z-10 max-w-[78%] sm:max-w-[72%]">
                    <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-lime-200 sm:text-[10px] sm:tracking-[0.18em]">{slide.eyebrow}</p>
                    <h2 className="mt-1 text-sm font-extrabold leading-tight sm:mt-1 sm:text-xl">{slide.title}</h2>
                    <p className="mt-0.5 text-[10px] font-semibold text-white/90 sm:text-xs">{storeName}</p>
                    <p className="mt-1 line-clamp-1 max-w-lg text-[10px] leading-snug text-white/85 sm:mt-1.5 sm:line-clamp-2 sm:text-xs">{slide.description}</p>
                    <span className="mt-1.5 inline-flex rounded-full bg-lime-300 px-3 py-1 text-[9px] font-bold text-emerald-950 sm:mt-2 sm:px-4 sm:py-1.5 sm:text-[10px]">Personaliza este espacio</span>
                  </div>
                  <div className="absolute bottom-2 right-3 text-3xl opacity-25 sm:bottom-3 sm:right-6 sm:text-5xl" aria-hidden="true">{slide.symbol}</div>
                </div>
              ))}
        </div>
      </div>
    </section>
  );
}
