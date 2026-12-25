import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';

type PlanCommission = {
  subscription_plan_id: string;
  plan_label: string;
  commission_amount_nio: number;
  is_active: boolean;
};

const PLAN_ORDER = ['initial', 'gold', 'business', 'corporate'];

export function SalesAgentStoreCommissionSettings() {
  const [plans, setPlans] = useState<PlanCommission[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase
        .from('sales_agent_store_plan_commissions')
        .select('subscription_plan_id,plan_label,commission_amount_nio,is_active');
      if (error) throw error;
      const ordered = PLAN_ORDER.map(id => (data || []).find(row => row.subscription_plan_id === id))
        .filter(Boolean) as PlanCommission[];
      if (ordered.length !== 4) throw new Error('No se encontró la configuración completa de los cuatro paquetes.');
      setPlans(ordered);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudieron cargar las comisiones por paquete.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const channel = supabase.channel('sales-agent-store-plan-commissions-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_agent_store_plan_commissions' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const updatePlan = (id: string, patch: Partial<PlanCommission>) => {
    setPlans(current => current.map(plan => plan.subscription_plan_id === id ? { ...plan, ...patch } : plan));
  };

  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const payload = plans.map(plan => ({
        subscription_plan_id: plan.subscription_plan_id,
        commission_amount_nio: Number(plan.commission_amount_nio),
        is_active: plan.is_active,
      }));
      if (payload.some(plan => !Number.isFinite(plan.commission_amount_nio) || plan.commission_amount_nio < 0)) {
        throw new Error('Los montos deben ser números iguales o mayores que C$0.');
      }
      const { data, error } = await supabase.rpc('admin_save_sales_agent_store_plan_commissions', { p_commissions: payload });
      if (error) throw error;
      if (Number(data?.saved) !== 4) throw new Error('La base de datos no confirmó los cuatro montos.');
      await load();
      setMessage('Comisiones por paquete guardadas. Los cambios aplican a las próximas ventas aprobadas; el historial conserva los montos originales.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudieron guardar las comisiones.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-emerald-800/20 bg-white p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Comisiones por planes de tienda · Ejecutivos y promotores</h3>
        <p className="mt-1 text-xs text-[#5C5B57]">Se pagan únicamente por ventas de suscripciones de tiendas atribuidas al ejecutivo y aprobadas por administración. Los registros del Directorio Nacional no generan estas comisiones.</p>
      </div>
      {message && <p role="status" className="rounded-lg border border-black/10 bg-[#F7F7F5] p-3 text-xs">{message}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {plans.map(plan => (
          <article key={plan.subscription_plan_id} className="rounded-lg border border-black/10 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={'store-commission-' + plan.subscription_plan_id} className="text-xs font-semibold">{plan.plan_label}</label>
              <label className="inline-flex items-center gap-2 text-[11px] text-[#5C5B57]">
                <input type="checkbox" checked={plan.is_active} disabled={busy} onChange={event => updatePlan(plan.subscription_plan_id, { is_active: event.target.checked })} />
                Activa
              </label>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold">C$</span>
              <input
                id={'store-commission-' + plan.subscription_plan_id}
                type="number"
                min="0"
                step="0.01"
                value={plan.commission_amount_nio}
                disabled={busy}
                onChange={event => updatePlan(plan.subscription_plan_id, { commission_amount_nio: Number(event.target.value) })}
                className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm"
              />
            </div>
          </article>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || plans.length !== 4} onClick={() => void save()} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Guardar comisiones de tiendas</button>
        <button type="button" disabled={busy} onClick={() => void load()} className="min-h-10 rounded-lg border border-black/15 bg-white px-3 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5"/>Actualizar</button>
      </div>
    </section>
  );
}
