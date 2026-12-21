import { useState } from 'react';
import type { StoreRecord, SubscriptionPlanConfig, UserPlanId } from '../types/catalog';
import { supabase } from '../lib/supabase';

interface StoreMembershipGrantProps {
  store: StoreRecord;
  availablePlans: SubscriptionPlanConfig[];
  onGranted: () => void;
}

type AdminMembershipAction = 'removed' | 'blocked' | 'suspended';

export function StoreMembershipGrant({ store, availablePlans, onGranted }: StoreMembershipGrantProps) {
  const [planId, setPlanId] = useState<string>(
    store.membershipPlanId || availablePlans.find((item) => item.enabled && item.plan === store.plan && item.id !== 'trial-month')?.id || 'initial'
  );
  const [months, setMonths] = useState(1);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const grant = async () => {
    if (saving) return;
    setSaving(true); setMessage('');
    try {
      const { data, error } = await supabase.rpc('admin_grant_store_membership_by_plan', {
        p_store_id: store.id, p_subscription_plan_id: planId, p_duration_months: months,
      });
      if (error) throw new Error(error.message);
      if (!data) throw new Error('La base de datos no confirmó el vencimiento de la membresía.');
      const { error: updateError } = await supabase.from('stores').update({
        membership_status: 'active', membership_reason: null,
        membership_assigned_at: new Date().toISOString(), membership_source: 'admin',
      }).eq('id', store.id);
      if (updateError) throw new Error(updateError.message);
      setMessage('Plan asignado correctamente'); setReason(''); onGranted();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'No se pudo asignar el plan.');
    } finally { setSaving(false); }
  };

  const changeMembershipState = async (action: AdminMembershipAction) => {
    if (saving) return;
    if (!reason.trim()) { setMessage('Escribe la razón para informar al comercio.'); return; }
    setSaving(true); setMessage('');
    try {
      const updates: Record<string, unknown> = {
        membership_status: action, membership_reason: reason.trim().slice(0, 1000),
        membership_source: 'admin',
      };
      if (action === 'removed') {
        updates.plan = 'free'; updates.subscription_expires_at = null;
      } else {
        updates.status = 'suspended'; updates.published = false;
        updates.suspension_message = reason.trim().slice(0, 1000);
      }
      const { data, error } = await supabase.from('stores').update(updates).eq('id', store.id).select('id').maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No se pudo actualizar el comercio. Verifica los permisos de administrador.');
      if (action !== 'removed') {
        await supabase.from('store_settings').update({ is_public: false }).eq('store_id', store.id);
        await Promise.all([
          supabase.from('categories').update({ is_public: false }).eq('store_id', store.id),
          supabase.from('products').update({ is_public: false }).eq('store_id', store.id),
        ]);
      }
      setMessage(action === 'removed' ? 'Plan retirado' : action === 'blocked' ? 'Comercio bloqueado' : 'Comercio suspendido');
      onGranted();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'No se pudo actualizar el plan.');
    } finally { setSaving(false); }
  };

  const enabledPlans = availablePlans.filter((item) => item.enabled);
  return (
    <div className="min-w-[220px] space-y-2">
      <select value={planId} onChange={(event) => setPlanId(event.target.value)}
        aria-label={`Plan para ${store.storeName}`}
        className="min-h-8 w-full rounded-md border border-black/15 bg-white px-2 text-[11px]">
        {enabledPlans.filter((item) => item.id !== 'trial-month').map((item) =>
          <option key={item.id} value={item.id}>{item.label} · ${item.priceUsd}/mes</option>)}
      </select>
      <div className="flex gap-1.5">
        <select value={months} onChange={(event) => setMonths(Number(event.target.value))}
          aria-label={`Duración de membresía para ${store.storeName}`}
          className="min-h-8 min-w-0 flex-1 rounded-md border border-black/15 bg-white px-2 text-[11px]">
          <option value={1}>1 mes</option><option value={3}>3 meses</option>
          <option value={6}>6 meses</option><option value={12}>12 meses · Anual</option>
        </select>
        <button type="button" onClick={() => void grant()} disabled={saving}
          className="min-h-8 shrink-0 rounded-md bg-[#1B5E3A] px-2.5 text-[11px] font-semibold text-white disabled:opacity-50">
          {saving ? 'Guardando…' : 'Asignar'}
        </button>
      </div>
      <textarea value={reason} onChange={(event) => setReason(event.target.value)}
        placeholder="Razón para retirar, bloquear o suspender…" rows={2}
        className="w-full rounded-md border border-black/15 bg-white p-2 text-[11px]" />
      <div className="flex flex-wrap gap-1">
        <button type="button" disabled={saving} onClick={() => void changeMembershipState('removed')}
          className="rounded-md border border-black/15 px-2 py-1 text-[10px] disabled:opacity-50">Quitar plan</button>
        <button type="button" disabled={saving} onClick={() => void changeMembershipState('blocked')}
          className="rounded-md border border-red-300 px-2 py-1 text-[10px] text-red-700 disabled:opacity-50">Bloquear</button>
        <button type="button" disabled={saving} onClick={() => void changeMembershipState('suspended')}
          className="rounded-md border border-amber-300 px-2 py-1 text-[10px] text-amber-800 disabled:opacity-50">Suspender</button>
      </div>
      {message && <p role="status" className={`text-[10px] ${/correctamente|retirado|bloqueado|suspendido/.test(message) ? 'text-[#1B5E3A]' : 'text-red-700'}`}>{message}</p>}
    </div>
  );
}
