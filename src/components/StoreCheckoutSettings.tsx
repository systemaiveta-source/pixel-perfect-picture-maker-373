import { useEffect, useState } from 'react';
import { Plus, Save, Trash2, CreditCard, Truck, ShieldCheck, MapPin, Crosshair } from 'lucide-react';
import { makeId, saveStoreCheckoutOptions, updateStorePickupLocation } from '../lib/catalogService';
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
  const [pickupAddress, setPickupAddress] = useState(store.storeAddress || '');
  const [pickupCity, setPickupCity] = useState(store.city || '');
  const [pickupRegion, setPickupRegion] = useState(store.region || '');
  const [pickupLatitude, setPickupLatitude] = useState<number | null>(store.latitude ?? null);
  const [pickupLongitude, setPickupLongitude] = useState<number | null>(store.longitude ?? null);
  const [pickupSaving, setPickupSaving] = useState(false);
  const [pickupLocating, setPickupLocating] = useState(false);
  const [pickupMessage, setPickupMessage] = useState('');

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

  useEffect(() => {
    setPickupAddress(store.storeAddress || '');
    setPickupCity(store.city || '');
    setPickupRegion(store.region || '');
    setPickupLatitude(store.latitude ?? null);
    setPickupLongitude(store.longitude ?? null);
    setPickupMessage('');
  }, [store.id, store.storeAddress, store.city, store.region, store.latitude, store.longitude]);

  const capturePickupLocation = () => {
    if (!navigator.geolocation) {
      setPickupMessage('Este dispositivo no permite capturar GPS. Usa otro dispositivo desde el local.');
      return;
    }
    setPickupLocating(true);
    setPickupMessage('Obteniendo ubicación GPS del comercio…');
    navigator.geolocation.getCurrentPosition(position => {
      setPickupLatitude(position.coords.latitude);
      setPickupLongitude(position.coords.longitude);
      setPickupMessage('Coordenadas capturadas. Confirma que estás físicamente en el punto de recogida.');
      setPickupLocating(false);
    }, () => {
      setPickupMessage('No se pudo obtener el GPS. Revisa los permisos del navegador e inténtalo nuevamente.');
      setPickupLocating(false);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };

  const savePickupLocation = async () => {
    if (pickupLatitude == null || pickupLongitude == null) {
      setPickupMessage('Captura las coordenadas GPS estando en el local antes de guardar.');
      return;
    }
    setPickupSaving(true);
    setPickupMessage('');
    try {
      await updateStorePickupLocation(store, {
        address: pickupAddress, city: pickupCity, region: pickupRegion,
        latitude: pickupLatitude, longitude: pickupLongitude,
      });
      setPickupMessage('Punto de recogida guardado. La tienda ya puede ofrecer OBER cuando el servicio esté habilitado.');
      onSaved();
    } catch (error) {
      setPickupMessage(error instanceof Error ? error.message : 'No se pudo guardar el punto de recogida.');
    } finally {
      setPickupSaving(false);
    }
  };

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
        type: row.type || 'bank_transfer',
        cryptoCurrency: (row.cryptoCurrency || '').trim().toUpperCase().slice(0, 20),
        cryptoNetwork: (row.cryptoNetwork || '').trim().slice(0, 40),
        walletAddress: (row.walletAddress || '').trim().slice(0, 200),
        bankName: (row.bankName || '').trim().slice(0, 100),
        accountNumber: (row.accountNumber || '').trim().slice(0, 80),
        recipientName: (row.recipientName || '').trim().slice(0, 120),
        instructions: (row.instructions || '').trim().slice(0, 500),
        checkoutUrl: (row.checkoutUrl || '').trim().slice(0, 500),
      }));
      const cleanShipping: StoreCheckoutShippingMethod[] = shipping.map(row => ({
        ...row,
        name: row.name.trim().slice(0, 80),
        description: (row.description || '').trim().slice(0, 240),
        zoneName: (row.zoneName || '').trim().slice(0, 100),
        price: Math.max(0, Number(row.price) || 0),
        basePrice: Math.max(0, Number(row.basePrice) || 0),
        pricePerKm: Math.max(0, Number(row.pricePerKm) || 0),
        distanceKm: Math.max(0, Number(row.distanceKm) || 0),
        pricingMode: 'zone',
      }));
      await saveStoreCheckoutOptions(store, {
        paymentEnabled, paymentMethods: cleanPayments,
        shippingEnabled, shippingMethods: cleanShipping,
      });
      try { window.localStorage.removeItem(draftKey); } catch { /* saved remotely already */ }
      setMessage('Configuración guardada correctamente.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la configuración. Tus cambios siguen respaldados en este dispositivo.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700/15';
  const labelClass = 'block min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200';
  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Pagos y entregas</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">Administra la información que verá el cliente al finalizar su pedido en {store.storeName}.</p>
        </div>
        {draftRestored && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">Borrador recuperado</span>}
      </header>

      <section className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900 dark:bg-emerald-950/20">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-emerald-100 p-2 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"><MapPin size={20}/></span>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-slate-100">Punto de recogida para OBER</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">Registra la ubicación exacta del local. El GPS debe capturarse estando en el comercio.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass + ' sm:col-span-2'}>Dirección del comercio
            <input className={inputClass} value={pickupAddress} onChange={e=>setPickupAddress(e.target.value)} placeholder="Calle, avenida, número y referencia"/>
          </label>
          <label className={labelClass}>Municipio / ciudad oficial
            <input className={inputClass} value={pickupCity} onChange={e=>setPickupCity(e.target.value)} placeholder="Ej. Managua o Mateare"/>
          </label>
          <label className={labelClass}>Departamento / región
            <input className={inputClass} value={pickupRegion} onChange={e=>setPickupRegion(e.target.value)} placeholder="Ej. Managua"/>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={capturePickupLocation} disabled={pickupLocating} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-700 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 dark:text-emerald-200 dark:hover:bg-emerald-900/40">
            <Crosshair size={15}/>{pickupLocating ? 'Capturando GPS…' : 'Capturar GPS del local'}
          </button>
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {pickupLatitude != null && pickupLongitude != null ? `GPS: ${pickupLatitude.toFixed(5)}, ${pickupLongitude.toFixed(5)}` : 'GPS pendiente'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={()=>void savePickupLocation()} disabled={pickupSaving || pickupLocating || pickupLatitude == null || pickupLongitude == null} className="min-h-10 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white disabled:opacity-50">{pickupSaving ? 'Guardando punto…' : 'Guardar punto de recogida'}</button>
          {pickupMessage && <p role="status" className="text-xs text-slate-700 dark:text-slate-200">{pickupMessage}</p>}
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-emerald-50 p-2 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"><CreditCard size={20}/></span>
            <div><h3 className="font-semibold text-slate-900 dark:text-slate-100">Métodos de pago</h3><p className="text-xs text-slate-500 dark:text-slate-300">Datos bancarios y opciones para recibir pagos.</p></div>
          </div>
          <input aria-label="Activar métodos de pago" type="checkbox" checked={paymentEnabled} onChange={e => setPaymentEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>
        </div>
        {paymentEnabled && <>
          {payments.map((method, index) => <article key={method.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800 sm:p-4">
            <div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-800 dark:text-slate-100">Método de pago {index + 1}</strong><button type="button" onClick={() => setPayments(rows => rows.filter(row => row.id !== method.id))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 size={14}/> Eliminar</button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Nombre del método<input className={inputClass} value={method.name} onChange={e => updatePayment(method.id,{name:e.target.value})} placeholder="Ej. USDT por TRC20"/></label>
              <label className={labelClass}>Tipo de pago<select className={inputClass} value={method.type || 'bank_transfer'} onChange={e => updatePayment(method.id,{type:e.target.value as StoreCheckoutPaymentMethod['type']})}><option value="bank_transfer">Transferencia bancaria</option><option value="cryptocurrency">Criptomoneda</option></select></label>
              {(method.type || 'bank_transfer') === 'cryptocurrency' ? <>
                <label className={labelClass}>Criptomoneda<input className={inputClass} value={method.cryptoCurrency || ''} onChange={e => updatePayment(method.id,{cryptoCurrency:e.target.value.toUpperCase()})} placeholder="USDT, BTC, ETH"/></label>
                <label className={labelClass}>Red / blockchain<input className={inputClass} value={method.cryptoNetwork || ''} onChange={e => updatePayment(method.id,{cryptoNetwork:e.target.value})} placeholder="TRC20, ERC20, BEP20"/></label>
                <label className={labelClass + ' sm:col-span-2'}>Dirección pública de wallet<input className={inputClass} value={method.walletAddress || ''} onChange={e => updatePayment(method.id,{walletAddress:e.target.value})} placeholder="Dirección para recibir pagos"/></label>
              </> : <>
                <label className={labelClass}>Banco o entidad<input className={inputClass} value={method.bankName || ''} onChange={e => updatePayment(method.id,{bankName:e.target.value})} placeholder="Ej. LAFISE, BAC, Banpro"/></label>
                <label className={labelClass}>Número de cuenta<input className={inputClass} value={method.accountNumber || ''} onChange={e => updatePayment(method.id,{accountNumber:e.target.value})} placeholder="Número de cuenta"/></label>
                <label className={labelClass}>Destinatario / titular<input className={inputClass} value={method.recipientName || ''} onChange={e => updatePayment(method.id,{recipientName:e.target.value})} placeholder="Nombre del titular de la cuenta"/></label>
              </>}
              <label className={labelClass + ' sm:col-span-2'}>Instrucciones para el cliente<textarea className={inputClass} rows={2} value={method.instructions || ''} onChange={e => updatePayment(method.id,{instructions:e.target.value})} placeholder="Indica cómo realizar el pago y qué referencia debe enviar."/></label>
              <label className={labelClass + ' sm:col-span-2'}>Enlace de pago en línea (opcional)<input type="url" inputMode="url" className={inputClass} value={method.checkoutUrl || ''} onChange={e => updatePayment(method.id,{checkoutUrl:e.target.value})} placeholder="https://..."/></label>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-3 dark:border-slate-700">
              <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200"><input type="checkbox" checked={method.requiresProof} onChange={e=>updatePayment(method.id,{requiresProof:e.target.checked})}/> Solicitar comprobante</label>
              <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={method.enabled} onChange={e=>updatePayment(method.id,{enabled:e.target.checked})}/> Método activo</label>
            </div>
          </article>)}
          <button type="button" onClick={() => setPayments(rows => [...rows,{id:makeId('pay'),name:'',type:'bank_transfer',bankName:'',accountNumber:'',recipientName:'',cryptoCurrency:'',cryptoNetwork:'',walletAddress:'',instructions:'',checkoutUrl:'',requiresProof:false,enabled:true}])} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-700 px-4 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"><Plus size={16}/> Agregar método de pago</button>
        </>}
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3"><span className="rounded-lg bg-blue-50 p-2 text-blue-800 dark:bg-blue-950 dark:text-blue-300"><Truck size={20}/></span><div><h3 className="font-semibold text-slate-900 dark:text-slate-100">Métodos de envío y entrega</h3><p className="text-xs text-slate-500 dark:text-slate-300">Configura un monto fijo para cada zona de entrega.</p></div></div>
          <input aria-label="Activar métodos de envío" type="checkbox" checked={shippingEnabled} onChange={e=>setShippingEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700"/>
        </div>
        {shippingEnabled && <>
          {shipping.map((method,index) => <article key={method.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
            <div className="flex items-center justify-between gap-2"><strong className="text-sm text-slate-800 dark:text-slate-100">Opción de entrega {index+1}</strong><button type="button" onClick={()=>setShipping(rows=>rows.filter(row=>row.id!==method.id))} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"><Trash2 size={14}/> Eliminar</button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>Nombre del envío<input className={inputClass} value={method.name} onChange={e=>updateShipping(method.id,{name:e.target.value})} placeholder="Ej. Entrega a domicilio"/></label>
              {<label className={labelClass}>Zona de entrega<input className={inputClass} value={method.zoneName || ''} onChange={e=>updateShipping(method.id,{zoneName:e.target.value})} placeholder="Ej. Centro, periféricos, carretera"/></label>}
              <label className={labelClass}>Costo fijo de entrega (C$ o US$)<input type="text" inputMode="decimal" className={inputClass} value={String(method.price ?? '')} onChange={e=>updateShipping(method.id,{price:e.target.value as unknown as number})} placeholder="0.00"/></label>
              <label className={labelClass + ' sm:col-span-2'}>Descripción para el cliente<input className={inputClass} value={method.description || ''} onChange={e=>updateShipping(method.id,{description:e.target.value})} placeholder="Tiempo estimado, cobertura o condiciones de entrega"/></label>
            </div>
            <label className="flex min-h-9 items-center gap-2 text-xs font-medium text-slate-700"><input type="checkbox" checked={method.enabled} onChange={e=>updateShipping(method.id,{enabled:e.target.checked})}/> Envío activo</label>
          </article>)}
          <button type="button" onClick={()=>setShipping(rows=>[...rows,{id:makeId('ship'),name:'',description:'',pricingMode:'zone',zoneName:'',price:0,basePrice:0,pricePerKm:0,distanceKm:0,enabled:true}])} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-blue-700 px-4 text-sm font-semibold text-blue-800 hover:bg-blue-50"><Plus size={16}/> Agregar método de envío</button>
        </>}
      </section>

      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-4 dark:border-slate-700">
        <button type="button" onClick={()=>void save()} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#1B5E3A] px-5 text-sm font-semibold text-white shadow-sm hover:bg-[#164b2e] disabled:opacity-60"><Save size={16}/>{saving?'Guardando…':'Guardar cambios'}</button>
        <span role="status" aria-live="polite" className="text-sm text-slate-600 dark:text-slate-300">{message || 'Los cambios se respaldan automáticamente en este dispositivo hasta que los guardes.'}</span>
      </footer>
      <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-300"><ShieldCheck size={15} className="mt-0.5 shrink-0"/> Cambiar de aplicación o volver después no elimina el borrador. Los cambios se aplican a la tienda cuando presionas Guardar cambios.</p>
    </section>
  );
}
