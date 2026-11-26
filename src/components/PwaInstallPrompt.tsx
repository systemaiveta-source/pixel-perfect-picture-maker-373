import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);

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

  if (installed || dismissed) return null;

  return (
    <aside
      aria-label="Instalar aplicación WhatsShop"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] right-3 z-[100] w-[calc(100%-1.5rem)] max-w-[22rem] sm:bottom-5 sm:right-5 sm:w-[22rem]"
    >
      <div className="rounded-xl border border-slate-200/90 bg-white/95 p-2.5 shadow-lg shadow-black/10 backdrop-blur-md dark:border-white/15 dark:bg-[#18221d]/95 dark:shadow-black/30">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/whatsshop-logo.svg"
            alt="WhatsShop"
            width="328"
            height="160"
            decoding="async"
            className="h-9 w-12 shrink-0 object-contain sm:w-14"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold leading-5 text-slate-900 dark:text-[#F2F5F2]">
              Instala WhatsShop
            </p>
            <p className="hidden truncate text-[11px] leading-4 text-slate-600 dark:text-[#B7C2BA] sm:block">
              Acceso rápido desde tu pantalla de inicio
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            className="min-h-9 shrink-0 rounded-lg bg-[#20a86b] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#198b58] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20a86b]"
          >
            Instalar
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Cerrar aviso de instalación"
            title="Cerrar"
            className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-lg leading-none text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#20a86b] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            ×
          </button>
        </div>
        {showHelp && (
          <p className="mt-2 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600 dark:border-white/10 dark:text-[#B7C2BA]">
            iPhone o iPad: en Safari, toca Compartir y elige “Añadir a pantalla de inicio”. Android: en Chrome, abre ⋮ y selecciona “Instalar aplicación” o “Agregar a pantalla principal”. En computadora, usa la opción Instalar del navegador compatible.
          </p>
        )}
      </div>
    </aside>
  );
}
