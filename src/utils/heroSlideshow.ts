import type { HeroImageTransition } from '../types/catalog';

export interface HeroTransitionDefinition {
  incomingAnimation: 'storefront-hero-fade-in' | 'storefront-hero-slide-in' | 'storefront-hero-zoom-in';
  outgoingAnimation: 'storefront-hero-slide-out' | 'storefront-hero-fade-out';
  durationMs: number;
}

export function normalizeHeroSlides(images: readonly string[] | undefined, fallbackUrl = ''): string[] {
  const unique = new Set<string>();
  for (const image of [...(images || []), fallbackUrl]) {
    const url = typeof image === 'string' ? image.trim() : '';
    if (url) unique.add(url);
    if (unique.size === 10) break;
  }
  return [...unique];
}

export function normalizeHeroTransition(value: unknown): HeroImageTransition {
  return value === 'slide' || value === 'crossfade' || value === 'zoom' ? value : 'fade';
}

export function getNextHeroSlideIndex(currentIndex: number, slideCount: number): number {
  if (slideCount <= 1) return 0;
  const safeCurrent = currentIndex >= 0 && currentIndex < slideCount ? currentIndex : 0;
  return (safeCurrent + 1) % slideCount;
}

export function getHeroTransitionDefinition(transition: HeroImageTransition): HeroTransitionDefinition {
  switch (transition) {
    case 'slide':
      return {
        incomingAnimation: 'storefront-hero-slide-in',
        outgoingAnimation: 'storefront-hero-slide-out',
        durationMs: 900,
      };
    case 'crossfade':
      return {
        incomingAnimation: 'storefront-hero-fade-in',
        outgoingAnimation: 'storefront-hero-fade-out',
        durationMs: 1200,
      };
    case 'zoom':
      return {
        incomingAnimation: 'storefront-hero-zoom-in',
        outgoingAnimation: 'storefront-hero-fade-out',
        durationMs: 1100,
      };
    case 'fade':
    default:
      return {
        incomingAnimation: 'storefront-hero-fade-in',
        outgoingAnimation: 'storefront-hero-fade-out',
        durationMs: 650,
      };
  }
}
