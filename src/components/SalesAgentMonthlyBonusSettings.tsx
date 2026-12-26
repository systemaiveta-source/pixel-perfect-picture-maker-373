import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trophy } from 'lucide-react';
import { supabase } from '../lib/supabase';

type BonusPlan = {
  subscription_plan_id: string;
  plan_label: string;
  target_stores: number;
  bonus_amount_nio: number;
  is_active: boolean;
};

const PLAN_ORDER = ['initial', 'gold', 'business', 'corporate'];

export function SalesAgentMonthlyBonusSettings() {
  const [plans, setPlans] = useState<BonusPlan[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setMessage('');
    try {
      const { data, error } = await supabase
        .from('sales_agent_monthly_bonus_goals')
        .select('subscription_plan_id,plan_label,target_stores,bonus_amount_nio,is_active');
      if (error) throw error;
      const ordered = PLAN_ORDER.map(id => (data || []).find(row => row.subscription_plan_id === id))
        .filter(Boolean) as BonusPlan[];
      if (ordered.length !== 4) throw new Error('No se encontró la configuración de las cuatro metas.');
      setPlans(ordered);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudieron cargar las metas mensuales.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const channel = supabase.channel('sales-agent-monthly-bonus-goals-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_agent_monthly_bonus_goals' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load]);

  const updatePlan = (id: string, patch: Partial<BonusPlan>) => {
    setPlans(current => current.map(plan => plan.subscription_plan_id === id ? { ...plan, ...patch } : plan));
  };

  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const payload = plans.map(plan => ({
        subscription_plan_id: plan.subscription_plan_id,
        target_stores: Number(plan.target_stores),
        bonus_amount_nio: Number(plan.bonus_amount_nio),
        is_active: plan.is_active,
      }));
      if (payload.some(plan => !Number.isInteger(plan.target_stores) || plan.target_stores < 0 || plan.target_stores > 100000 || !Number.isFinite(plan.bonus_amount_nio) || plan.bonus_amount_nio < 0 || plan.bonus_amount_nio > 1000000)) {
        throw new Error('Revisa las cantidades y los bonos. Deben ser valores válidos e iguales o mayores que cero.');
      }
      const { data, error } = await supabase.rpc('admin_save_sales_agent_monthly_bonus_goals', { p_goals: payload });
      if (error) throw error;
      if (Number(data?.saved) !== 4) throw new Error('La base de datos no confirmó las cuatro metas.');
      await load();
      setMessage('Metas y bonos mensuales guardados. Los nuevos valores se reflejan en el panel de cada ejecutivo.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudieron guardar las metas.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border border-emerald-800/20 bg-white p-4 space-y-4">
      <div className="flex items-start gap-3">
        <span className="rounded-lg bg-emerald-50 p-2 text-emerald-800"><Trophy className="h-5 w-5" /></span>
        <div><h3 className="text-sm font-semibold">Metas y bonos mensuales de ejecutivos comerciales</h3><p className="mt-1 text-xs text-[#5C5B57]">Define por separado cuántas tiendas nuevas de cada plan debe activar cada ejecutivo y cuánto recibirá al cumplir la meta. No cambia los precios de suscripción ni las comisiones por activación.</p></div>
      </div>
      {message && <p role="status" className="rounded-lg border border-black/10 bg-[#F7F7F5] p-3 text-xs">{message}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {plans.map(plan => (
          <article key={plan.subscription_plan_id} className="rounded-lg border border-black/10 p-3 space-y-3">
            <div className="flex items-center justify-between gap-2"><label className="text-xs font-semibold">{plan.plan_label}</label><label className="inline-flex items-center gap-2 text-[11px] text-[#5C5B57]"><input type="checkbox" checked={plan.is_active} disabled={busy} onChange={event => updatePlan(plan.subscription_plan_id, { is_active: event.target.checked })} />Activa</label></div>
            <label className="block text-xs text-[#5C5B57]">Cantidad de comercios que debe captar al mes<input type="number" min="0" step="1" value={plan.target_stores} disabled={busy} onChange={event => updatePlan(plan.subscription_plan_id, { target_stores: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm tabular-nums" /></label>
            <label className="block text-xs text-[#5C5B57]">Bono por cumplir esta meta (C$)<input type="number" min="0" step="0.01" value={plan.bonus_amount_nio} disabled={busy} onChange={event => updatePlan(plan.subscription_plan_id, { bonus_amount_nio: Number(event.target.value) })} className="mt-1 w-full rounded-lg border border-black/15 px-3 py-2 text-sm tabular-nums" /></label>
          </article>
        ))}
      </div>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || plans.length !== 4} onClick={() => void save()} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar metas y bonos'}</button><button type="button" disabled={busy} onClick={() => void load()} className="min-h-10 rounded-lg border border-black/15 bg-white px-3 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" />Actualizar</button></div>
      <p className="text-[11px] text-[#5C5B57]">Referencia de productividad: 20 comercios diarios durante 26 días laborables (520 al mes). La distribución de cantidades entre planes la decide el administrador.</p>
    </section>
  );
}
