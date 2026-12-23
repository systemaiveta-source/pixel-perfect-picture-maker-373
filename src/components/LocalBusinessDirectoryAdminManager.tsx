import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Store } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Listing = {
  id: string; business_name: string; category: string; phone: string; whatsapp_number: string;
  address: string; city: string; region: string; membership_status: 'active'|'expired'|'suspended';
  membership_started_at: string; membership_expires_at: string; created_at: string; created_by: string;
};
type Payment = { id: string; listing_id: string; sales_agent_id: string; amount_nio: number; received_at: string; membership_expires_at: string; recorded_by: string };

export function LocalBusinessDirectoryAdminManager() {
  const [listings,setListings]=useState<Listing[]>([]);
  const [payments,setPayments]=useState<Payment[]>([]);
  const [query,setQuery]=useState('');
  const [loading,setLoading]=useState(true);
  const [feedback,setFeedback]=useState('');
  const [savingId,setSavingId]=useState<string|null>(null);
  const load=useCallback(async()=>{
    setLoading(true);setFeedback('');
    const [l,p]=await Promise.all([
      supabase.from('local_business_listings').select('*').order('created_at',{ascending:false}).limit(1000),
      supabase.from('local_business_directory_payments').select('*').order('created_at',{ascending:false}).limit(1000),
    ]);
    if(l.error||p.error)setFeedback(l.error?.message||p.error?.message||'No se pudo cargar el directorio.');
    setListings((l.data||[]) as Listing[]);setPayments((p.data||[]) as Payment[]);setLoading(false);
  },[]);
  useEffect(()=>{void load();},[load]);
  const visible=useMemo(()=>{const term=query.trim().toLocaleLowerCase();return listings.filter(x=>!term||[x.business_name,x.category,x.address,x.city,x.region,x.phone,x.whatsapp_number].some(v=>String(v||'').toLocaleLowerCase().includes(term)));},[listings,query]);
  const setStatus=async(item:Listing,status:'active'|'suspended')=>{
    setSavingId(item.id);setFeedback('');
    const {error}=await supabase.from('local_business_listings').update({membership_status:status}).eq('id',item.id);
    if(error)setFeedback(error.message);else{setFeedback(status==='suspended'?'Comercio suspendido.':'Comercio reactivado.');await load();}
    setSavingId(null);
  };
  const paymentByListing=useMemo(()=>{const map=new Map<string,Payment[]>();payments.forEach(p=>map.set(p.listing_id,[...(map.get(p.listing_id)||[]),p]));return map;},[payments]);
  const activeCount=listings.filter(x=>x.membership_status==='active'&&new Date(x.membership_expires_at)>new Date()).length;
  const totalCollected=payments.reduce((sum,p)=>sum+Number(p.amount_nio||0),0);
  return <section className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <article className="rounded-xl border bg-white p-4"><p className="text-xs text-[#667168]">Comercios registrados</p><p className="mt-1 text-2xl font-bold">{listings.length}</p></article>
      <article className="rounded-xl border bg-white p-4"><p className="text-xs text-[#667168]">Afiliaciones vigentes</p><p className="mt-1 text-2xl font-bold">{activeCount}</p></article>
      <article className="rounded-xl border bg-white p-4"><p className="text-xs text-[#667168]">Efectivo registrado</p><p className="mt-1 text-2xl font-bold">C$ {totalCollected.toLocaleString('es-NI',{minimumFractionDigits:2})}</p></article>
    </div>
    <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-3">
      <label className="flex min-h-10 flex-1 items-center gap-2 rounded-lg border px-3"><Search className="h-4 w-4 text-[#78847A]"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar comercio, ciudad o teléfono…" className="w-full min-w-0 text-sm outline-none"/></label>
      <button type="button" onClick={()=>void load()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-xs font-semibold"><RefreshCw className="h-4 w-4"/>Actualizar</button>
    </div>
    {feedback&&<p role="status" className="rounded-lg border bg-white p-3 text-xs">{feedback}</p>}
    {loading?<p className="rounded-xl border bg-white p-6 text-center text-sm text-[#667168]">Cargando directorio…</p>:visible.length===0?<p className="rounded-xl border bg-white p-6 text-center text-sm text-[#667168]">No hay comercios que coincidan.</p>:<div className="space-y-3">{visible.map(item=>{
      const expired=new Date(item.membership_expires_at)<=new Date();
      const status=expired?'Vencido':item.membership_status==='suspended'?'Suspendido':'Activo';
      const itemPayments=paymentByListing.get(item.id)||[];
      const statusClass=status==='Activo'?'bg-[#EAF3E8] text-[#267A45]':status==='Vencido'?'bg-[#FFF4D6] text-[#805B16]':'bg-[#FDECEC] text-[#A33A3A]';
      return <article key={item.id} className="rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#EEF4EB] text-[#267A45]"><Store className="h-5 w-5"/></span><div className="min-w-0"><h3 className="font-bold text-[#273128]">{item.business_name}</h3><p className="mt-0.5 text-xs text-[#687469]">{item.category} · {[item.address,item.city,item.region].filter(Boolean).join(', ')}</p><p className="mt-1 text-xs text-[#687469]">{item.phone}{item.whatsapp_number ? ' · WhatsApp '+item.whatsapp_number : ''}</p></div></div>
          <span className={'rounded-full px-3 py-1 text-[11px] font-bold '+statusClass}>{status}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs text-[#687469]"><span>Vigencia: {new Date(item.membership_started_at).toLocaleDateString('es-NI')} – {new Date(item.membership_expires_at).toLocaleDateString('es-NI')}</span><span>{itemPayments.length} pago(s) · C$ {itemPayments.reduce((sum,p)=>sum+Number(p.amount_nio||0),0).toFixed(2)}</span></div>
        {item.membership_status!=='suspended'&&!expired?<button type="button" disabled={savingId===item.id} onClick={()=>void setStatus(item,'suspended')} className="mt-3 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">Suspender comercio</button>:item.membership_status==='suspended'&&!expired?<button type="button" disabled={savingId===item.id} onClick={()=>void setStatus(item,'active')} className="mt-3 rounded-lg border border-[#CFE0D0] px-3 py-2 text-xs font-semibold text-[#1B5E3A] disabled:opacity-50">Reactivar comercio</button>:null}
      </article>;
    })}</div>}
    <div className="rounded-xl border bg-white p-4"><h3 className="font-semibold">Historial general de cobros</h3>{payments.length===0?<p className="mt-2 text-xs text-[#687469]">Aún no hay pagos registrados.</p>:<div className="mt-2 max-h-72 space-y-2 overflow-y-auto">{payments.map(p=><div key={p.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 text-xs"><span>Comercio {listings.find(x=>x.id===p.listing_id)?.business_name||p.listing_id.slice(0,8)} · {new Date(p.received_at).toLocaleDateString('es-NI')}</span><strong>C$ {Number(p.amount_nio).toFixed(2)}</strong></div>)}</div>}</div>
  </section>;
}
