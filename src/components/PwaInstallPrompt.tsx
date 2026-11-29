import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  buildStoreAppManifest,
  createStorePngIcons,
  getStoreImageMime,
  type StoreAppIcon,
} from '../utils/storeApp';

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
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [brandingReady, setBrandingReady] = useState(false);

  const storeRoute = /^\/tienda\/[a-z0-9-]{3,60}\/?$/i.test(window.location.pathname);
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

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  useEffect(() => {
    // An install prompt detected under the generic platform manifest must not
    // install WhatsShop when the visitor intended to install a specific store.
    setInstallEvent(null);
    setDismissed(false);
    setShowHelp(false);
  }, [branding?.slug]);

  useEffect(() => {
    const manifestLink = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    const appleTitle = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    const applicationName = document.head.querySelector<HTMLMetaElement>('meta[name="application-name"]');
    const appleIcon = document.head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    const original = {
      manifest: manifestLink?.href || '/manifest.webmanifest',
      appleTitle: appleTitle?.content || 'WhatsShop',
      applicationName: applicationName?.content || 'WhatsShop',
      appleIcon: appleIcon?.href || '/whatsapp-icon.svg',
    };
    let cancelled = false;
    let manifestObjectUrl = '';

    if (!hasStoreBranding || !branding) {
      setBrandingReady(true);
      return () => {
        if (manifestLink) manifestLink.href = original.manifest;
        if (appleTitle) appleTitle.content = original.appleTitle;
        if (applicationName) applicationName.content = original.applicationName;
        if (appleIcon) appleIcon.href = original.appleIcon;
      };
    }

    setBrandingReady(false);
    const configureStoreApp = async () => {
      const logoUrl = branding.logoUrl?.trim() || '';
      let icons: StoreAppIcon[] = logoUrl
        ? [{ src: logoUrl, sizes: 'any', type: getStoreImageMime(logoUrl), purpose: 'any' }]
        : [{ src: '/whatsapp-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }];

      if (logoUrl) {
        try {
          icons = await createStorePngIcons(logoUrl);
        } catch {
          // Some third-party image hosts do not allow canvas export. The original
          // store logo still brands the manifest and the visible install prompt.
        }
      }
      if (cancelled) return;

      const manifest = buildStoreAppManifest(branding, window.location.origin, icons);
      manifestObjectUrl = URL.createObjectURL(
        new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' })
      );
      if (manifestLink) manifestLink.href = manifestObjectUrl;
      if (appleTitle) appleTitle.content = branding.storeName;
      if (applicationName) applicationName.content = branding.storeName;
      if (appleIcon) appleIcon.href = icons[0]?.src || logoUrl;
      setInstallEvent(null);
      setBrandingReady(true);
    };

    void configureStoreApp();
    return () => {
      cancelled = true;
      if (manifestObjectUrl) URL.revokeObjectURL(manifestObjectUrl);
      if (manifestLink) manifestLink.href = original.manifest;
      if (appleTitle) appleTitle.content = original.appleTitle;
      if (applicationName) applicationName.content = original.applicationName;
      if (appleIcon) appleIcon.href = original.appleIcon;
    };
  }, [branding, hasStoreBranding]);

  const install = async () => {
    if (!installEvent) {
      setShowHelp((visible) => !visible);
      return;
    }
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setInstallEvent(null);
  };

  // The store install card is shown only inside a real store catalog, never
  // as a generic WhatsShop download prompt elsewhere in the platform.
  if (!storeRoute || installed || dismissed || !hasStoreBranding || !brandingReady) {
    return null;
  }

  const appName = hasStoreBranding && branding ? branding.storeName : 'WhatsShop';
  const appLogo = hasStoreBranding && branding?.logoUrl ? branding.logoUrl : '/whatsshop-logo.svg';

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
            className={hasStoreBranding
              ? 'h-12 w-12 shrink-0 rounded-xl border border-black/10 bg-white object-contain p-1'
              : 'h-11 w-16 shrink-0 object-contain sm:h-12 sm:w-[4.75rem]'}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-5 text-slate-900 dark:text-[#F2F5F2] sm:text-base">
              Instala {appName}
            </p>
            <p className="text-[11px] leading-4 text-slate-600 dark:text-[#B7C2BA] sm:text-xs">
              Acceso rápido desde tu pantalla de inicio
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            className="min-h-11 shrink-0 rounded-xl bg-[#20a86b] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#198b58] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20a86b]"
          >
            Instalar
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
            iPhone o iPad: en Safari, toca Compartir y elige “Añadir a pantalla de inicio”. Android: en Chrome, abre ⋮ y selecciona “Instalar aplicación” o “Agregar a pantalla principal”. En computadora, usa la opción Instalar del navegador compatible.
          </p>
        )}
      </div>
    </aside>
  );
}
