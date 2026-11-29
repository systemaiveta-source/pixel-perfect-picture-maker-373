import {
  createContext,
  useContext,
  useEffect,
  useMemo,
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

export function PwaInstallPrompt() {
  const { branding } = useStoreAppBranding();
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(
    () => (window as InstallPromptWindow).__whatsShopInstallPrompt || null
  );
  const [installed, setInstalled] = useState(() => {
    const isStandalone =
      Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) return true;
    try {
      return window.localStorage.getItem(`whatsshop:pwa-installed:${branding?.slug || ''}`) === 'true';
    } catch {
      return false;
    }
  });
  const [showHelp, setShowHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const slug = branding?.slug || '';
  const storeRoute = /^\/tienda\/([a-z0-9-]{3,60})\/?$/i.test(window.location.pathname);
  const storeName = branding?.storeName?.trim() || '';
  const manifestHref = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.getAttribute('href') || '';
  const manifestIsForThisStore = (() => {
    if (!slug || !manifestHref) return false;
    try {
      const manifestUrl = new URL(manifestHref, window.location.origin);
      return (
        manifestUrl.origin === new URL(STORE_PWA_FUNCTION).origin &&
        manifestUrl.pathname === new URL(STORE_PWA_FUNCTION).pathname &&
        manifestUrl.searchParams.get('slug') === slug &&
        manifestUrl.searchParams.get('origin') === window.location.origin
      );
    } catch {
      return false;
    }
  })();

  useEffect(() => {
    const isStandalone = () =>
      Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

    let installedForStore = false;
    try {
      installedForStore = Boolean(
        slug && window.localStorage.getItem(`whatsshop:pwa-installed:${slug}`) === 'true'
      );
    } catch {
      // Storage may be unavailable in private browsing; standalone detection still works.
    }
    setInstalled(isStandalone() || installedForStore);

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
      setInstalled(true);
      try {
        if (slug) window.localStorage.setItem(`whatsshop:pwa-installed:${slug}`, 'true');
      } catch {
        // The install event still hides the card for the current session.
      }
      setInstallEvent(null);
      (window as InstallPromptWindow).__whatsShopInstallPrompt = undefined;
      setShowHelp(false);
    };

    syncPrompt();
    window.addEventListener('whatsshop-installprompt-ready', syncPrompt);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('whatsshop-installprompt-ready', syncPrompt);
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, [slug]);

  useEffect(() => {
    setDismissed(false);
    setShowHelp(false);
  }, [slug]);

  const install = async () => {
    // Never reload or redirect when the customer taps the install button.
    // The store-specific manifest must already be linked by the initial HTML.
    if (!manifestIsForThisStore) {
      setShowHelp(true);
      return;
    }

    const pending = installEvent ||
      (window as InstallPromptWindow).__whatsShopInstallPrompt;
    if (!pending) {
      setShowHelp(true);
      return;
    }

    setInstallEvent(null);
    (window as InstallPromptWindow).__whatsShopInstallPrompt = undefined;
    try {
      // Invoke the native browser prompt directly from the user's tap.
      await pending.prompt();
      const choice = await pending.userChoice;
      if (choice.outcome === 'accepted') {
        setShowHelp(false);
      } else {
        setShowHelp(true);
      }
    } catch (error) {
      console.error('Store PWA installation failed:', error);
      setShowHelp(true);
    }
  };

  // Once the browser confirms installation, remove the entire download card.
  // Keep the installed marker per store so it does not reappear after reload.
  if (!storeRoute || !slug || !storeName || dismissed || installed) return null;

  return (
    <aside
      aria-label={`Instalar aplicación ${storeName}`}
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-[100] w-[calc(100%-1.5rem)] max-w-[27rem] sm:bottom-5 sm:left-5"
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-xl shadow-black/15 backdrop-blur-md dark:border-white/15 dark:bg-[#18221d]/95 dark:shadow-black/35 sm:p-4">
        <div className="flex min-w-0 items-center gap-3">
          {branding?.logoUrl ? (
            <img
              src={branding.logoUrl}
              alt={`Logo de ${storeName}`}
              width="96"
              height="96"
              decoding="async"
              className="h-12 w-12 shrink-0 rounded-xl border border-black/10 bg-white object-contain p-1"
            />
          ) : (
            <div aria-hidden="true" className="h-12 w-12 shrink-0 rounded-xl bg-[#1B5E3A] text-white grid place-items-center text-lg font-bold">
              {storeName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-5 text-slate-900 dark:text-[#F2F5F2] sm:text-base">
              Instala {storeName}
            </p>
            <p className="text-[11px] leading-4 text-slate-600 dark:text-[#B7C2BA] sm:text-xs">
              Descarga la aplicación de esta tienda en tu teléfono
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            disabled={installed}
            aria-live="polite"
            className="min-h-11 shrink-0 rounded-xl bg-[#20a86b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#198b58] disabled:cursor-default disabled:bg-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20a86b]"
          >
            {installed ? 'App instalada' : 'Descargar App'}
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Cerrar aviso de instalación"
            title="Cerrar"
            className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-xl leading-none text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#20a86b] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            ×
          </button>
        </div>
        {showHelp && (
          <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:text-[#B7C2BA]">
            {manifestIsForThisStore
              ? 'Tu navegador no está ofreciendo la instalación automática en este momento. En Android con Chrome, abre el menú ⋮ y selecciona “Instalar aplicación”. En iPhone, abre esta tienda en Safari, pulsa Compartir y después “Añadir a pantalla de inicio”.'
              : 'Para instalar esta tienda con su propio nombre y logotipo, abre directamente el enlace de esta tienda en Chrome y vuelve a tocar “Descargar App”.'}
          </p>
        )}
      </div>
    </aside>
  );
}
