import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StorefrontImageCarouselConfig } from '../types/catalog';

interface Props { config: StorefrontImageCarouselConfig; storeName: string; }

export function StorefrontImageCarousel({ config, storeName }: Props) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!config.autoplay || config.images.length < 2) return;
    const timer = window.setInterval(() => setActive(current => (current + 1) % config.images.length), 5000);
    return () => window.clearInterval(timer);
  }, [config.autoplay, config.images.length]);
  const images = (config.images || []).slice(0, 4);
  if (!config.enabled || images.length === 0) return null;
  const ratio = config.ratio === '16:7' ? '16 / 7' : config.ratio === '4:3' ? '4 / 3' : config.ratio === '1:1' ? '1 / 1' : '16 / 9';
  const radius = config.radius === 'none' ? '0px' : config.radius === 'small' ? '8px' : config.radius === 'large' ? '28px' : '16px';
  const move = (delta: number) => setActive(current => (current + delta + images.length) % images.length);
  return <section aria-label={`Galería de ${storeName}`} className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
    <div className="relative w-full overflow-hidden" style={{ aspectRatio: ratio, backgroundColor: config.backgroundColor || '#f3f4f6', borderRadius: radius }}>
      {images.map((image,index)=><img key={image.url} src={image.url} alt={image.alt || `Imagen ${index+1} de ${storeName}`} loading={index===0?'eager':'lazy'} decoding="async" className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 ${index===active?'opacity-100':'pointer-events-none opacity-0'}`} />)}
      {images.length > 1 && <>
        <button type="button" onClick={()=>move(-1)} aria-label="Imagen anterior" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white shadow-lg"><ChevronLeft className="h-5 w-5"/></button>
        <button type="button" onClick={()=>move(1)} aria-label="Imagen siguiente" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/55 p-2 text-white shadow-lg"><ChevronRight className="h-5 w-5"/></button>
        <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/40 px-3 py-2">{images.map((image,index)=><button key={image.url} type="button" aria-label={`Ver imagen ${index+1}`} aria-current={index===active} onClick={()=>setActive(index)} className={`h-2.5 rounded-full transition-all ${index===active?'w-6 bg-white':'w-2.5 bg-white/60'}`}/>)}</div>
      </>}
    </div>
  </section>;
}
