import { useEffect, useState } from 'react';

export function UpdateAvailable() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let active = true;
    let registration: ServiceWorkerRegistration | undefined;

    const checkRegistration = async () => {
      try {
        registration = await navigator.serviceWorker.getRegistration('/');
        if (!registration || !active) return;
        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting);
        }
        registration.addEventListener('updatefound', () => {
          const installing = registration?.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller && active) {
              setWaitingWorker(registration?.waiting || installing);
            }
          });
        });
      } catch (error) {
        console.warn('WhatsShop could not inspect an available update:', error);
      }
    };

    void checkRegistration();
    const handleControllerChange = () => {
      setWaitingWorker(null);
      setUpdating(false);
    };
    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  const applyUpdate = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    waitingWorker.postMessage({ type: 'WHATSSHOP_SKIP_WAITING' });
  };

  if (!waitingWorker) return null;

  return (
    <div role="status" aria-live="polite" className="fixed bottom-24 right-4 z-[80] w-[min(21rem,calc(100vw-2rem))] rounded-2xl border border-[#DCE8DA] bg-white p-4 shadow-[0_12px_40px_rgba(0,0,0,0.18)] dark:border-white/15 dark:bg-[#18221d]">
      <p className="text-sm font-extrabold text-[#263329] dark:text-[#F2F5F2]">Nueva actualización disponible</p>
      <p className="mt-1 text-xs leading-5 text-[#68746A] dark:text-[#B7C2BA]">Actualiza WhatsShop para cargar las mejoras. Tu cuenta y sesión se conservarán.</p>
      <button type="button" onClick={applyUpdate} disabled={updating} className="mt-3 min-h-10 w-full rounded-xl bg-[#267A45] px-4 text-sm font-bold text-white transition hover:bg-[#1E6338] disabled:opacity-60">
        {updating ? 'Actualizando aplicación…' : 'Actualizar aplicación'}
      </button>
    </div>
  );
}
