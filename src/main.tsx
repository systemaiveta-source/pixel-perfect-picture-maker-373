import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PwaInstallPrompt, StoreAppBrandingProvider } from './components/PwaInstallPrompt';
import { ThemeToggle } from './components/ThemeToggle';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Capture Chrome's install event before React mounts. The browser can emit
// beforeinstallprompt early; a component useEffect may otherwise miss it.
type WhatsShopInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};
declare global {
  interface Window {
    __whatsShopInstallPrompt?: WhatsShopInstallPromptEvent;
  }
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  window.__whatsShopInstallPrompt = event as WhatsShopInstallPromptEvent;
  window.dispatchEvent(new Event('whatsshop-installprompt-ready'));
});
window.addEventListener('appinstalled', () => {
  window.__whatsShopInstallPrompt = undefined;
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // When an already-controlled page receives the newly deployed worker,
    // reload once so the user immediately runs the new application bundle.
    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // Check immediately, periodically, and whenever the installed PWA
        // returns to the foreground. This avoids requiring users to clear cache.
        const checkForUpdate = () => registration.update().catch((error) => {
          console.warn('WhatsShop update check failed:', error);
        });
        void checkForUpdate();
        window.setInterval(checkForUpdate, 60_000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void checkForUpdate();
        });
        window.addEventListener('pageshow', () => void checkForUpdate());
      })
      .catch((error) => {
        console.error('WhatsShop service worker registration failed:', error);
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <StoreAppBrandingProvider>
      <App />
      <PwaInstallPrompt />
      <ThemeToggle />
    </StoreAppBrandingProvider>
  </ErrorBoundary>
);
