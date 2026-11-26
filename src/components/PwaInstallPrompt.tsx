import { useEffect, useState } from 'react';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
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
      setShowHelp(true);
      return;
    }
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') setInstalled(true);
    setInstallEvent(null);
  };

  if (installed) return null;

  return (
    <aside
      aria-label="Instalar aplicación Whashop"
      className="fixed inset-x-0 bottom-0 z-[100] mx-auto w-full max-w-[52rem] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 md:bottom-4 md:px-5"
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-white/15 dark:bg-[#18221d] sm:p-4">
        <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] md:gap-x-5">
          <img
            src="/whatsshop-logo.svg"
            alt="Logotipo oficial de Whashop"
            width="328"
            height="160"
            decoding="async"
            className="h-auto max-h-14 w-full max-w-[10rem] justify-self-center shrink-0 object-contain sm:max-h-16 sm:max-w-[12rem] md:max-w-[13rem]"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-[#F2F5F2] sm:text-base">Instala Whashop</p>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-[#B7C2BA] sm:text-sm">
              Accede a tu tienda desde la pantalla de inicio.
            </p>
          </div>
          <button
            type="button"
            onClick={install}
            className="col-span-2 min-h-11 w-full whitespace-nowrap rounded-xl bg-[#20a86b] px-4 py-2 text-sm font-semibold text-white md:col-span-1 md:ml-auto md:w-auto md:shrink-0"
          >
            Instalar aplicación
          </button>
        </div>
        {showHelp && (
          <p className="mt-3 break-words text-xs leading-relaxed text-slate-600 dark:text-[#B7C2BA]">
            iPhone o iPad: en Safari, toca Compartir y elige “Añadir a pantalla de inicio”. Android: en Chrome, abre ⋮ y selecciona “Instalar aplicación” o “Agregar a pantalla principal”. En computadora, usa la opción Instalar del navegador compatible.
          </p>
        )}
      </div>
    </aside>
  );
}
