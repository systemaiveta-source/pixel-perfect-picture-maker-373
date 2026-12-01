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
        let deploymentReloadStarted = false;
        const checkForDeployment = async () => {
          if (deploymentReloadStarted || document.visibilityState === 'hidden') return;
          try {
            const response = await fetch('/version.json?check=' + Date.now(), {
              cache: 'no-store',
              credentials: 'same-origin',
              headers: { 'Cache-Control': 'no-cache' },
            });
            if (!response.ok) return;
            const deployed = await response.json() as { buildId?: string };
            if (deployed.buildId && deployed.buildId !== __WHATSSHOP_BUILD_ID__) {
              deploymentReloadStarted = true;
              // Reload from the current production HTML automatically. Supabase
              // keeps the signed-in session; customers never clear cache or log in again.
              window.location.reload();
            }
          } catch (error) {
            console.warn('WhatsShop deployment version check failed:', error);
          }
        };
        const intervalId = window.setInterval(checkForUpdate, 20_000);
        const deploymentIntervalId = window.setInterval(() => void checkForDeployment(), 20_000);
        const handleVisibility = () => {
          if (document.visibilityState === 'visible') {
            checkForUpdate();
            void checkForDeployment();
          }
        };
        const handleFocus = () => {
          checkForUpdate();
          void checkForDeployment();
        };
        const handleOnline = () => {
          checkForUpdate();
          void checkForDeployment();
        };
        document.addEventListener('visibilitychange', handleVisibility);
        window.addEventListener('pageshow', handleFocus);
        window.addEventListener('focus', handleFocus);
        window.addEventListener('online', handleOnline);
        void checkForDeployment();
        window.addEventListener('pagehide', () => {
          window.clearInterval(intervalId);
          window.clearInterval(deploymentIntervalId);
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

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <StoreAppBrandingProvider>
      <App />
      <PwaInstallPrompt />
      <ThemeToggle />
    </StoreAppBrandingProvider>
  </ErrorBoundary>
);
