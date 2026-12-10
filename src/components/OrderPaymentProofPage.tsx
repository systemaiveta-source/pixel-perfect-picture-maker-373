import { useEffect, useState } from 'react';
import { requestOberDelivery, updateOrderPaymentStatusRecord, updateOrderStatusRecord } from '../lib/catalogService';
import { supabase } from '../lib/supabase';

interface OrderPaymentProofPageProps {
  orderId: string;
  trackingToken: string;
}

interface OwnerOrderAction {
  paymentStatus: string;
  status: string;
  deliveryPreference: string | null;
  externalDeliveryId: string | null;
  externalDeliveryStatus: string | null;
}

export function OrderPaymentProofPage({ orderId, trackingToken }: OrderPaymentProofPageProps) {
  const [url, setUrl] = useState('');
  const [contentType, setContentType] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [ownerOrder, setOwnerOrder] = useState<OwnerOrderAction | null>(null);
  const [approving, setApproving] = useState(false);
  const [approvalMessage, setApprovalMessage] = useState('');
  const [approvalError, setApprovalError] = useState('');

  useEffect(() => {
    let active = true;
    const loadOwnerAction = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        // RLS limits this read to orders the signed-in store owner may manage.
        const { data, error: orderError } = await supabase
          .from('orders')
          .select('owner_uid,payment_status,status,delivery_preference,external_delivery_id,external_delivery_status')
          .eq('id', orderId)
          .maybeSingle();
        if (orderError || !data || data.owner_uid !== user.id || !active) return;
        setOwnerOrder({
          paymentStatus: String(data.payment_status || ''),
          status: String(data.status || ''),
          deliveryPreference: data.delivery_preference ? String(data.delivery_preference) : null,
          externalDeliveryId: data.external_delivery_id ? String(data.external_delivery_id) : null,
          externalDeliveryStatus: data.external_delivery_status ? String(data.external_delivery_status) : null,
        });
      } catch {
        // Public/customer proof viewing remains available if owner authorization cannot be checked.
      }
    };
    void loadOwnerAction();
    return () => { active = false; };
  }, [orderId]);

  useEffect(() => {
    let active = true;
    const loadProof = async () => {
      if (!orderId || !trackingToken) {
        setError('El enlace del comprobante está incompleto.');
        setLoading(false);
        return;
      }
      try {
        const { data, error: invokeError } = await supabase.functions.invoke('get-order-payment-proof', {
          body: { orderId, trackingToken },
        });
        if (invokeError) {
          let detail = 'No se pudo abrir el comprobante. Inténtalo nuevamente.';
          try {
            const response = (invokeError as { context?: Response }).context;
            const payload = response ? await response.clone().json() : null;
            if (typeof payload?.error === 'string') detail = payload.error;
          } catch {
            // Keep the safe generic message when the response body is unavailable.
          }
          throw new Error(detail);
        }
        if (!data?.signedUrl) throw new Error(data?.error || 'No se encontró el comprobante de este pedido.');
        if (active) {
          setUrl(data.signedUrl);
          setContentType(data.contentType || '');
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'No se pudo abrir el comprobante.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadProof();
    return () => { active = false; };
  }, [orderId, trackingToken]);

  const handleApproveAndRequestDriver = async () => {
    if (approving || !ownerOrder) return;
    setApproving(true);
    setApprovalError('');
    setApprovalMessage('');
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Inicia sesión como administrador de la tienda para aprobar este comprobante.');
      const { data: latest, error: readError } = await supabase
        .from('orders')
        .select('owner_uid,payment_status,status,delivery_preference,external_delivery_id,external_delivery_status')
        .eq('id', orderId)
        .maybeSingle();
      if (readError || !latest || latest.owner_uid !== user.id) {
        throw new Error('No tienes permisos para aprobar el comprobante de esta tienda.');
      }

      if (latest.payment_status === 'submitted') {
        await updateOrderPaymentStatusRecord(orderId, 'verified');
      } else if (!['verified', 'not_required'].includes(String(latest.payment_status))) {
        throw new Error('El comprobante ya no está pendiente de validación.');
      }

      let dispatch: { delivery_id: string; status: string } | null = null;
      if (latest.status !== 'confirmed') {
        // This transition dispatches OBER after payment verification, if selected.
        await updateOrderStatusRecord(orderId, 'confirmed');
        if (latest.delivery_preference === 'ober') {
          const { data: refreshed, error: refreshError } = await supabase
            .from('orders')
            .select('external_delivery_id,external_delivery_status')
            .eq('id', orderId)
            .maybeSingle();
          if (refreshError) throw new Error(refreshError.message);
          if (refreshed?.external_delivery_id) {
            dispatch = { delivery_id: String(refreshed.external_delivery_id), status: String(refreshed.external_delivery_status || 'requested') };
          }
        }
      } else if (latest.delivery_preference === 'ober' && !latest.external_delivery_id) {
        // Also supports a previously confirmed order whose driver dispatch did not run.
        dispatch = await requestOberDelivery(orderId);
      } else if (latest.delivery_preference === 'ober' && latest.external_delivery_id) {
        dispatch = { delivery_id: String(latest.external_delivery_id), status: String(latest.external_delivery_status || 'requested') };
      }

      const { data: finalOrder } = await supabase
        .from('orders')
        .select('payment_status,status,delivery_preference,external_delivery_id,external_delivery_status')
        .eq('id', orderId)
        .maybeSingle();
      if (finalOrder) {
        setOwnerOrder({
          paymentStatus: String(finalOrder.payment_status || 'verified'),
          status: String(finalOrder.status || 'confirmed'),
          deliveryPreference: finalOrder.delivery_preference ? String(finalOrder.delivery_preference) : null,
          externalDeliveryId: finalOrder.external_delivery_id ? String(finalOrder.external_delivery_id) : null,
          externalDeliveryStatus: finalOrder.external_delivery_status ? String(finalOrder.external_delivery_status) : null,
        });
      }
      if (latest.delivery_preference === 'ober') {
        if (!dispatch?.delivery_id) throw new Error('El pago fue procesado, pero WhatsShop no pudo confirmar la referencia del despacho OBER. Revisa el pedido antes de volver a intentarlo.');
        setApprovalMessage(`Pago confirmado. OBER recibió la solicitud de entrega (estado: ${dispatch.status}).`);
      } else {
        setApprovalMessage('Pago confirmado y pedido aprobado.');
      }
    } catch (err) {
      setApprovalError(err instanceof Error ? err.message : 'No se pudo confirmar el pago ni solicitar el conductor.');
    } finally {
      setApproving(false);
    }
  };

  const needsOwnerAction = Boolean(ownerOrder && (
    ownerOrder.paymentStatus === 'submitted' ||
    ownerOrder.status !== 'confirmed' ||
    (ownerOrder.deliveryPreference === 'ober' && !ownerOrder.externalDeliveryId)
  ));

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center p-4">
      <section className="w-full max-w-2xl rounded-2xl border border-black/10 bg-white p-5 sm:p-7 shadow-sm">
        <h1 className="text-lg font-semibold">Comprobante de pago</h1>
        <p className="mt-1 text-sm text-[#66645F]">WhatsShop · Pedido #{orderId.slice(-6).toUpperCase()}</p>
        {loading ? (
          <div className="py-16 text-center text-sm text-[#66645F]">Cargando comprobante seguro…</div>
        ) : error ? (
          <div role="alert" className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</div>
        ) : contentType === 'application/pdf' ? (
          <iframe title="Comprobante de pago" src={url} className="mt-5 h-[70vh] w-full rounded-lg border border-black/10" />
        ) : (
          <img src={url} alt="Comprobante de pago del pedido" className="mt-5 mx-auto max-h-[70vh] w-auto max-w-full rounded-lg object-contain" />
        )}
        {url && (
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              disabled={downloading}
              onClick={async () => {
                setDownloading(true);
                setDownloadError('');
                try {
                  const response = await fetch(url);
                  if (!response.ok) throw new Error('No se pudo descargar el archivo. Vuelve a abrir el enlace del comprobante.');
                  const blob = await response.blob();
                  const objectUrl = URL.createObjectURL(blob);
                  const anchor = document.createElement('a');
                  anchor.href = objectUrl;
                  anchor.download = `comprobante-${orderId}.${contentType === 'application/pdf' ? 'pdf' : contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg'}`;
                  anchor.style.display = 'none';
                  document.body.appendChild(anchor);
                  anchor.click();
                  anchor.remove();
                  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
                } catch (err) {
                  setDownloadError(err instanceof Error ? err.message : 'No se pudo descargar el comprobante.');
                } finally {
                  setDownloading(false);
                }
              }}
              className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto"
            >
              {downloading ? 'Descargando…' : 'Descargar comprobante'}
            </button>
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center px-2 text-sm font-semibold text-[#1B5E3A] underline">
              Abrir archivo
            </a>
          </div>
        )}
        {needsOwnerAction && (
          <div className="mt-5 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-sm font-semibold text-[#174B31]">
              {ownerOrder?.deliveryPreference === 'ober' ? 'Entrega OBER' : 'Validación del pago'}
            </p>
            <button
              type="button"
              disabled={approving || loading || Boolean(error)}
              onClick={() => void handleApproveAndRequestDriver()}
              className="min-h-14 w-full touch-manipulation rounded-lg bg-emerald-700 px-4 py-3 text-base font-bold leading-snug text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {approving ? 'Confirmando pago y solicitando chofer…' : ownerOrder?.deliveryPreference === 'ober' ? '✓ Confirmar pago y solicitar chofer OBER' : '✓ Confirmar comprobante y pedido'}
            </button>
            <p className="text-xs leading-relaxed text-emerald-900">
              {ownerOrder?.deliveryPreference === 'ober'
                ? 'Al aprobar el comprobante, WhatsShop confirma el pedido y solicita automáticamente un conductor a OBER.'
                : 'Al aprobar, el pago quedará verificado y el pedido confirmado.'}
            </p>
          </div>
        )}
        {ownerOrder?.externalDeliveryId && (
          <p className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
            OBER recibió la solicitud. Estado del servicio: {ownerOrder.externalDeliveryStatus || 'solicitado'}.
          </p>
        )}
        {approvalMessage && <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm font-medium text-emerald-900">{approvalMessage}</p>}
        {approvalError && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{approvalError}</p>}
        {downloadError && <p role="alert" className="mt-3 text-sm text-red-700">{downloadError}</p>}
      </section>
    </main>
  );
}
