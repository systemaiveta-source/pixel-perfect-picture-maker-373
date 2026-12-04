import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StorefrontImageCarouselConfig } from '../types/catalog';

interface Props { config: StorefrontImageCarouselConfig; storeName: string; }

export function StorefrontImageCarousel({ config, storeName }: Props) {
  const images = (Array.isArray(config.images) ? config.images : [])
    .map((entry: any) => {
      const url = typeof entry === 'string'
        ? entry
        : entry?.url || entry?.imageUrl || entry?.image_url || entry?.src || entry?.publicUrl;
      return typeof url === 'string' ? { url: url.trim(), alt: typeof entry === 'object' ? entry?.alt : undefined } : null;
    })
    .filter((entry): entry is { url: string; alt?: string } => Boolean(entry?.url))
    .slice(0, 4);
  const defaultSlides = [
    { eyebrow: 'PROMOCIONES DE LA TIENDA', title: 'Ofertas especiales', description: 'Destaca aquí tus descuentos y promociones para tus clientes.', symbol: '🏷️', accent: 'from-emerald-950 via-emerald-800 to-green-600' },
    { eyebrow: 'NOVEDADES Y PRODUCTOS', title: 'Descubre lo nuevo', description: 'Presenta tus productos favoritos y las novedades de tu comercio.', symbol: '🛍️', accent: 'from-slate-950 via-slate-800 to-emerald-700' },
    { eyebrow: 'LO MEJOR DE LA TIENDA', title: 'Productos destacados', description: 'Este espacio está listo para que subas tus propias imágenes promocionales.', symbol: '✨', accent: 'from-teal-950 via-teal-800 to-lime-700' },
  ];
  const slideCount = images.length || defaultSlides.length;
  const [active, setActive] = useState(0);
  const autoplay = true;

  useEffect(() => {
    if (!autoplay || slideCount < 2) return;
    const timer = window.setInterval(() => {
      setActive(current => (current + 1) % slideCount);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [autoplay, slideCount]);

  useEffect(() => {
    setActive(current => Math.min(current, Math.max(0, slideCount - 1)));
  }, [slideCount]);

  if (!config.enabled) return null;
  const radius = config.radius === 'none' ? '0px' : config.radius === 'small' ? '10px' : config.radius === 'large' ? '24px' : '16px';
  const move = (delta: number) => setActive(current => (current + delta + slideCount) % slideCount);

  return (
    <section aria-label={`Galería de presentación de ${storeName}`} className="mx-auto w-full min-w-0 max-w-[760px] px-3 py-1.5 sm:px-4 sm:py-2">
      <div className="relative mx-auto h-[clamp(104px,19vw,132px)] w-full min-w-0 overflow-hidden border border-black/[0.07] shadow-[0_4px_14px_rgba(20,35,24,.09)] ring-1 ring-black/[0.025] sm:h-[clamp(116px,13vw,140px)]" style={{ backgroundColor: config.backgroundColor || '#f3f4f6', borderRadius: radius }}>
        <div className="flex h-full w-full transition-transform duration-[900ms] ease-in-out motion-reduce:transition-none" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
          {images.length > 0 ? images.map((image, index) => (
            <div key={image.url} className="relative h-full min-w-full shrink-0 overflow-hidden" style={{ backgroundColor: config.backgroundColor || '#f3f4f6' }}>
              <img
                src={image.url}
                alt=""
                aria-hidden="true"
                loading="eager"
                decoding="async"
                referrerPolicy="no-referrer"
                className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center opacity-75 blur-xl"
              />
              <img
                src={image.url}
                alt={image.alt || `Imagen ${index + 1} de ${storeName}`}
                loading="eager"
                decoding="async"
                fetchPriority={index === 0 ? 'high' : 'auto'}
                referrerPolicy="no-referrer"
                draggable={false}
                onError={(event) => {
                  event.currentTarget.dataset.loadError = 'true';
                  console.error('No se pudo cargar la imagen del carrusel:', image.url);
                }}
                className="absolute inset-0 z-[1] block h-full w-full object-contain object-center"
              />
            </div>
          )) : defaultSlides.map((slide) => (
            <div key={slide.title} className={`relative flex h-full min-w-full shrink-0 items-center overflow-hidden bg-gradient-to-r ${slide.accent} px-4 py-3 text-white sm:px-8 sm:py-4`}>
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
        {slideCount > 1 && <>
          <button type="button" onClick={() => move(-1)} aria-label="Imagen anterior" className="absolute left-1.5 top-1/2 -translate-y-1/2 rounded-full border border-white/35 bg-black/45 p-1 text-white shadow backdrop-blur-sm transition hover:bg-black/65 sm:left-2 sm:p-1.5"><ChevronLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" /></button>
          <button type="button" onClick={() => move(1)} aria-label="Imagen siguiente" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full border border-white/35 bg-black/45 p-1 text-white shadow backdrop-blur-sm transition hover:bg-black/65 sm:right-2 sm:p-1.5"><ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" /></button>
          <div className="absolute bottom-1.5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/40 px-2 py-1 backdrop-blur-sm">
            {Array.from({ length: slideCount }, (_, index) => <button key={index} type="button" aria-label={`Ver imagen ${index + 1}`} aria-current={index === active} onClick={() => setActive(index)} className={`h-1.5 rounded-full transition-all ${index === active ? 'w-5 bg-white' : 'w-1.5 bg-white/65'}`} />)}
          </div>
        </>}
      </div>
      {images.length > 2 && <p className="sr-only" aria-live="off">El carrusel avanza automáticamente.</p>}
    </section>
  );
}
