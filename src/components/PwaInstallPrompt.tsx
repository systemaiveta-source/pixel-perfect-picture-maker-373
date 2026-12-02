import { supabase } from '../lib/supabase';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface InstallPromptWindow extends Window {
  __whatsShopInstallPrompt?: InstallPromptEvent;
}

export interface StoreAppBranding {
  storeName: string;
  slug: string;
  logoUrl?: string;
  tagline?: string;
}

const STORE_PWA_FUNCTION = 'https://uozukxwezkqpfhjlzwjz.supabase.co/functions/v1/store-pwa-manifest';

const StoreAppBrandingContext = createContext<{
  branding: StoreAppBranding | null;
  setBranding: (branding: StoreAppBranding | null) => void;
}>({ branding: null, setBranding: () => undefined });

export function StoreAppBrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<StoreAppBranding | null>(null);
  const value = useMemo(() => ({ branding, setBranding }), [branding]);
  return (
    <StoreAppBrandingContext.Provider value={value}>
      {children}
    </StoreAppBrandingContext.Provider>
  );
}

export function useStoreAppBranding() {
  return useContext(StoreAppBrandingContext);
}


function detectInstallOs(): string {
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Other';
}

function detectInstallBrowser(): string {
  const ua = navigator.userAgent || '';
  if (/SamsungBrowser/i.test(ua)) return 'Samsung Internet';
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/CriOS|Chrome\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'Other';
}

