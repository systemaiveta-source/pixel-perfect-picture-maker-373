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
  const daysUntilExpiry = remaining === null ? null : Math.ceil(remaining / 86400000);
  const expiryWarning = daysUntilExpiry !== null && daysUntilExpiry > 0 && daysUntilExpiry <= 7;
  const totalSeconds = remaining === null ? null : Math.floor(remaining / 1000);
  const days = totalSeconds === null ? 0 : Math.floor(totalSeconds / 86400);
  const hours = totalSeconds === null ? 0 : Math.floor((totalSeconds % 86400) / 3600);
  const minutes = totalSeconds === null ? 0 : Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds === null ? 0 : totalSeconds % 60;
  const planName = availablePlans.find((plan) => plan.enabled && plan.id === store.membershipPlanId)?.label || availablePlans.find((plan) => plan.enabled && plan.id !== 'trial-month' && plan.plan === store.plan)?.label || PLAN_CATALOG[store.plan]?.name || store.plan;
  const membershipState = store.membershipStatus || (store.status === 'suspended' ? 'suspended' : expiresAt ? 'active' : 'unassigned');

  return (
    <div className={`rounded-xl border p-4 ${expiryWarning || remaining === 0 ? 'border-red-400 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/60 dark:text-red-100' : 'border-[#DCE8DA] bg-[#F5F8F3] dark:border-white/10 dark:bg-[#18221d]'}`}>
      {expiryWarning && <p role="alert" className="mb-2 text-sm font-bold text-red-800 dark:text-red-200">AVISO: tu membresía vence dentro de {daysUntilExpiry} {daysUntilExpiry === 1 ? 'día' : 'días'}.</p>}
      {remaining === 0 && <p role="alert" className="mb-2 text-sm font-bold text-red-800 dark:text-red-200">SERVICIO SUSPENDIDO: paga la factura pendiente para reactivar las operaciones.</p>}
      <p className="text-sm font-semibold text-[#263329] dark:text-[#F2F5F2]">Plan asignado: {planName}</p>
      <p className="mt-1 text-xs text-[#68746A] dark:text-[#B7C2BA]">Estado: {membershipState === 'active' ? 'Activo' : membershipState === 'removed' ? 'Plan retirado' : membershipState === 'blocked' ? 'Bloqueado' : membershipState === 'suspended' ? 'Suspendido' : 'Sin plan asignado'}</p>
      {store.membershipReason && membershipState !== 'active' && (
        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
          <strong>Motivo indicado por el administrador:</strong> {store.membershipReason}
        </p>
      )}
      {expiresAt === null ? (
        <p className="mt-2 text-xs text-[#68746A] dark:text-[#B7C2BA]">{membershipState === 'removed' ? 'El administrador retiró este plan. Contacta con soporte si necesitas aclaraciones.' : 'No hay una fecha de vencimiento activa.'}</p>
      ) : remaining === 0 ? (
        <p className="mt-2 text-sm font-bold text-red-700 dark:text-red-300">Membresía vencida. El sistema permanece disponible únicamente para consultar y pagar la factura pendiente; no se permiten operaciones hasta la aprobación del pago.</p>
      ) : (
        <>
          <p className="mt-2 text-xs text-[#68746A] dark:text-[#B7C2BA]">Vence el {new Date(expiresAt).toLocaleString('es-NI', { dateStyle: 'long', timeStyle: 'short' })}</p>
          <p className="mt-2 text-xs font-medium text-[#263329] dark:text-[#F2F5F2]">Tiempo restante</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 font-mono text-xl font-bold tabular-nums text-[#1B5E3A] dark:text-[#A9D7B8]" aria-live="off">
            <span>{days}d</span><span>{String(hours).padStart(2, '0')}h</span><span>{String(minutes).padStart(2, '0')}m</span><span>{String(seconds).padStart(2, '0')}s</span>
          </div>
        </>
      )}
    </div>
  );
}
