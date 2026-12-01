import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { CheckCircle2, Clock3, ExternalLink, ImagePlus, Loader2, Megaphone, RefreshCw, Upload, XCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import type { AdvertisingPricingConfig, StoreRecord } from '../types/catalog';
import { STORE_CATEGORIES, getStoreCategoryLabel } from '../data/storeCategories';
import { ResilientImage } from './ResilientImage';

type Placement = 'category' | 'homepage';
type DurationUnit = 'day' | 'week' | 'month';
interface Campaign {
  id: string;
  store_id: string;
  owner_uid: string;
  placement: Placement;
  category_id: string | null;
  image_path: string;
  target_url: string;
  duration_unit: DurationUnit;
  duration_count: number;
  price_usd: number;
  receipt_path: string | null;
  starts_at: string | null;
  ends_at: string | null;
  payment_status: 'pending' | 'verified' | 'rejected';
  approval_status: 'pending' | 'approved' | 'rejected' | 'paused';
  admin_note: string;
  created_at: string;
}
const money = (amount: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
const durationLabel = (unit: DurationUnit, count: number) => `${count} ${unit === 'day' ? (count === 1 ? 'día' : 'días') : unit === 'week' ? (count === 1 ? 'semana' : 'semanas') : (count === 1 ? 'mes' : 'meses')}`;

export function AdvertisingBannerCarousel({ placement, categoryId }: { placement: Placement; categoryId?: string }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [index, setIndex] = useState(0);
  const load = useCallback(async () => {
    let query = supabase.from('advertising_campaigns').select('*')
      .eq('placement', placement).eq('approval_status', 'approved').eq('payment_status', 'verified')
      .lte('starts_at', new Date().toISOString()).gt('ends_at', new Date().toISOString())
      .order('created_at', { ascending: false }).limit(20);
    if (placement === 'category' && categoryId) query = query.eq('category_id', categoryId);
    const { data, error } = await query;
    if (!error) setCampaigns((data || []) as Campaign[]);
  }, [placement, categoryId]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    const channel = supabase.channel(`ad-banners-${placement}-${categoryId || 'all'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'advertising_campaigns' }, () => { void load(); })
      .subscribe();
    return () => { window.clearInterval(timer); void supabase.removeChannel(channel); };
  }, [load, placement, categoryId]);
  useEffect(() => {
    if (campaigns.length < 2) return;
    const timer = window.setInterval(() => setIndex((current) => (current + 1) % campaigns.length), 6000);
    return () => window.clearInterval(timer);
  }, [campaigns.length]);
  if (!campaigns.length) return null;
  const active = campaigns[index % campaigns.length];
  const imageUrl = supabase.storage.from('advertising-banners').getPublicUrl(active.image_path).data.publicUrl;
  return <section aria-label="Publicidad patrocinada" className="relative my-5 overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm">
    <a href={active.target_url || '#'} target={active.target_url ? '_blank' : undefined} rel="noopener noreferrer" onClick={(event) => { if (!active.target_url) event.preventDefault(); }} className="block">
      <div className="relative aspect-[16/5] min-h-[112px] max-h-[250px] w-full bg-[#F2F4EF]">
        <ResilientImage src={imageUrl} alt="Publicidad patrocinada" className="h-full w-full object-cover" fallbackTitle="Publicidad WhatsShop" />
      </div>
    </a>
    <div className="flex items-center justify-between px-3 py-2 text-[10px] text-[#687168]"><span className="font-bold uppercase tracking-wider">Publicidad</span><span>{campaigns.length > 1 ? `${index + 1} / ${campaigns.length}` : 'Anuncio patrocinado'}</span></div>
  </section>;
}

export function AdvertisingCampaignManager({ store, pricing }: { store: StoreRecord; pricing: AdvertisingPricingConfig }) {
  const [placement, setPlacement] = useState<Placement>('category');
  const [unit, setUnit] = useState<DurationUnit>('day');
  const [count, setCount] = useState(1);
  const [targetUrl, setTargetUrl] = useState('');
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const unitPrice = pricing[placement][unit] || 0;
  const total = unitPrice * count;
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('advertising_campaigns').select('*')
      .eq('store_id', store.id).order('created_at', { ascending: false }).limit(30);
    if (!error) setCampaigns((data || []) as Campaign[]);
    setLoading(false);
  }, [store.id]);
  useEffect(() => { void load(); }, [load]);
  const submit = async () => {
    if (!bannerFile || !receiptFile) { setMessage('Adjunta el banner y el comprobante de pago.'); return; }
    if (bannerFile.size > 8 * 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(bannerFile.type)) {
      setMessage('El banner debe ser JPG, PNG o WebP y pesar máximo 8 MB.'); return;
    }
    if (receiptFile.size > 8 * 1024 * 1024 || !['image/jpeg','image/png','image/webp','application/pdf'].includes(receiptFile.type)) {
      setMessage('El comprobante debe ser JPG, PNG, WebP o PDF y pesar máximo 8 MB.'); return;
    }
    setBusy(true); setMessage('');
    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) throw new Error('Inicia sesión nuevamente para enviar tu campaña.');
      const ext = bannerFile.name.split('.').pop()?.toLowerCase() || 'jpg';
      const bannerPath = `${user.id}/${store.id}/${crypto.randomUUID()}.${ext}`;
      const { error: bannerError } = await supabase.storage.from('advertising-banners').upload(bannerPath, bannerFile, { upsert: false, contentType: bannerFile.type, cacheControl: '3600' });
      if (bannerError) throw bannerError;
      const receiptExt = receiptFile.name.split('.').pop()?.toLowerCase() || 'pdf';
      const receiptPath = `${user.id}/${store.id}/${crypto.randomUUID()}.${receiptExt}`;
      const { error: receiptError } = await supabase.storage.from('advertising-receipts').upload(receiptPath, receiptFile, { upsert: false, contentType: receiptFile.type });
      if (receiptError) throw receiptError;
      const { error } = await supabase.from('advertising_campaigns').insert({
        store_id: store.id, owner_uid: user.id, placement,
        category_id: placement === 'category' ? (store.storeCategory || 'tienda') : null,
        image_path: bannerPath, receipt_path: receiptPath, target_url: targetUrl.trim(),
        duration_unit: unit, duration_count: count, price_usd: total,
      });
      if (error) throw error;
      setBannerFile(null); setReceiptFile(null); setTargetUrl('');
      const bannerInput = document.getElementById('ad-banner-file') as HTMLInputElement | null;
      const receiptInput = document.getElementById('ad-receipt-file') as HTMLInputElement | null;
      if (bannerInput) bannerInput.value = '';
      if (receiptInput) receiptInput.value = '';
      setMessage('Solicitud enviada. El administrador verificará el pago y aprobará la publicación.');
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo enviar la campaña.');
    } finally { setBusy(false); }
  };
  const status = (campaign: Campaign) => campaign.approval_status === 'approved' && campaign.payment_status === 'verified' ? 'Aprobada' : campaign.approval_status === 'rejected' || campaign.payment_status === 'rejected' ? 'Rechazada' : campaign.approval_status === 'paused' ? 'Pausada' : 'En revisión';
  return <section className="space-y-5 rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
    <div><div className="flex items-center gap-2"><Megaphone className="h-5 w-5 text-[#1B5E3A]"/><h2 className="text-xl font-bold">Publicidad de mi comercio</h2></div><p className="mt-1 text-sm text-[#687168]">Promociona tu tienda en la página principal o dentro de su categoría. La publicación comienza cuando el administrador verifique el pago y apruebe la campaña.</p></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold">Ubicación del anuncio<select value={placement} onChange={(e) => setPlacement(e.target.value as Placement)} className="mt-1 min-h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm"><option value="category">Página de {getStoreCategoryLabel(store.storeCategory)}</option><option value="homepage">Página principal (todas las categorías)</option></select></label>
      <label className="text-xs font-semibold">Duración<select value={unit} onChange={(e) => setUnit(e.target.value as DurationUnit)} className="mt-1 min-h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm"><option value="day">Por día</option><option value="week">Por semana</option><option value="month">Por mes</option></select></label>
      <label className="text-xs font-semibold">Cantidad<select value={count} onChange={(e) => setCount(Number(e.target.value))} className="mt-1 min-h-11 w-full rounded-lg border border-black/15 bg-white px-3 text-sm">{Array.from({length: unit === 'month' ? 12 : 4}, (_,i) => i+1).map((n) => <option key={n} value={n}>{n} {unit === 'day' ? 'día(s)' : unit === 'week' ? 'semana(s)' : 'mes(es)'}</option>)}</select></label>
      <div className="rounded-lg bg-[#F1F5EF] p-3"><span className="text-xs text-[#667266]">Precio calculado</span><strong className="mt-1 block text-2xl">{money(total)}</strong><span className="text-[10px] text-[#667266]">Tarifa vigente · {money(unitPrice)} por {unit === 'day' ? 'día' : unit === 'week' ? 'semana' : 'mes'}</span></div>
    </div>
    <label className="block text-xs font-semibold">Enlace al abrir el banner (opcional)<input value={targetUrl} onChange={(e) => setTargetUrl(e.target.value)} placeholder="https://tutienda.com o enlace de WhatsApp" className="mt-1 min-h-11 w-full rounded-lg border border-black/15 px-3 text-sm"/></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="rounded-xl border border-dashed border-black/20 p-4 text-xs font-semibold"><span className="mb-2 flex items-center gap-2"><ImagePlus className="h-4 w-4"/>Imagen del banner (máx. 8 MB)</span><input id="ad-banner-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setBannerFile(e.target.files?.[0] || null)} className="block w-full text-xs"/><span className="mt-2 block font-normal text-[#687168]">{bannerFile?.name || 'JPG, PNG o WebP'}</span></label>
      <label className="rounded-xl border border-dashed border-black/20 p-4 text-xs font-semibold"><span className="mb-2 flex items-center gap-2"><Upload className="h-4 w-4"/>Comprobante de pago</span><input id="ad-receipt-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setReceiptFile(e.target.files?.[0] || null)} className="block w-full text-xs"/><span className="mt-2 block font-normal text-[#687168]">{receiptFile?.name || 'Imagen o PDF · máximo 8 MB'}</span></label>
    </div>
    <button type="button" disabled={busy || !bannerFile || !receiptFile || total <= 0} onClick={() => void submit()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#1B5E3A] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? <Loader2 className="h-4 w-4 animate-spin"/> : <Megaphone className="h-4 w-4"/>}{busy ? 'Enviando solicitud...' : 'Enviar campaña para aprobación'}</button>
    {message && <p role="status" className="rounded-lg bg-[#F3F6F1] p-3 text-sm">{message}</p>}
    <div className="border-t border-black/10 pt-4"><div className="mb-3 flex items-center justify-between"><h3 className="font-bold">Mis campañas</h3><button type="button" onClick={() => void load()} className="inline-flex items-center gap-1 text-xs text-[#1B5E3A]"><RefreshCw className="h-3 w-3"/>Actualizar</button></div>
      {loading ? <p className="text-sm text-[#687168]">Cargando campañas...</p> : campaigns.length === 0 ? <p className="text-sm text-[#687168]">Todavía no has enviado anuncios.</p> : <div className="space-y-3">{campaigns.map((campaign) => <article key={campaign.id} className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 sm:flex-row sm:items-center"><img src={supabase.storage.from('advertising-banners').getPublicUrl(campaign.image_path).data.publicUrl} alt="Banner" className="h-20 w-full rounded-lg object-cover sm:w-36"/><div className="min-w-0 flex-1"><p className="text-sm font-bold">{campaign.placement === 'homepage' ? 'Página principal' : getStoreCategoryLabel(campaign.category_id)} · {durationLabel(campaign.duration_unit,campaign.duration_count)}</p><p className="text-xs text-[#687168]">{money(Number(campaign.price_usd))} · {status(campaign)}</p>{campaign.admin_note && <p className="mt-1 text-xs text-rose-700">{campaign.admin_note}</p>}</div></article>)}</div>}
    </div>
  </section>;
}

export function AdvertisingAdminManager() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [receipts, setReceipts] = useState<Record<string,string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string,string>>({});
  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.from('advertising_campaigns').select('*').order('created_at',{ascending:false}).limit(100);
    if (!error) {
      const rows = (data || []) as Campaign[];
      setCampaigns(rows);
      const signed: Record<string,string> = {};
      await Promise.all(rows.filter(row=>row.receipt_path).map(async row => {
        const { data: urlData } = await supabase.storage.from('advertising-receipts').createSignedUrl(row.receipt_path!, 3600);
        if (urlData?.signedUrl) signed[row.id] = urlData.signedUrl;
      }));
      setReceipts(signed);
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const update = async (campaign: Campaign, approve: boolean) => {
    setBusyId(campaign.id);
    try {
      const now = new Date();
      const end = new Date(now);
      if (campaign.duration_unit === 'day') end.setDate(end.getDate() + campaign.duration_count);
      else if (campaign.duration_unit === 'week') end.setDate(end.getDate() + campaign.duration_count * 7);
      else end.setMonth(end.getMonth() + campaign.duration_count);
      const { error } = await supabase.from('advertising_campaigns').update({
        approval_status: approve ? 'approved' : 'rejected',
        payment_status: approve ? 'verified' : 'rejected',
        starts_at: approve ? now.toISOString() : campaign.starts_at,
        ends_at: approve ? end.toISOString() : campaign.ends_at,
        admin_note: (note[campaign.id] || '').trim(),
        updated_at: now.toISOString(),
      }).eq('id',campaign.id);
      if (error) throw error;
      await load();
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo actualizar la campaña.');
    } finally { setBusyId(null); }
  };
  return <section className="space-y-4 rounded-xl border border-black/10 bg-white p-5 sm:p-6"><div><h2 className="text-base font-bold">Solicitudes de publicidad</h2><p className="mt-1 text-xs text-[#687168]">Revisa el banner y el comprobante. Aprobar verifica el pago y programa la duración indicada.</p></div>
    {loading ? <p className="text-sm">Cargando solicitudes...</p> : campaigns.length === 0 ? <p className="text-sm text-[#687168]">No hay solicitudes publicitarias.</p> : <div className="space-y-4">{campaigns.map(campaign => <article key={campaign.id} className="grid gap-3 rounded-xl border border-black/10 p-3 lg:grid-cols-[1fr_1fr]"><div><img src={supabase.storage.from('advertising-banners').getPublicUrl(campaign.image_path).data.publicUrl} alt="Banner solicitado" className="max-h-44 w-full rounded-lg object-cover"/><p className="mt-2 text-xs font-bold">{campaign.placement === 'homepage' ? 'Página principal' : getStoreCategoryLabel(campaign.category_id)} · {durationLabel(campaign.duration_unit,campaign.duration_count)}</p><p className="text-xs">{money(Number(campaign.price_usd))} · {campaign.payment_status} · {campaign.approval_status}</p>{campaign.target_url && <a href={campaign.target_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-[#1B5E3A] underline">Destino del anuncio <ExternalLink className="h-3 w-3"/></a>}</div><div className="space-y-2">{receipts[campaign.id] ? <a href={receipts[campaign.id]} target="_blank" rel="noreferrer" className="block rounded-lg border border-black/10 p-3 text-xs font-semibold text-[#1B5E3A] underline">Abrir comprobante de pago</a> : <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">No se encontró comprobante adjunto.</p>}<textarea value={note[campaign.id] ?? campaign.admin_note ?? ''} onChange={e=>setNote(current=>({...current,[campaign.id]:e.target.value}))} placeholder="Nota para el comercio (opcional)" className="min-h-16 w-full rounded-lg border border-black/15 p-2 text-xs"/><div className="flex flex-wrap gap-2"><button type="button" disabled={busyId===campaign.id} onClick={()=>void update(campaign,true)} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#1B5E3A] px-3 text-xs font-bold text-white disabled:opacity-50"><CheckCircle2 className="h-4 w-4"/>Verificar y aprobar</button><button type="button" disabled={busyId===campaign.id} onClick={()=>void update(campaign,false)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-rose-200 px-3 text-xs font-bold text-rose-700 disabled:opacity-50"><XCircle className="h-4 w-4"/>Rechazar</button></div></div></article>)}</div>}
  </section>;
}
