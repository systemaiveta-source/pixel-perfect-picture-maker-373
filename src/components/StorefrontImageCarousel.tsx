import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StorefrontImageCarouselConfig } from '../types/catalog';

interface Props { config: StorefrontImageCarouselConfig; storeName: string; }

export function StorefrontImageCarousel({ config, storeName }: Props) {
  const images = (config.images || []).slice(0, 4);
  const [active, setActive] = useState(0);
  const autoplay = Boolean(config.autoplay || images.length > 2);

  useEffect(() => {
    if (!autoplay || images.length < 3) return;
    const timer = window.setInterval(() => {
      setActive(current => (current + 1) % images.length);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [autoplay, images.length]);

  useEffect(() => {
    setActive(current => Math.min(current, Math.max(0, images.length - 1)));
  }, [images.length]);

  if (!config.enabled) return null;
  const radius = config.radius === 'none' ? '0px' : config.radius === 'small' ? '10px' : config.radius === 'large' ? '24px' : '16px';
  const move = (delta: number) => setActive(current => (current + delta + images.length) % images.length);

  const ratio = (config.ratio || '16:7').replace(':', ' / ');

  return (
    <section aria-label={`Galería de presentación de ${storeName}`} className="mx-auto w-full min-w-0 max-w-6xl px-3 py-5 sm:px-6 sm:py-7">
      <div className="relative mx-auto w-full min-w-0 overflow-hidden border border-black/[0.07] shadow-[0_16px_42px_rgba(20,35,24,.10)] ring-1 ring-black/[0.025]" style={{ aspectRatio: ratio, backgroundColor: config.backgroundColor || '#f3f4f6', borderRadius: radius }}>
        {images.length === 0 ? (
          <div className="relative flex h-full w-full items-center overflow-hidden bg-gradient-to-r from-emerald-950 via-emerald-800 to-green-600 px-6 py-5 text-white sm:px-10">
            <div className="absolute -right-10 -top-16 h-56 w-56 rounded-full border-[22px] border-white/10" />
            <div className="absolute -bottom-24 right-1/4 h-48 w-48 rounded-full bg-lime-300/10 blur-2xl" />
            <div className="relative z-10 max-w-[78%]">
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lime-200 sm:text-xs">Promociones · Novedades · Destacados</p>
              <h2 className="mt-2 text-xl font-extrabold leading-tight sm:text-3xl">{storeName}</h2>
              <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-white/85 sm:text-sm">Este es tu espacio promocional. Agrega imágenes desde el editor para mostrar ofertas, productos y novedades de tu tienda.</p>
              <span className="mt-3 inline-flex rounded-full bg-lime-300 px-4 py-2 text-[11px] font-bold text-emerald-950 sm:text-xs">Descubre nuestras promociones</span>
            </div>
            <div className="absolute bottom-3 right-4 text-5xl opacity-20 sm:right-8 sm:text-7xl" aria-hidden="true">🛍️</div>
          </div>
        ) : (
          <>
            <div className="flex h-full w-full transition-transform duration-700 ease-in-out motion-reduce:transition-none" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
              {images.map((image, index) => (
                <div key={image.url} className="relative flex h-full min-w-full shrink-0 items-center justify-center p-2 sm:p-4 md:p-5">
                  <img src={image.url} alt={image.alt || `Imagen ${index + 1} de ${storeName}`} loading={index === active ? 'eager' : 'lazy'} decoding="async" className="block h-full w-full object-contain object-center" />
                </div>
              ))}
            </div>
            {images.length > 1 && <>
              <button type="button" onClick={() => move(-1)} aria-label="Imagen anterior" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-white/35 bg-black/45 p-2 text-white shadow-lg backdrop-blur-sm transition hover:bg-black/65 sm:left-3"><ChevronLeft className="h-4 w-4 sm:h-5 sm:w-5" /></button>
              <button type="button" onClick={() => move(1)} aria-label="Imagen siguiente" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-white/35 bg-black/45 p-2 text-white shadow-lg backdrop-blur-sm transition hover:bg-black/65 sm:right-3"><ChevronRight className="h-4 w-4 sm:h-5 sm:w-5" /></button>
              <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/40 px-2.5 py-1.5 backdrop-blur-sm">
                {images.map((image, index) => <button key={image.url} type="button" aria-label={`Ver imagen ${index + 1}`} aria-current={index === active} onClick={() => setActive(index)} className={`h-1.5 rounded-full transition-all ${index === active ? 'w-5 bg-white' : 'w-1.5 bg-white/65'}`} />)}
              </div>
            </>}
          </>
        )}
      </div>
      {images.length > 2 && <p className="sr-only" aria-live="off">El carrusel avanza automáticamente.</p>}
    </section>
  );
}
