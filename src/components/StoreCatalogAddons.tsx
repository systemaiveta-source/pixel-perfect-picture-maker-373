import { useMemo, useState, type ChangeEvent } from 'react';
import { requestStoreCatalogAddonPayment, uploadValidatedImage } from '../lib/catalogService';
import type { PaymentMethodConfig, ProductCapacityAddonConfig, StoreRecord, ToolAddonConfig, UserProfile } from '../types/catalog';
import { compressImageFile } from '../utils/catalogHelpers';

interface StoreCatalogAddonsProps {
  store: StoreRecord;
  profile: UserProfile;
  productAddons: ProductCapacityAddonConfig[];
  toolAddons: ToolAddonConfig[];
  paymentMethods: PaymentMethodConfig[];
  maxStorageMb: number;
  onSubmitted: (request: Awaited<ReturnType<typeof requestStoreCatalogAddonPayment>>) => void;
  onStorageAdded: (bytes: number) => void;
}

export function StoreCatalogAddons({
  store, profile, productAddons, toolAddons, paymentMethods, maxStorageMb, onSubmitted, onStorageAdded,
}: StoreCatalogAddonsProps) {
  const [kind, setKind] = useState<'products' | 'tool'>('products');
  const [addonId, setAddonId] = useState(productAddons[0]?.id || '');
  const [paymentMethodId, setPaymentMethodId] = useState(paymentMethods.find((item) => item.enabled && item.subscriptions)?.id || '');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [reference, setReference] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const availableMethods = paymentMethods.filter((item) => item.enabled && item.subscriptions);
  const selectedAddon = useMemo(() => (kind === 'products' ? productAddons : toolAddons).find((item) => item.id === addonId), [kind, addonId, productAddons, toolAddons]);
  const price = Number(selectedAddon?.priceUsd || 0);

  const changeKind = (next: 'products' | 'tool') => {
    setKind(next);
    setAddonId(next === 'products' ? productAddons[0]?.id || '' : toolAddons[0]?.id || '');
    setReceiptUrl('');
    setMessage('');
  };

  const uploadReceipt = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    setMessage('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Adjunta un comprobante JPG, PNG o WebP.');
      const compressed = await compressImageFile(file, 1400);
      const uploaded = await uploadValidatedImage(compressed, profile.storageUsedBytes || 0, Math.max(20, maxStorageMb), 'subscription_receipt');
      setReceiptUrl(uploaded.url);
      onStorageAdded(uploaded.bytes);
      setMessage('Comprobante cargado correctamente.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cargar el comprobante.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    const method = availableMethods.find((item) => item.id === paymentMethodId);
    if (!selectedAddon || !method || !receiptUrl) {
      setMessage('Selecciona un complemento, un método de pago y adjunta el comprobante.');
      return;
    }
    if (price <= 0) {
      setMessage('El administrador todavía no ha configurado el precio de este complemento.');
      return;
    }
    setSaving(true);
    setMessage('');
    try {
      const request = await requestStoreCatalogAddonPayment(profile, store, kind, addonId, receiptUrl, reference, method);
      onSubmitted(request);
      setReceiptUrl('');
      setReference('');
      setMessage('Solicitud enviada. El complemento se activará cuando el administrador apruebe el pago; tu plan y vencimiento no cambiarán.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo enviar la solicitud.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-black/10 p-4">
      <div>
        <h3 className="text-sm font-semibold">Ampliar catálogo y herramientas</h3>
        <p className="mt-1 text-xs text-[#5C5B57]">Compra capacidad de productos o herramientas independientes sin cambiar tu plan ni su fecha de vencimiento.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => changeKind('products')} className={'min-h-9 rounded-lg border px-3 text-xs font-semibold ' + (kind === 'products' ? 'border-[#1B5E3A] bg-[#F2F8F2] text-[#1B5E3A]' : 'border-black/15')}>Productos del catálogo</button>
        <button type="button" onClick={() => changeKind('tool')} className={'min-h-9 rounded-lg border px-3 text-xs font-semibold ' + (kind === 'tool' ? 'border-[#1B5E3A] bg-[#F2F8F2] text-[#1B5E3A]' : 'border-black/15')}>Herramientas individuales</button>
      </div>
      <label className="block space-y-1 text-xs font-medium">
        {kind === 'products' ? 'Paquete de productos publicados' : 'Herramienta adicional'}
        <select value={addonId} onChange={(event) => setAddonId(event.target.value)} className="min-h-10 w-full rounded-lg border border-black/15 bg-white px-3">
          {(kind === 'products' ? productAddons : toolAddons).map((item) => <option key={item.id} value={item.id}>
            {kind === 'products' ? '+' + (item as ProductCapacityAddonConfig).quantity.toLocaleString('es-NI') + ' productos' : (item as ToolAddonConfig).label}
          </option>)}
        </select>
      </label>
      <p className="text-sm font-semibold">Total: US${price.toFixed(2)}</p>
      {price <= 0 && <p className="text-xs text-amber-800">Precio pendiente de configuración por el administrador.</p>}
      <label className="block space-y-1 text-xs font-medium">Método de pago
        <select value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.target.value)} className="min-h-10 w-full rounded-lg border border-black/15 bg-white px-3">
          {availableMethods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
        </select>
      </label>
      {availableMethods.filter((method) => method.id === paymentMethodId).map((method) => <div key={method.id} className="rounded-lg bg-[#F7F7F4] p-3 text-xs">
        <p>{method.details}</p><p className="mt-1">{method.instructions}</p>
        {method.checkoutUrl && <a href={method.checkoutUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[#1B5E3A] underline">Abrir enlace de pago</a>}
      </div>)}
      <label className="block space-y-1 text-xs font-medium">Comprobante de pago
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadReceipt} disabled={uploading || saving} className="block w-full text-xs" />
      </label>
      <p className="text-xs text-[#5C5B57]">{receiptUrl ? 'Comprobante adjunto.' : 'Adjunta una imagen JPG, PNG o WebP.'}</p>
      <label className="block space-y-1 text-xs font-medium">Referencia (opcional)
        <input value={reference} onChange={(event) => setReference(event.target.value)} maxLength={120} className="min-h-10 w-full rounded-lg border border-black/15 px-3 text-sm" placeholder="Número de transacción" />
      </label>
      <button type="button" onClick={() => void submit()} disabled={saving || uploading || !receiptUrl || price <= 0 || !selectedAddon || !availableMethods.length} className="min-h-10 w-full rounded-lg bg-[#1B5E3A] px-4 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Enviando solicitud…' : 'Enviar comprobante para aprobación'}</button>
      {message && <p role="status" className="text-xs text-[#5C5B57]">{message}</p>}
    </section>
  );
}
