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

  if (!config.enabled || images.length === 0) return null;
  const radius = config.radius === 'none' ? '0px' : config.radius === 'small' ? '10px' : config.radius === 'large' ? '24px' : '16px';
  const move = (delta: number) => setActive(current => (current + delta + images.length) % images.length);

  return (
    <section aria-label={`Galería de presentación de ${storeName}`} className="mx-auto w-full min-w-0 max-w-[1040px] px-4 py-4 sm:px-6 sm:py-5">
      <div className="relative mx-auto w-full min-w-0 overflow-hidden border border-black/[0.06] shadow-[0_12px_35px_rgba(20,35,24,.08)]" style={{ height: 'clamp(132px, 20vw, 220px)', backgroundColor: config.backgroundColor || '#f3f4f6', borderRadius: radius }}>
        <div className="flex h-full w-full transition-transform duration-700 ease-in-out motion-reduce:transition-none" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
          {images.map((image, index) => (
            <div key={image.url} className="relative flex h-full min-w-full shrink-0 items-center justify-center px-2 py-2 sm:px-4 sm:py-3">
              <img src={image.url} alt={image.alt || `Imagen ${index + 1} de ${storeName}`} loading={index === active ? 'eager' : 'lazy'} decoding="async" className="h-full w-full object-contain" />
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
      </div>
      {images.length > 2 && <p className="sr-only" aria-live="off">El carrusel avanza automáticamente.</p>}
    </section>
  );
}
