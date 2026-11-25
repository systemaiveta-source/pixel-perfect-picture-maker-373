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
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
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
    <div className="fixed bottom-4 left-4 right-4 z-[100] mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/15 dark:bg-[#18221d]">
      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
        <img
          src="/whatsshop-logo.svg"
          alt="Logotipo oficial de WhatsShop"
          width="164"
          height="44"
          decoding="async"
          className="h-auto w-32 max-h-11 shrink-0 object-contain sm:w-36"
        />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900 dark:text-[#F2F5F2]">Instala WhatsShop</p>
          <p className="text-sm text-slate-600 dark:text-[#B7C2BA]">Accede a tu tienda desde la pantalla de inicio.</p>
        </div>
        <button type="button" onClick={install} className="ml-auto min-h-11 shrink-0 rounded-xl bg-[#20a86b] px-4 py-2 text-sm font-semibold text-white">
          Instalar
        </button>
      </div>
      {showHelp && (
        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-[#B7C2BA]">
          iPhone o iPad: en Safari, toca Compartir y elige “Añadir a pantalla de inicio”. Android: en Chrome, abre ⋮ y selecciona “Instalar aplicación” o “Agregar a pantalla principal”. En computadora, usa la opción Instalar del navegador compatible.
        </p>
      )}
    </div>
  );
}
