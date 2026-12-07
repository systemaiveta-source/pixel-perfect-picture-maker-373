import { useEffect, useState } from 'react';
import { CalendarClock, Gift, Sparkles } from 'lucide-react';
import { supabase } from '../lib/supabase';

type PromotionBanner = {
  id: string;
  name: string;
  description?: string;
  banner_image_url?: string;
  bonus_branches?: number;
  applies_to: 'membership' | 'branches' | 'both';
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  annual_only: boolean;
  minimum_branches: number;
  minimum_memberships: number;
  plan_ids: string[];
  starts_at: string | null;
  ends_at: string | null;
};

const money = (value: number) => '$' + Number(value || 0).toFixed(2) + ' USD';
const planNames: Record<string, string> = { initial: 'Inicial', gold: 'Pro', business: 'Empresarial', corporate: 'Corporativo', 'trial-month': 'Mes de prueba' };
const dateLabel = (value: string | null) => value
  ? new Intl.DateTimeFormat('es-NI', { dateStyle: 'long', timeZone: 'America/Managua' }).format(new Date(value))
  : 'Sin fecha de vencimiento';

export function ActivePromotionBanner({ onAcquire }: { onAcquire?: () => void } = {}) {
  const [promotions, setPromotions] = useState<PromotionBanner[]>([]);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data, error } = await supabase.rpc('get_active_promotion_banners');
      if (active && !error && Array.isArray(data)) setPromotions(data as PromotionBanner[]);
    };
    void load();
    const channel = supabase.channel('active-promotion-banners')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'branch_promotions' }, () => { void load(); })
      .subscribe();
    const refresh = window.setInterval(() => { void load(); }, 60000);
    return () => { active = false; window.clearInterval(refresh); void supabase.removeChannel(channel); };
  }, []);

  if (!promotions.length) return null;
  return <section aria-label="Promociones especiales activas" className="my-4 space-y-3">
    {promotions.map((promo) => {
      const discount = promo.discount_type === 'percent' ? Number(promo.discount_value) + '%' : money(promo.discount_value);
      const applies = promo.applies_to === 'both' ? 'membresía principal y sucursales adicionales' : promo.applies_to === 'membership' ? 'membresía principal' : 'sucursales adicionales';
      const conditions = [
        promo.annual_only ? 'Válida únicamente con pago anual' : 'Válida para pagos mensuales y anuales',
        Number(promo.minimum_branches) > 1 ? 'Mínimo ' + promo.minimum_branches + ' sucursales' : '',
        Number(promo.minimum_memberships) > 1 ? 'Mínimo ' + promo.minimum_memberships + ' membresías' : '',
        promo.plan_ids?.length ? 'Planes: ' + promo.plan_ids.map((id) => planNames[id] || id).join(', ') : 'Todos los planes',
      ].filter(Boolean);
      return <article key={promo.id} className="relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-r from-[#173D2D] via-[#1B5E3A] to-[#8A5A22] p-4 text-white shadow-lg sm:p-5">
        <div className="pointer-events-none absolute -right-8 -top-10 h-36 w-36 rounded-full border-[18px] border-white/10" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em]"><Sparkles size={13}/> Promoción especial</div>
            {promo.banner_image_url && <img src={promo.banner_image_url} alt={promo.name} className="mb-3 max-h-40 w-full rounded-xl object-cover" />}
            <h2 className="text-lg font-extrabold leading-tight sm:text-xl">{promo.name}</h2>
            {promo.description && <p className="mt-1 text-xs text-white/90">{promo.description}</p>}
            {Number(promo.bonus_branches || 0)>0 && <p className="mt-1 text-xs font-bold text-amber-100">Incluye {promo.bonus_branches} sucursal(es) adicional(es).</p>}
            <p className="mt-1 text-sm text-white/90">Ahorra <strong className="text-2xl">{discount}</strong> en {applies}.</p>
            <p className="mt-2 text-xs text-white/85">{conditions.join(' · ')}</p>
            <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-100"><CalendarClock size={13}/> Válida hasta: {dateLabel(promo.ends_at)}</p>
          </div>
          <div className="flex shrink-0 flex-col items-center gap-2"><div className="grid h-12 w-12 place-items-center rounded-2xl border border-white/25 bg-white/10"><Gift size={25}/></div>{onAcquire ? <button type="button" onClick={onAcquire} className="rounded-full bg-white px-4 py-2 text-xs font-extrabold text-[#17472D] shadow-md transition hover:bg-amber-100">Adquirir plan <span aria-hidden="true">→</span></button> : <a href="/crear" className="rounded-full bg-white px-4 py-2 text-xs font-extrabold text-[#17472D] shadow-md transition hover:bg-amber-100">Adquirir plan <span aria-hidden="true">→</span></a>}</div>
        </div>
      </article>;
    })}
  </section>;
}
