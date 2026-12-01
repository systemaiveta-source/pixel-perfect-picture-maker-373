import { useEffect } from 'react';
import { searchMetadata } from '../utils/searchMetadata';

export function useSearchMetadata(path: string) {
  useEffect(() => {
    const metadata = searchMetadata(path);
    const setMeta = (attribute: 'name' | 'property', key: string, content: string) => {
      let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"]`);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attribute, key);
        document.head.appendChild(element);
      }
      element.content = content;
    };
    setMeta('name', 'robots', metadata.indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow');
    // Store pages already own product/store titles, photos and canonical URLs.
    if (metadata.isStore) return;
    document.title = metadata.title;
    setMeta('name', 'description', metadata.description);
    setMeta('property', 'og:title', metadata.title);
    setMeta('property', 'og:description', metadata.description);
    setMeta('property', 'og:type', 'website');
    setMeta('property', 'og:url', metadata.canonical);
    setMeta('name', 'twitter:title', metadata.title);
    setMeta('name', 'twitter:description', metadata.description);
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = metadata.canonical;
  }, [path]);
}