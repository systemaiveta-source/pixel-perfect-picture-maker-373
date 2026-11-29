import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, CreditCard, Truck, ShieldCheck } from 'lucide-react';
import { makeId, saveStoreCheckoutOptions } from '../lib/catalogService';
import type { StoreRecord, StoreSettingsRecord, StoreCheckoutPaymentMethod, StoreCheckoutShippingMethod } from '../types/catalog';

type CheckoutDraft = {
  paymentEnabled: boolean;
  shippingEnabled: boolean;
  payments: StoreCheckoutPaymentMethod[];
  shipping: StoreCheckoutShippingMethod[];
  savedAt: number;
};

function readDraft(key: string): CheckoutDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CheckoutDraft;
    if (!parsed || !Array.isArray(parsed.payments) || !Array.isArray(parsed.shipping)) return null;
    return parsed;
  } catch { return null; }
}

export function StoreCheckoutSettings({ store, settings, onSaved }: {
  store: StoreRecord;
  settings: StoreSettingsRecord | null;
  onSaved: () => void;
}) {
  const draftKey = `whatsshop:checkout-settings-draft:${store.id}`;
  const initialDraft = readDraft(draftKey);
  const [paymentEnabled, setPaymentEnabled] = useState(() => initialDraft?.paymentEnabled ?? Boolean(settings?.checkoutPaymentEnabled));
  const [shippingEnabled, setShippingEnabled] = useState(() => initialDraft?.shippingEnabled ?? Boolean(settings?.checkoutShippingEnabled));
  const [payments, setPayments] = useState<StoreCheckoutPaymentMethod[]>(() => initialDraft?.payments ?? settings?.checkoutPaymentMethods ?? []);
  const [shipping, setShipping] = useState<StoreCheckoutShippingMethod[]>(() => initialDraft?.shipping ?? settings?.checkoutShippingMethods ?? []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [draftRestored] = useState(Boolean(initialDraft));

  // Keep every edit locally before the browser can be suspended by Android/iOS
  // app switching, a file picker, or an accidental tab reload.
  useEffect(() => {
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({
        paymentEnabled, shippingEnabled, payments, shipping, savedAt: Date.now(),
      } satisfies CheckoutDraft));
    } catch {
      setMessage('No se pudo crear el respaldo local. Mantén esta pantalla abierta hasta guardar.');
    }
  }, [draftKey, paymentEnabled, shippingEnabled, payments, shipping]);

  const updatePayment = (id: string, patch: Partial<StoreCheckoutPaymentMethod>) =>
    setPayments(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  const updateShipping = (id: string, patch: Partial<StoreCheckoutShippingMethod>) =>
    setShipping(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));

  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      const cleanPayments = payments.map(row => ({
        ...row,
        name: row.name.trim().slice(0, 80),
        bankName: (row.bankName || '').trim().slice(0, 100),
        accountNumber: (row.accountNumber || '').trim().slice(0, 80),
        recipientName: (row.recipientName || '').trim().slice(0, 120),
        instructions: (row.instructions || '').trim().slice(0, 500),
        checkoutUrl: (row.checkoutUrl || '').trim().slice(0, 500),
      }));
      const cleanShipping = shipping.map(row => ({
        ...row,
        name: row.name.trim().slice(0, 80),
        description: (row.description || '').trim().slice(0, 240),
        zoneName: (row.zoneName || '').trim().slice(0, 100),
        price: Math.max(0, Number(row.price) || 0),
        basePrice: Math.max(0, Number(row.basePrice) || 0),
        pricePerKm: Math.max(0, Number(row.pricePerKm) || 0),
        distanceKm: Math.max(0, Number(row.distanceKm) || 0),
        pricingMode: row.pricingMode || 'fixed',
      }));
      if (paymentEnabled && (!cleanPayments.some(row => row.enabled) || cleanPayments.some(row => row.enabled && !row.name))) {
        throw new Error('Agrega al menos un método de pago activo y asígnale un nombre.');
      }
      if (shippingEnabled && (!cleanShipping.some(row => row.enabled) || cleanShipping.some(row => row.enabled && !row.name))) {
        throw new Error('Agrega al menos un método de envío activo y asígnale un nombre.');
      }
      await saveStoreCheckoutOptions(store, {
        paymentEnabled, paymentMethods: cleanPayments,
        shippingEnabled, shippingMethods: cleanShipping,
      });
      setPayments(cleanPayments);
      setShipping(cleanShipping);
      try { window.localStorage.removeItem(draftKey); } catch { /* saved remotely already */ }
      setMessage('Configuración guardada correctamente.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la configuración. Tus cambios siguen respaldados en este dispositivo.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/15';
  const labelClass = 'block min-w-0 text-xs font-semibold text-slate-700';
  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">Pagos y entregas</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">Administra la información que verá el cliente al finalizar su pedido en {store.storeName}.</p>
        </div>
        {draftRestored && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Borrador recuperado</span>}
      </header>

      <section className="space-y-4 rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-emerald-50 p-2 text-emerald-800"><CreditCard size={20}/></span>
            <div><h3 className="font-semibold text-slate-900">Métodos de pago</h3><p className="text-xs text-slate-500">Datos bancarios y opciones para recibir pagos.</p></div>
          </div>
          <input aria-label="Activar métodos de pago" type="checkbox" checked={paymentEnabled} onChange={e => setPaymentEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>
        </div>
        {paymentEnabled && <>
          {payments.map((method, index) => <article key={method.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-800">Método de pago {index + 1}</strong><button type="button" onClick={() => setPayments(rows => rows.filter(row => row.id !== method.id))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 size={14}/> Eliminar</button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Nombre del método<input className={inputClass} value={method.name} onChange={e => updatePayment(method.id,{name:e.target.value})} placeholder="Ej. Transferencia bancaria"/></label>
              <label className={labelClass}>Banco o entidad<input className={inputClass} value={method.bankName || ''} onChange={e => updatePayment(method.id,{bankName:e.target.value})} placeholder="Ej. LAFISE, BAC, Banpro"/></label>
              <label className={labelClass}>Número de cuenta<input className={inputClass} value={method.accountNumber || ''} onChange={e => updatePayment(method.id,{accountNumber:e.target.value})} placeholder="Número de cuenta"/></label>
              <label className={labelClass}>Destinatario / titular<input className={inputClass} value={method.recipientName || ''} onChange={e => updatePayment(method.id,{recipientName:e.target.value})} placeholder="Nombre del titular de la cuenta"/></label>
              <label className={labelClass + ' sm:col-span-2'}>Instrucciones para el cliente<textarea className={inputClass} rows={2} value={method.instructions || ''} onChange={e => updatePayment(method.id,{instructions:e.target.value})} placeholder="Indica cómo realizar el pago y qué referencia debe enviar."/></label>
              <label className={labelClass + ' sm:col-span-2'}>Enlace de pago en línea (opcional)<input type="url" inputMode="url" className={inputClass} value={method.checkoutUrl || ''} onChange={e => updatePayment(method.id,{checkoutUrl:e.target.value})} placeholder="https://..."/></label>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-3">
              <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={method.requiresProof} onChange={e=>updatePayment(method.id,{requiresProof:e.target.checked})}/> Solicitar comprobante</label>
              <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={method.enabled} onChange={e=>updatePayment(method.id,{enabled:e.target.checked})}/> Método activo</label>
            </div>
          </article>)}
          <button type="button" onClick={() => setPayments(rows => [...rows,{id:makeId('pay'),name:'',bankName:'',accountNumber:'',recipientName:'',instructions:'',checkoutUrl:'',requiresProof:false,enabled:true}])} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-700 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"><Plus size={16}/> Agregar método de pago</button>
        </>}
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3"><span className="rounded-lg bg-blue-50 p-2 text-blue-800"><Truck size={20}/></span><div><h3 className="font-semibold text-slate-900">Métodos de envío y entrega</h3><p className="text-xs text-slate-500">Define tarifas fijas, por zona o por distancia.</p></div></div>
          <input aria-label="Activar métodos de envío" type="checkbox" checked={shippingEnabled} onChange={e=>setShippingEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>
        </div>
        {shippingEnabled && <>
          {shipping.map((method,index) => <article key={method.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-800">Opción de entrega {index+1}</strong><button type="button" onClick={()=>setShipping(rows=>rows.filter(row=>row.id!==method.id))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 size={14}/> Eliminar</button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Nombre del envío<input className={inputClass} value={method.name} onChange={e=>updateShipping(method.id,{name:e.target.value})} placeholder="Ej. Entrega a domicilio"/></label>
              <label className={labelClass}>Tipo de tarifa<select className={inputClass} value={method.pricingMode || 'fixed'} onChange={e=>updateShipping(method.id,{pricingMode:e.target.value as 'fixed'|'zone'|'distance'})}><option value="fixed">Monto fijo</option><option value="zone">Por zona</option><option value="distance">Por distancia</option></select></label>
              {method.pricingMode === 'zone' && <label className={labelClass}>Zona de entrega<input className={inputClass} value={method.zoneName || ''} onChange={e=>updateShipping(method.id,{zoneName:e.target.value})} placeholder="Ej. Centro, periféricos, carretera"/></label>}
              {method.pricingMode === 'distance' ? <>
                <label className={labelClass}>Tarifa base<input type="number" min="0" step="0.01" className={inputClass} value={method.basePrice ?? 0} onChange={e=>updateShipping(method.id,{basePrice:Number(e.target.value)})}/></label>
                <label className={labelClass}>Precio por kilómetro<input type="number" min="0" step="0.01" className={inputClass} value={method.pricePerKm ?? 0} onChange={e=>updateShipping(method.id,{pricePerKm:Number(e.target.value)})}/></label>
                <label className={labelClass}>Distancia de referencia (km)<input type="number" min="0" step="0.1" className={inputClass} value={method.distanceKm ?? 0} onChange={e=>updateShipping(method.id,{distanceKm:Number(e.target.value)})}/></label>
              </> : <label className={labelClass}>Costo de envío (C$ o US$)<input type="number" min="0" step="0.01" className={inputClass} value={method.price} onChange={e=>updateShipping(method.id,{price:Number(e.target.value)})}/></label>}
              <label className={labelClass + ' sm:col-span-2'}>Descripción para el cliente<input className={inputClass} value={method.description || ''} onChange={e=>updateShipping(method.id,{description:e.target.value})} placeholder="Tiempo estimado, cobertura o condiciones de entrega"/></label>
            </div>
            <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={method.enabled} onChange={e=>updateShipping(method.id,{enabled:e.target.checked})}/> Envío activo</label>
          </article>)}
          <button type="button" onClick={()=>setShipping(rows=>[...rows,{id:makeId('ship'),name:'',description:'',pricingMode:'fixed',zoneName:'',price:0,basePrice:0,pricePerKm:0,distanceKm:0,enabled:true}])} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-700 px-4 text-sm font-semibold text-blue-800 hover:bg-blue-50"><Plus size={16}/> Agregar método de envío</button>
        </>}
      </section>

      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4">
        <button type="button" onClick={()=>void save()} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#1B5E3A] px-5 text-sm font-semibold text-white shadow-sm hover:bg-[#164b2e] disabled:opacity-60"><Save size={16}/>{saving?'Guardando…':'Guardar cambios'}</button>
        <span role="status" aria-live="polite" className="text-sm text-slate-600">{message || 'Los cambios se respaldan automáticamente en este dispositivo hasta que los guardes.'}</span>
      </footer>
      <p className="flex items-start gap-2 text-xs text-slate-500"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Cambiar de aplicación o volver después no elimina el borrador. Los cambios se aplican a la tienda cuando presionas Guardar cambios.</p>
    </section>
  );
}
