import { useEffect, useState } from 'react';
import { PLAN_CATALOG } from '../lib/catalogService';
import type { StoreRecord, SubscriptionPlanConfig } from '../types/catalog';

export function StoreMembershipStatus({ store, availablePlans = [] }: { store: StoreRecord; availablePlans?: SubscriptionPlanConfig[] }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const expiresAt = store.subscriptionExpiresAt ? new Date(store.subscriptionExpiresAt).getTime() : null;
  const remaining = expiresAt === null ? null : Math.max(0, expiresAt - now);
  const totalSeconds = remaining === null ? null : Math.floor(remaining / 1000);
  const days = totalSeconds === null ? 0 : Math.floor(totalSeconds / 86400);
  const hours = totalSeconds === null ? 0 : Math.floor((totalSeconds % 86400) / 3600);
  const minutes = totalSeconds === null ? 0 : Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds === null ? 0 : totalSeconds % 60;
  const planName = availablePlans.find((plan) => plan.enabled && plan.id !== 'trial-month' && plan.plan === store.plan)?.label || PLAN_CATALOG[store.plan]?.name || store.plan;

  return (
    <div className="rounded-xl border border-[#DCE8DA] bg-[#F5F8F3] p-4 dark:border-white/10 dark:bg-[#18221d]">
      <p className="text-sm font-semibold text-[#263329] dark:text-[#F2F5F2]">Membresía adquirida: {planName}</p>
      {expiresAt === null ? (
        <p className="mt-1 text-xs text-[#68746A] dark:text-[#B7C2BA]">No hay una fecha de vencimiento registrada para esta tienda.</p>
      ) : remaining === 0 ? (
        <p className="mt-1 text-sm font-bold text-red-700 dark:text-red-300">Membresía vencida. Contacta al administrador para renovarla.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-[#68746A] dark:text-[#B7C2BA]">Vence el {new Date(expiresAt).toLocaleString('es-NI', { dateStyle: 'long', timeStyle: 'short' })}</p>
          <p className="mt-2 text-xs font-medium text-[#263329] dark:text-[#F2F5F2]">Tiempo restante</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-mono text-xl font-bold tabular-nums text-[#1B5E3A] dark:text-[#A9D7B8]" aria-live="off">
            <span>{days}d</span><span>{String(hours).padStart(2, '0')}h</span><span>{String(minutes).padStart(2, '0')}m</span><span>{String(seconds).padStart(2, '0')}s</span>
          </div>
        </>
      )}
    </div>
  );
}