async function recordPwaInstall(appScope: string, source: 'appinstalled' | 'standalone_detected') {
  const markerKey = `whatsshop:pwa-analytics-recorded:${appScope}`;
  try {
    if (window.localStorage.getItem(markerKey)) return;
    const installId = window.localStorage.getItem(`whatsshop:pwa-install-id:${appScope}`) ||
      (typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `ws-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    window.localStorage.setItem(`whatsshop:pwa-install-id:${appScope}`, installId);
    const { error } = await supabase.from('pwa_install_events').insert({
      install_id: installId,
      app_scope: appScope,
      os: detectInstallOs(),
      browser: detectInstallBrowser(),
      install_source: source,
    });
    if (error && error.code !== '23505') throw error;
    window.localStorage.setItem(markerKey, 'true');
  } catch (error) {
    // Keep installation usable if telemetry is unavailable; retry on next launch.
    console.warn('WhatsShop PWA install telemetry failed:', error);
  }
}

export function PwaInstallPrompt() {
  const { branding } = useStoreAppBranding();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(
    () => (window as InstallPromptWindow).__whatsShopInstallPrompt || null
  );
  const [installed, setInstalled] = useState(() => {
    // Installation is tracked per manifest identity. A different installed PWA
    // (the platform or another store) must never hide this app's install option.
    try {
      return window.localStorage.getItem(`whatsshop:pwa-installed:${branding?.slug || 'platform'}`) === 'true';
    } catch {
      return false;
    }
  });
  const [showHelp, setShowHelp] = useState(false);
  // Track which store's native install sheet was opened. Installing another
  // same-origin store must never mark this store as installed.
  const [dismissed, setDismissed] = useState(false);
  const installingAppKey = useRef<string | null>(null);

  const slug = branding?.slug || '';
  const storeRoute = /^\/tienda\/([a-z0-9-]{3,60})\/?$/i.test(window.location.pathname);
  const platformRoute = window.location.pathname === '/' || window.location.pathname === '/index.html';
  const appName = storeRoute ? (branding?.storeName?.trim() || 'Tu tienda') : 'WhatsShop';
  const appKey = storeRoute ? slug : 'platform';
  const storeInstallIcon = (() => {
    const url = new URL(STORE_PWA_FUNCTION);
    url.searchParams.set('slug', slug);
    url.searchParams.set('type', 'icon');
    url.searchParams.set('size', '192');
    url.searchParams.set('purpose', 'any');
    url.searchParams.set('origin', window.location.origin);
    url.searchParams.set('v', '6');
    return url.toString();
  })();


  useEffect(() => {
    let installedForThisApp = false;
    try {
      installedForThisApp = window.localStorage.getItem(`whatsshop:pwa-installed:${appKey}`) === 'true';
    } catch {
      // Storage may be unavailable in private browsing.
    }

    // Detect installations made before this code was added. Installed PWAs
    // run in standalone mode (including iOS Safari's navigator.standalone),
    // whereas an ordinary browser tab does not.
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const isStandaloneApp = () => {
      const standalone =
        standaloneQuery.matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
      if (!standalone) return false;

      // Each merchant has its own manifest id, start_url and scope. Only hide
      // that merchant's card when the installed window is actually running
      // inside its own /tienda/:slug/ launch route. A different installed
      // WhatsShop app must not suppress this store's install card.
      const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
      if (appKey === 'platform') return currentPath === '/' || currentPath === '/index.html';
      return currentPath.toLowerCase() === `/tienda/${appKey.toLowerCase()}`;
    };
    const syncInstalledState = () => {
      if (installedForThisApp || isStandaloneApp()) {
        setInstalled(true);
        if (isStandaloneApp()) void recordPwaInstall(appKey, 'standalone_detected');
      }
    };
    setInstalled(installedForThisApp || isStandaloneApp());
    if (isStandaloneApp()) void recordPwaInstall(appKey, 'standalone_detected');
    standaloneQuery.addEventListener?.('change', syncInstalledState);

    const syncPrompt = () => {
      const pending = (window as InstallPromptWindow).__whatsShopInstallPrompt;
      if (pending) setInstallEvent(pending);
    };
    const handlePrompt = (event: Event) => {
      event.preventDefault();
      const prompt = event as InstallPromptEvent;
      (window as InstallPromptWindow).__whatsShopInstallPrompt = prompt;
      setInstallEvent(prompt);
    };
    const handleInstalled = () => {
      if (installingAppKey.current !== appKey) return;
      void recordPwaInstall(appKey, 'appinstalled');
      setInstalled(true);
      try {
        window.localStorage.setItem(`whatsshop:pwa-installed:${appKey}`, 'true');
      } catch {
        // The install event still hides the card for the current session.
      }
      setInstallEvent(null);
      (window as InstallPromptWindow).__whatsShopInstallPrompt = undefined;
      setShowHelp(false);
      installingAppKey.current = null;
    };

    syncPrompt();
    window.addEventListener('whatsshop-installprompt-ready', syncPrompt);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      standaloneQuery.removeEventListener?.('change', syncInstalledState);
      window.removeEventListener('whatsshop-installprompt-ready', syncPrompt);
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, [appKey]);

  useEffect(() => {
    setDismissed(false);
    setShowHelp(false);
  }, [slug]);

  const userAgent = navigator.userAgent || '';
  const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(userAgent);
  const installInstructions = isAppleMobile && isSafari
    ? 'En iPhone o iPad, abre Compartir en Safari y elige “Añadir a pantalla de inicio”. WhatsShop permanecerá abierto.'
    : /Android/i.test(userAgent)
      ? 'Si no aparece la instalación automática, abre el menú ⋮ del navegador y selecciona “Instalar aplicación” o “Añadir a pantalla principal”. No descargaremos Chrome ni abriremos otra aplicación.'
      : 'Este navegador no habilitó la instalación directa. Usa la opción “Instalar aplicación” del menú del navegador. WhatsShop permanecerá abierto.';

  const install = async () => {
    // Use the browser's native install sheet directly from this tap.
    // Do not navigate, reload, open another app, or gate a valid prompt
    // behind a secondary manifest check.
    const pending = installEvent ||
      (window as InstallPromptWindow).__whatsShopInstallPrompt;

    if (!pending) {
      // Never force-open Chrome or navigate away when the native install prompt
      // is unavailable. Explain the browser's own install menu instead.
      setShowHelp(true);
      return;

      // iOS Safari requires the user to choose Add to Home Screen. Other
      // browsers that withhold the native prompt cannot be forced to install.
      setShowHelp(true);
      return;
    }
    try {
      installingAppKey.current = appKey;
      await pending.prompt();
      const choice = await pending.userChoice;
      setInstallEvent(null);
      (window as InstallPromptWindow).__whatsShopInstallPrompt = undefined;
      if (choice.outcome === 'accepted') {
        // "accepted" means the browser accepted the install request, not that
        // the app is already installed. Keep this store's card available until
        // the browser confirms appinstalled. This prevents a dismissed or
        // interrupted install from permanently hiding the store's install card.
        setShowHelp(false);
      } else {
        installingAppKey.current = null;
        setShowHelp(true);
      }
    } catch (error) {
      installingAppKey.current = null;
      console.error('Store PWA installation failed:', error);
      // Retain the pending event reference if the browser rejected the call;
      // never send the customer to another URL as a fallback.
      setShowHelp(true);
    }
  };

  // Once the browser confirms installation, remove the entire download card.
  // Keep the installed marker per store so it does not reappear after reload.
  if ((!storeRoute && !platformRoute) || (storeRoute && !slug) || dismissed || installed) return null;

  return (
    <aside aria-label={"Instalar aplicación " + appName} className="pwa-install-card fixed bottom-20 right-3 left-auto z-[45] w-[min(15rem,calc(100vw-1.5rem))] sm:bottom-20 sm:right-5 sm:left-auto">
      <div className="rounded-xl border border-slate-200/90 bg-white/95 p-2 shadow-lg shadow-black/15 backdrop-blur-md dark:border-white/15 dark:bg-[#18221d]/95 dark:shadow-black/35">
        <div className="pwa-install-card-main cursor-pointer" onClick={() => void install()} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void install(); } }} role="button" tabIndex={0} aria-label={"Tocar para instalar " + appName}>
          {storeRoute ? (
            <img src={branding?.logoUrl || storeInstallIcon} alt={"Logo de " + appName} width="96" height="96" decoding="async" className="pwa-install-store-logo" />
          ) : (
            <img src="/whatsshop-logo.svg" alt="Logotipo oficial de WhatsShop" width="310" height="138" decoding="async" fetchPriority="high" className="pwa-install-brand-logo" />
          )}
          <div className="pwa-install-copy min-w-0">
            <p className="text-sm font-bold leading-5 text-slate-900 dark:text-[#F2F5F2] sm:text-base">Instala {appName}</p>
            <p className="text-[11px] leading-4 text-slate-600 dark:text-[#B7C2BA] sm:text-xs">{storeRoute ? "Instala esta tienda como una aplicación independiente" : "Tu aplicación principal de WhatsShop"}</p>
          </div>
          <button type="button" onClick={(event) => { event.stopPropagation(); void install(); }} disabled={installed} aria-live="polite" className="pwa-install-action min-h-8 rounded-lg bg-[#20a86b] px-2 text-xs font-semibold text-white transition-colors hover:bg-[#198b58] disabled:cursor-default disabled:bg-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20a86b]">{installed ? "App instalada" : "Descargar App"}</button>
          <button type="button" onClick={(event) => { event.stopPropagation(); setDismissed(true); }} aria-label="Cerrar aviso de instalación" title="Cerrar" className="pwa-install-close flex h-9 w-8 items-center justify-center rounded-lg text-xl leading-none text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#20a86b] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white">×</button>
        </div>
        {showHelp && <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:text-[#B7C2BA]">{installInstructions}</p>}
      </div>
    </aside>
  );
}
