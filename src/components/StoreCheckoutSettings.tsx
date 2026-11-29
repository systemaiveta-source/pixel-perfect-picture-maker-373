import { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { makeId, saveStoreCheckoutOptions } from '../lib/catalogService';
import type { StoreRecord, StoreSettingsRecord, StoreCheckoutPaymentMethod, StoreCheckoutShippingMethod } from '../types/catalog';

export function StoreCheckoutSettings({ store, settings, onSaved }: {
  store: StoreRecord;
  settings: StoreSettingsRecord | null;
  onSaved: () => void;
}) {
  const [paymentEnabled, setPaymentEnabled] = useState(Boolean(settings?.checkoutPaymentEnabled));
  const [shippingEnabled, setShippingEnabled] = useState(Boolean(settings?.checkoutShippingEnabled));
  const [payments, setPayments] = useState<StoreCheckoutPaymentMethod[]>(settings?.checkoutPaymentMethods || []);
  const [shipping, setShipping] = useState<StoreCheckoutShippingMethod[]>(settings?.checkoutShippingMethods || []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    setPaymentEnabled(Boolean(settings?.checkoutPaymentEnabled));
    setShippingEnabled(Boolean(settings?.checkoutShippingEnabled));
    setPayments(settings?.checkoutPaymentMethods || []);
    setShipping(settings?.checkoutShippingMethods || []);
  }, [store.id, settings]);

  const updatePayment = (id: string, patch: Partial<StoreCheckoutPaymentMethod>) =>
    setPayments(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
  const updateShipping = (id: string, patch: Partial<StoreCheckoutShippingMethod>) =>
    setShipping(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));

  const save = async () => {
    setSaving(true);
    setMessage('');
    try {
      const cleanPayments = payments.map(row => ({ ...row, name: row.name.trim().slice(0, 80), instructions: row.instructions.trim().slice(0, 500), checkoutUrl: (row.checkoutUrl || '').trim().slice(0, 500) }));
      const cleanShipping = shipping.map(row => ({ ...row, name: row.name.trim().slice(0, 80), description: row.description.trim().slice(0, 240), price: Math.max(0, Number(row.price) || 0) }));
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
      setMessage('Configuración guardada correctamente.');
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'mt-1 min-h-10 w-full rounded-lg border border-black/15 bg-white px-3 text-sm text-slate-900';
  return (
    <section className="space-y-5 rounded-2xl border border-black/10 bg-white p-5 sm:p-7">
      <div>
        <h2 className="text-xl font-semibold">Pagos y métodos de envío</h2>
        <p className="mt-1 text-sm text-slate-600">Configura cómo pueden pagar y recibir sus pedidos los clientes de {store.storeName}. Ambas opciones son voluntarias.</p>
      </div>

      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span><strong className="block text-sm">Métodos de pago</strong><small className="text-xs text-slate-500">Si lo desactivas, el pedido no pedirá método de pago.</small></span>
          <input type="checkbox" checked={paymentEnabled} onChange={e => setPaymentEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700" />
        </label>
        {paymentEnabled && <>
          {payments.map(method => <div key={method.id} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="text-xs font-medium">Nombre del método<input className={inputClass} value={method.name} onChange={e => updatePayment(method.id, { name: e.target.value })} placeholder="Ej. Transferencia bancaria" /></label>
            <label className="text-xs font-medium">Instrucciones<textarea className={inputClass} rows={2} value={method.instructions} onChange={e => updatePayment(method.id, { instructions: e.target.value })} placeholder="Banco, cuenta, titular o pasos para pagar" /></label>
            <label className="text-xs font-medium sm:col-span-2">Enlace de pasarela / pago en línea (opcional)<input type="url" inputMode="url" className={inputClass} value={method.checkoutUrl || ''} onChange={e => updatePayment(method.id, { checkoutUrl: e.target.value })} placeholder="https://..." /></label>
            <div className="flex items-center gap-3 sm:flex-col sm:items-start">
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={method.requiresProof} onChange={e => updatePayment(method.id, { requiresProof: e.target.checked })} /> Solicitar comprobante</label>
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={method.enabled} onChange={e => updatePayment(method.id, { enabled: e.target.checked })} /> Activo</label>
              <button type="button" onClick={() => setPayments(rows => rows.filter(row => row.id !== method.id))} className="inline-flex min-h-9 items-center gap-1 text-xs text-red-700"><Trash2 size={14}/> Quitar</button>
            </div>
          </div>)}
          <button type="button" onClick={() => setPayments(rows => [...rows, { id: makeId('pay'), name: '', instructions: '', requiresProof: false, checkoutUrl: '', enabled: true }])} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm"><Plus size={16}/> Agregar método de pago</button>
        </>}
      </div>

      <div className="rounded-xl border border-slate-200 p-4 space-y-3">
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span><strong className="block text-sm">Métodos de envío o entrega</strong><small className="text-xs text-slate-500">Puedes ofrecer entrega a domicilio, retiro en tienda u otros.</small></span>
          <input type="checkbox" checked={shippingEnabled} onChange={e => setShippingEnabled(e.target.checked)} className="h-5 w-5 accent-emerald-700" />
        </label>
        {shippingEnabled && <>
          {shipping.map(method => <div key={method.id} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_1fr_140px_auto]">
            <label className="text-xs font-medium">Nombre<input className={inputClass} value={method.name} onChange={e => updateShipping(method.id, { name: e.target.value })} placeholder="Ej. Entrega a domicilio" /></label>
            <label className="text-xs font-medium">Descripción<input className={inputClass} value={method.description} onChange={e => updateShipping(method.id, { description: e.target.value })} placeholder="Zona o tiempo estimado" /></label>
            <label className="text-xs font-medium">Costo (C$ o US$)<input type="number" min="0" step="0.01" className={inputClass} value={method.price} onChange={e => updateShipping(method.id, { price: Number(e.target.value) })} /></label>
            <div className="flex items-center gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={method.enabled} onChange={e => updateShipping(method.id, { enabled: e.target.checked })}/> Activo</label><button type="button" onClick={() => setShipping(rows => rows.filter(row => row.id !== method.id))} aria-label="Quitar envío" className="text-red-700"><Trash2 size={15}/></button></div>
          </div>)}
          <button type="button" onClick={() => setShipping(rows => [...rows, { id: makeId('ship'), name: '', description: '', price: 0, enabled: true }])} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm"><Plus size={16}/> Agregar método de envío</button>
        </>}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#1B5E3A] px-5 text-sm font-semibold text-white disabled:opacity-60"><Save size={16}/>{saving ? 'Guardando…' : 'Guardar configuración'}</button>
        {message && <p role="status" className="text-sm text-slate-600">{message}</p>}
      </div>
    </section>
  );
}
