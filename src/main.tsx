import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PwaInstallPrompt, StoreAppBrandingProvider } from './components/PwaInstallPrompt';
import { ThemeToggle } from './components/ThemeToggle';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { UpdateAvailable } from './components/UpdateAvailable';
import './index.css';
import './storefront-product-card-uniform.css';
import './dashboard-theme.css';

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
declare const __WHATSSHOP_BUILD_ID__: string;

window.addEventListener('appinstalled', () => {
  window.__whatsShopInstallPrompt = undefined;
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // A newly activated worker controls every open tab/PWA window. Reload once
    // after every controller change, including tabs that were opened before the
    // very first worker installed. This also refreshes long-lived installed PWAs.
    let refreshing = false;
    const handleControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        // Recover any worker that was left waiting by an older app version.
        // New workers also call skipWaiting() from their install event.
        registration.waiting?.postMessage({ type: 'WHATSSHOP_SKIP_WAITING' });
        registration.addEventListener('updatefound', () => {
          const installing = registration?.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed') {
              registration?.waiting?.postMessage({ type: 'WHATSSHOP_SKIP_WAITING' });
            }
          });
        });
        // Deployments change the worker file on every production build. Check
        // on startup, periodically, and whenever a suspended mobile PWA resumes.
        const checkForUpdate = () => {
          if (document.visibilityState === 'hidden') return;
          void registration.update().catch((error) => {
            console.warn('WhatsShop update check failed:', error);
          });
        };
        void registration.update().catch((error) => {
          console.warn('WhatsShop initial update check failed:', error);
        });
        const intervalId = window.setInterval(checkForUpdate, 5 * 60_000);
        const handleVisibility = () => {
          if (document.visibilityState === 'visible') {
            checkForUpdate();
          }
        };
        const handleFocus = () => {
          checkForUpdate();
        };
        const handleOnline = () => {
          checkForUpdate();
        };
        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('pageshow', handleFocus);
        window.addEventListener('focus', handleFocus);
        window.addEventListener('online', handleOnline);
        window.addEventListener('pagehide', () => {
          window.clearInterval(intervalId);
          document.removeEventListener('visibilitychange', handleVisibility);
          window.removeEventListener('pageshow', handleFocus);
          window.removeEventListener('focus', handleFocus);
          window.removeEventListener('online', handleOnline);
          navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
        }, { once: true });
      })
      .catch((error) => {
        console.error('WhatsShop service worker registration failed:', error);
      });
  });
}

// Poll the production build marker in every browser, including browsers
// without service-worker support. Open tabs and installed PWAs refresh themselves
// after deployment without clearing storage or signing users out.
window.addEventListener('load', () => {
  if (!import.meta.env.PROD) return;
  // The deployed marker is the entry script path; this module is that script.
  const runningBuildId = new URL(import.meta.url).pathname;
  let reloadStarted = false;
  const checkProductionBuild = async () => {
    if (reloadStarted || document.visibilityState === 'hidden') return;
    try {
      const response = await fetch('/version.json?check=' + Date.now(), {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!response.ok) return;
      const deployed = await response.json() as { buildId?: string };
      if (deployed.buildId && deployed.buildId !== runningBuildId) {
        reloadStarted = true;
        window.location.reload();
      }
    } catch (error) {
      console.warn('WhatsShop production version check failed:', error);
    }
  };
  const intervalId = window.setInterval(() => void checkProductionBuild(), 20_000);
  const onResume = () => void checkProductionBuild();
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('pageshow', onResume);
  window.addEventListener('focus', onResume);
  window.addEventListener('online', onResume);
  void checkProductionBuild();
  window.addEventListener('pagehide', () => {
    window.clearInterval(intervalId);
    document.removeEventListener('visibilitychange', onResume);
    window.removeEventListener('pageshow', onResume);
    window.removeEventListener('focus', onResume);
    window.removeEventListener('online', onResume);
  }, { once: true });
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <StoreAppBrandingProvider>
      <App />
      <PwaInstallPrompt />
      <ThemeToggle />
      <UpdateAvailable />
    </StoreAppBrandingProvider>
  </ErrorBoundary>
);
