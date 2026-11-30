import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

interface OrderPaymentProofPageProps {
  orderId: string;
  trackingToken: string;
}

export function OrderPaymentProofPage({ orderId, trackingToken }: OrderPaymentProofPageProps) {
  const [url, setUrl] = useState('');
  const [contentType, setContentType] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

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
          <div className="mt-5 space-y-2">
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
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {downloading ? 'Descargando…' : 'Descargar comprobante'}
            </button>
            <a href={url} target="_blank" rel="noreferrer" className="ml-3 inline-flex min-h-11 items-center text-sm font-semibold text-[#1B5E3A] underline">
              Abrir archivo
            </a>
            {downloadError && <p role="alert" className="text-sm text-red-700">{downloadError}</p>}
          </div>
        )}
      </section>
    </main>
  );
}
