import { useEffect, useMemo, useState } from 'react';
import type { HeroImageTransition } from '../types/catalog';
import {
  getHeroTransitionDefinition,
  getNextHeroSlideIndex,
  normalizeHeroSlides,
  normalizeHeroTransition,
} from '../utils/heroSlideshow';
import fallbackHeroImage from '../assets/images/hero_catalog_showcase_1795556693694.jpg';

interface Props {
  images: readonly string[];
  storeName: string;
  transition?: HeroImageTransition;
  intervalSeconds?: number;
  imagePosition: string;
  overlay: number;
}

export function StorefrontHeroSlideshow({
  images,
  storeName,
  transition: requestedTransition = 'fade',
  intervalSeconds = 5,
  imagePosition,
  overlay,
}: Props) {
  const slides = useMemo(() => normalizeHeroSlides(images), [images]);
  const signature = slides.join('\n');
  const transition = normalizeHeroTransition(requestedTransition);
  const interval = Math.max(3, Math.min(10, intervalSeconds || 5));
  const definition = getHeroTransitionDefinition(transition);
  const [current, setCurrent] = useState(slides[0] || fallbackHeroImage);
  const [previous, setPrevious] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [preloadRetry, setPreloadRetry] = useState(0);

  // Never render a removed slide while effects synchronize state after a replacement.
  const visibleCurrent = slides.includes(current) ? current : slides[0] || fallbackHeroImage;
  const visiblePrevious = previous && slides.includes(previous) ? previous : null;

  useEffect(() => {
    setCurrent(slides[0] || fallbackHeroImage);
    setPrevious(null);
    setRevision((value) => value + 1);
  }, [signature]);

  useEffect(() => {
    setPrevious(null);
  }, [transition]);

  useEffect(() => {
    if (slides.length <= 1) return;

    let cancelled = false;
    const currentIndex = slides.indexOf(visibleCurrent);
    const next = slides[getNextHeroSlideIndex(currentIndex, slides.length)];
    const preloader = new Image();
    preloader.decoding = 'async';
    const nextReady = new Promise<void>((resolve, reject) => {
      preloader.onload = () => resolve();
      preloader.onerror = () => reject(new Error('No se pudo precargar la siguiente portada'));
    });
    preloader.src = next;

    const timer = window.setTimeout(() => {
      void nextReady.then(() => {
        if (cancelled) return;
        setPrevious(visibleCurrent);
        setCurrent(next);
        setRevision((value) => value + 1);
      }).catch(() => {
        // Keep the valid current image visible and retry later instead of
        // exposing the panel background behind a broken slide.
        if (!cancelled) setPreloadRetry((value) => value + 1);
      });
    }, interval * 1000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      preloader.onload = null;
      preloader.onerror = null;
    };
  }, [visibleCurrent, interval, preloadRetry, signature]);

  useEffect(() => {
    if (visiblePrevious === null) return;
    const timer = window.setTimeout(() => setPrevious(null), definition.durationMs + 120);
    return () => window.clearTimeout(timer);
  }, [visibleCurrent, visiblePrevious, revision, definition.durationMs]);

  const isTransitioning = visiblePrevious !== null && visiblePrevious !== visibleCurrent;
  const imageStyle = {
    objectPosition: imagePosition,
    filter: `brightness(${1 - overlay / 100})`,
  };
  const fallback = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    if (image.src !== fallbackHeroImage) image.src = fallbackHeroImage;
  };

  return (
    <div
      className="pointer-events-none absolute inset-0 h-full w-full select-none overflow-hidden"
      data-hero-transition={transition}
      data-hero-slide-count={slides.length}
      aria-label={`Imágenes de portada de ${storeName}`}
    >
      <style>{`
        @keyframes storefront-hero-fade-out { from { opacity: 1; } to { opacity: 0; } }
        @keyframes storefront-hero-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes storefront-hero-slide-in {
          from { transform: translate3d(100%, 0, 0); }
          to { transform: translate3d(0, 0, 0); }
        }
        @keyframes storefront-hero-slide-out {
          from { transform: translate3d(0, 0, 0); }
          to { transform: translate3d(-100%, 0, 0); }
        }
        @keyframes storefront-hero-zoom-in {
          from { opacity: 0; transform: scale(1.06); }
          to { opacity: 1; transform: scale(1); }
        }
      `}</style>

      {isTransitioning && (
        <div
          key={`previous-${visiblePrevious}-${revision}-${transition}`}
          className={`absolute inset-0 h-full w-full overflow-hidden storefront-hero-animated-layer`}
          style={{
            animationName: definition.outgoingAnimation ?? undefined,
            animationDuration: `${definition.durationMs}ms`,
            animationTimingFunction: 'cubic-bezier(.4, 0, .2, 1)',
            animationFillMode: 'both',
            willChange: transition === 'slide' ? 'transform' : 'opacity',
          }}
          aria-hidden="true"
        >
          <img
            src={visiblePrevious}
            alt=""
            loading="eager"
            decoding="async"
            draggable={false}
            onError={fallback}
            className="absolute inset-0 block h-full w-full object-cover"
            style={{ objectPosition: imagePosition, filter: 'blur(26px) saturate(1.08)', opacity: 0.42, transform: 'scale(1.12)' }}
          />
          <img
            src={visiblePrevious || fallbackHeroImage}
            alt=""
            loading="eager"
            decoding="async"
            draggable={false}
            onError={fallback}
            className="relative z-10 block h-full w-full object-cover"
            style={imageStyle}
          />
        </div>
      )}

      <div
        key={`current-${visibleCurrent}-${revision}-${transition}`}
        className={`absolute inset-0 h-full w-full overflow-hidden ${isTransitioning ? 'storefront-hero-animated-layer' : ''}`}
        style={isTransitioning ? {
          animationName: definition.incomingAnimation,
          animationDuration: `${definition.durationMs}ms`,
          animationTimingFunction: transition === 'slide' ? 'cubic-bezier(.4, 0, .2, 1)' : 'ease-in-out',
          animationFillMode: 'both',
          willChange: transition === 'slide' ? 'transform' : 'opacity, transform',
        } : undefined}
      >
        <img
          src={visibleCurrent}
          alt={`Imagen principal de ${storeName}`}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={fallback}
          className="absolute inset-0 block h-full w-full object-cover"
          style={{ objectPosition: imagePosition, filter: 'blur(26px) saturate(1.08)', opacity: 0.42, transform: 'scale(1.12)' }}
        />
        <img
          src={current}
          alt={`Imagen principal de ${storeName}`}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          draggable={false}
          onError={fallback}
          className="relative z-10 block h-full w-full object-cover"
          style={imageStyle}
        />
      </div>
    </div>
  );
}
