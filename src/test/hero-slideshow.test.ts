import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  getHeroTransitionDefinition,
  getNextHeroSlideIndex,
  normalizeHeroSlides,
  normalizeHeroTransition,
} from '../utils/heroSlideshow';

test('hero slides always retain a valid fallback and remove empty or duplicate entries', () => {
  assert.deepEqual(
    normalizeHeroSlides([' primera.jpg ', '', 'primera.jpg', 'segunda.jpg'], 'respaldo.jpg'),
    ['primera.jpg', 'segunda.jpg', 'respaldo.jpg'],
  );
  assert.deepEqual(normalizeHeroSlides(['', '  '], 'respaldo.jpg'), ['respaldo.jpg']);
});

test('hero slideshow advances to the preloaded next image and wraps without an empty slot', () => {
  assert.equal(getNextHeroSlideIndex(0, 3), 1);
  assert.equal(getNextHeroSlideIndex(2, 3), 0);
  assert.equal(getNextHeroSlideIndex(0, 1), 0);
});

test('the selector preserves every supported transition and rejects invalid stored values', () => {
  assert.equal(normalizeHeroTransition('fade'), 'fade');
  assert.equal(normalizeHeroTransition('slide'), 'slide');
  assert.equal(normalizeHeroTransition('crossfade'), 'crossfade');
  assert.equal(normalizeHeroTransition('zoom'), 'zoom');
  assert.equal(normalizeHeroTransition('desconocida'), 'fade');
});

test('slide moves both full image layers while fade effects keep the outgoing layer underneath', () => {
  const slide = getHeroTransitionDefinition('slide');
  assert.equal(slide.incomingAnimation, 'storefront-hero-slide-in');
  assert.equal(slide.outgoingAnimation, 'storefront-hero-slide-out');

  for (const transition of ['fade', 'crossfade'] as const) {
    const definition = getHeroTransitionDefinition(transition);
    assert.equal(definition.incomingAnimation, 'storefront-hero-fade-in');
    assert.equal(definition.outgoingAnimation, null);
  }
  assert.notEqual(
    getHeroTransitionDefinition('fade').durationMs,
    getHeroTransitionDefinition('crossfade').durationMs,
  );
});

test('zoom uses its own overlapping entrance rather than the slide animation', () => {
  const zoom = getHeroTransitionDefinition('zoom');
  assert.equal(zoom.incomingAnimation, 'storefront-hero-zoom-in');
  assert.equal(zoom.outgoingAnimation, null);
});
