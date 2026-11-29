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

export interface StoreAppBranding {
  storeName: string;
  slug: string;
  logoUrl?: string;
  tagline?: string;
}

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
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(() => {
    // Chrome may dispatch beforeinstallprompt before React effects run.
    // main.tsx captures it at module load and keeps it until this component mounts.
    return (window as Window & { __whatsShopInstallPrompt?: InstallPromptEvent }).__whatsShopInstallPrompt || null;
  });
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [brandingReady, setBrandingReady] = useState(false);

  const storeRoute = /^\/tienda\/[^/]+\/?$/i.test(window.location.pathname);
  const hasStoreBranding = Boolean(storeRoute && branding?.storeName);

  useEffect(() => {
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone) {
      setInstalled(true);
      return;
    }

    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstalled(true);
      setInstallEvent(null);
      setShowHelp(false);
    };

    const syncPendingPrompt = () => {
      const pendingPrompt = (window as Window & { __whatsShopInstallPrompt?: InstallPromptEvent }).__whatsShopInstallPrompt;
      if (pendingPrompt) setInstallEvent(pendingPrompt);
    };

    // main.tsx captures beforeinstallprompt before React mounts. This event
    // closes the small race where Chrome fires after this component's first
    // render but before its effects subscribe to the native browser event.
    syncPendingPrompt();
    window.addEventListener('whatsshop-installprompt-ready', syncPendingPrompt);
    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('whatsshop-installprompt-ready', syncPendingPrompt);
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  useEffect(() => {
    // The initial HTML already points to the store-specific, same-origin
    // manifest served by Express. Keep any install event tied to that manifest.
    setDismissed(false);
    setShowHelp(false);
  }, [branding?.slug]);

  useEffect(() => {
    const manifestLink = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const appleTitle = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const applicationName = document.head.querySelector<HTMLMetaElement>('meta[name="application-name"]');
    const appleIcon = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const original = {
      manifest: manifestLink?.getAttribute('href') || '/manifest.webmanifest',
      appleTitle: appleTitle?.content || 'WhatsShop',
      applicationName: applicationName?.content || 'WhatsShop',
      appleIcon: appleIcon?.getAttribute('href') || '/whatsapp-icon.svg',
    };

    if (!hasStoreBranding || !branding) {
      setBrandingReady(true);
      return () => {
        if (manifestLink) manifestLink.setAttribute('href', original.manifest);
        if (appleTitle) appleTitle.content = original.appleTitle;
        if (applicationName) applicationName.content = original.applicationName;
        if (appleIcon) appleIcon.setAttribute('href', original.appleIcon);
      };
    }

    setBrandingReady(false);
    // Do not replace the real manifest with a blob: URL. Chrome needs the
    // server-served same-origin manifest to validate and install this store as
    // its own PWA, with its own id, start_url, scope, name and logo.
    const storeManifestUrl = `/tienda/${encodeURIComponent(branding.slug)}/manifest.webmanifest`;
    if (manifestLink) manifestLink.setAttribute('href', storeManifestUrl);
    if (appleTitle) appleTitle.content = branding.storeName;
    if (applicationName) applicationName.content = branding.storeName;
    if (appleIcon) appleIcon.setAttribute('href', branding.logoUrl?.trim() || '/whatsapp-icon.svg');
    setBrandingReady(true);

    return () => {
      if (manifestLink) manifestLink.setAttribute('href', original.manifest);
      if (appleTitle) appleTitle.content = original.appleTitle;
      if (applicationName) applicationName.content = original.applicationName;
      if (appleIcon) appleIcon.setAttribute('href', original.appleIcon);
    };
  }, [branding, hasStoreBranding]);

  const install = async () => {
    if (!installEvent) {
      // Browsers that do not expose beforeinstallprompt cannot be opened
      // programmatically. Give the user the correct native browser steps.
      setShowHelp(true);
      return;
    }

    const promptEvent = installEvent;
    setInstallEvent(null);
    const installWindow = window as Window & { __whatsShopInstallPrompt?: InstallPromptEvent };
    if (installWindow.__whatsShopInstallPrompt === promptEvent) {
      installWindow.__whatsShopInstallPrompt = undefined;
    }

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        setShowHelp(false);
      } else {
        setShowHelp(true);
      }
    } catch (error) {
      console.error('WhatsShop PWA installation could not be started:', error);
      setShowHelp(true);
    }
  };

  if (!storeRoute || installed || dismissed || !hasStoreBranding || !brandingReady) {
    return null;
  }

  const appName = branding?.storeName || 'WhatsShop';
  const appLogo = branding?.logoUrl || '/whatsshop-logo.svg';

  return (
    <aside
      aria-label={`Instalar aplicación ${appName}`}
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-[100] w-[calc(100%-1.5rem)] max-w-[27rem] sm:bottom-5 sm:left-5"
    >
      <div className="rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-xl shadow-black/15 backdrop-blur-md dark:border-white/15 dark:bg-[#18221d]/95 dark:shadow-black/35 sm:p-4">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={appLogo}
            alt={`Logo de ${appName}`}
            width="96"
            height="96"
            decoding="async"
            className="h-12 w-12 shrink-0 rounded-xl border border-black/10 bg-white object-contain p-1"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-5 text-slate-900 dark:text-[#F2F5F2] sm:text-base">
              Instala {appName}
            </p>
            <p className="text-[11px] leading-4 text-slate-600 dark:text-[#B7C2BA] sm:text-xs">
              {installEvent ? 'Instálala sin salir de esta tienda' : 'Abre esta tienda como aplicación en tu dispositivo'}
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            className="min-h-11 shrink-0 rounded-xl bg-[#20a86b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#198b58] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20a86b]"
          >
            {installEvent ? 'Instalar' : 'Ver cómo instalar'}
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
            {installEvent ? 'Pulsa Instalar para agregar esta aplicación a tu dispositivo.' : 'En Android: abre esta tienda directamente en Google Chrome, pulsa ⋮ y selecciona “Instalar aplicación” o “Agregar a pantalla principal”. Si no aparece, actualiza Chrome y vuelve a cargar la tienda. No abras el enlace desde el navegador interno de WhatsApp o Facebook. En iPhone: abre el enlace en Safari, pulsa Compartir y selecciona “Añadir a pantalla de inicio”.'}
          </p>
        )}
      </div>
    </aside>
  );
}
