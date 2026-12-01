import { useState } from 'react';
import type { StoreRecord, SubscriptionPlanConfig, UserPlanId } from '../types/catalog';
import { supabase } from '../lib/supabase';

interface StoreMembershipGrantProps {
  store: StoreRecord;
  availablePlans: SubscriptionPlanConfig[];
  onGranted: () => void;
}

const PLAN_OPTIONS: Array<{ id: UserPlanId; label: string }> = [
  { id: 'free', label: 'Inicial ($1)' },
  { id: 'pro', label: 'Pro ($5)' },
  { id: 'business', label: 'Empresas ($10)' },
  { id: 'enterprise', label: 'Corporativo ($20)' },
];

export function StoreMembershipGrant({ store, availablePlans, onGranted }: StoreMembershipGrantProps) {
  const [plan, setPlan] = useState<UserPlanId>(store.plan);
  const [months, setMonths] = useState(1);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const grant = async () => {
    if (saving) return;
    setSaving(true);
    setMessage('');
    try {
      const { data, error } = await supabase.rpc('admin_grant_store_membership', {
        p_store_id: store.id,
        p_plan: plan,
        p_duration_months: months,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('La base de datos no confirmó el vencimiento de la membresía.');
      setMessage('Guardada');
      onGranted();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'No se pudo guardar la membresía.');
    } finally {
      setSaving(false);
    }
  };

  const configuredPlans = new Set(availablePlans.filter((item) => item.enabled).map((item) => item.plan));
  return (
    <div className="min-w-[205px] space-y-1.5">
      <select value={plan} onChange={(event) => setPlan(event.target.value as UserPlanId)}
        aria-label={`Membresía para ${store.storeName}`}
        className="min-h-8 w-full rounded-md border border-black/15 bg-white px-2 text-[11px]">
        {PLAN_OPTIONS.map((item) => {
          const configured = availablePlans.find((option) => option.enabled && option.id !== 'trial-month' && option.plan === item.id);
          return <option key={item.id} value={item.id}>{configured ? configured.label + ' ($' + configured.priceUsd + '/mes)' : item.label + ' · manual'}</option>;
        })}
      </select>
      <div className="flex gap-1.5">
        <select value={months} onChange={(event) => setMonths(Number(event.target.value))}
          aria-label={`Duración de membresía para ${store.storeName}`}
          className="min-h-8 min-w-0 flex-1 rounded-md border border-black/15 bg-white px-2 text-[11px]">
          <option value={1}>1 mes</option>
          <option value={3}>3 meses</option>
          <option value={6}>6 meses</option>
          <option value={12}>12 meses</option>
        </select>
        <button type="button" onClick={() => void grant()} disabled={saving}
          className="min-h-8 shrink-0 rounded-md bg-[#1B5E3A] px-2.5 text-[11px] font-semibold text-white disabled:opacity-50">
          {saving ? 'Guardando…' : 'Asignar'}
        </button>
      </div>
      {message && <p role="status" className={`text-[10px] ${message === 'Guardada' ? 'text-[#1B5E3A]' : 'text-red-700'}`}>{message}</p>}
    </div>
  );
}
