import { Check, Copy, Download, ExternalLink, MessageCircle, QrCode, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { CatalogConfig, CatalogProduct } from '../types/catalog';
import {
  buildMetaCommerceCsv,
  buildSocialPreviewUrl,
  buildWhatsAppShareCatalogUrl,
  buildWhatsAppWelcomeSnippet,
  getEffectivePublicUrl,
} from '../utils/catalogHelpers';

interface WhatsAppPublishPanelProps {
  config: CatalogConfig;
  products: CatalogProduct[];
  readOnlyPublicUrl?: boolean;
  onUpdateConfig: (patch: Partial<CatalogConfig>) => void;
}

export function WhatsAppPublishPanel({
  config,
  products,
  readOnlyPublicUrl = true,
  onUpdateConfig,
}: WhatsAppPublishPanelProps) {
  const publicUrl = getEffectivePublicUrl(config);
  const shareableStoreUrl = buildSocialPreviewUrl(config);
  const welcomeSnippet = buildWhatsAppWelcomeSnippet(config, shareableStoreUrl);
  const shareUrl = buildWhatsAppShareCatalogUrl(config, shareableStoreUrl);
  const facebookShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareableStoreUrl)}`;

  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedField, setCopiedField] = useState<'url' | 'welcome' | 'instagram' | 'tiktok' | null>(null);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareableStoreUrl, {
      width: 440,
      margin: 2,
      color: {
        dark: '#171716',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [shareableStoreUrl]);

  const handleCopy = async (
    text: string,
    field: 'url' | 'welcome' | 'instagram' | 'tiktok'
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `qr-catalogo-${config.storeName.toLowerCase().replace(/\s+/g, '-') || 'whatsapp'}.png`;
    a.click();
  };

  const handleDownloadMetaCsv = () => {
    if (products.length === 0) return;
    const csv = buildMetaCommerceCsv(config, products, publicUrl);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalogo-meta-${config.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'tienda'}.csv`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Keep the object URL alive long enough for mobile browsers to start saving.
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div className="space-y-6">
      {/* 1. Enlace público único + Redes Sociales */}
      <section className="space-y-3">
        <div>
          <h2 className="text-xs font-semibold text-neutral-900">
            1. Tu enlace público exclusivo
          </h2>
          <p className="text-xs text-neutral-600 mt-1 leading-relaxed">
            Comparte este enlace en tu perfil de WhatsApp Business y en tus redes sociales para que tus clientes vean únicamente tu catálogo y te envíen pedidos directo a tu WhatsApp.
          </p>
        </div>

        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-neutral-600">
            Dirección pública única de tu tienda
          </label>
          <div className="flex items-center gap-2">
            <input
              type="url"
              readOnly={readOnlyPublicUrl}
              value={shareableStoreUrl}
              onChange={(e) => {
                if (!readOnlyPublicUrl) {
                  onUpdateConfig({ publicCatalogUrl: e.target.value });
                }
              }}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono-num rounded-lg border border-black/15 bg-neutral-50 focus:outline-none focus:ring-2 focus:ring-[#171716]"
            />
            <button
              type="button"
              onClick={() => handleCopy(shareableStoreUrl, 'url')}
              className="min-h-[38px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 shrink-0 cursor-pointer"
            >
              {copiedField === 'url' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'url' ? 'Copiado' : 'Copiar'}</span>
            </button>
          </div>
        </div>

        {/* Botones de publicación en redes sociales */}
        <div className="space-y-2 pt-1">
          <span className="block text-[11px] font-medium text-neutral-600">
            Compartir catálogo en redes sociales
          </span>
          <div className="grid grid-cols-2 gap-2">
            <a
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>

            <a
              href={facebookShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Facebook</span>
            </a>

            <button
              type="button"
              onClick={() =>
                handleCopy(
                  `Explora nuestro catálogo actualizado y haz tu pedido por WhatsApp aquí: ${shareableStoreUrl}`,
                  'instagram'
                )
              }
              className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
            >
              {copiedField === 'instagram' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'instagram' ? 'Copiado p/ IG' : 'Instagram Bio/Story'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleCopy(shareableStoreUrl, 'tiktok')}
              className="min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
            >
              {copiedField === 'tiktok' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'tiktok' ? 'Copiado p/ TikTok' : 'Enlace p/ TikTok'}</span>
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-neutral-50 border border-black/10 space-y-2 text-xs text-neutral-700 leading-relaxed">
          <p className="font-semibold text-neutral-900">Cómo activarlo en WhatsApp Business:</p>
          <p>
            <span className="font-semibold">1. Perfil de empresa:</span> Abre WhatsApp Business, ve a Ajustes → Herramientas para la empresa → Perfil de empresa → <span className="font-medium">Sitio web</span> y pega este enlace.
          </p>
          <p>
            <span className="font-semibold">2. Mensaje de bienvenida:</span> Activa el mensaje de bienvenida y pega el texto de abajo para que todo cliente nuevo reciba tu catálogo al instante.
          </p>
          <p>
            <span className="font-semibold">3. Respuesta rápida:</span> Guarda ese mismo mensaje con el atajo <span className="font-mono-num">/catalogo</span> para enviarlo en cualquier chat.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-neutral-700">
              Mensaje listo para WhatsApp Business
            </span>
            <button
              type="button"
              onClick={() => handleCopy(welcomeSnippet, 'welcome')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#171716] hover:underline cursor-pointer"
            >
              {copiedField === 'welcome' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedField === 'welcome' ? 'Mensaje copiado' : 'Copiar mensaje'}</span>
            </button>
          </div>
          <textarea
            readOnly
            rows={5}
            value={welcomeSnippet}
            className="w-full p-3 text-xs rounded-lg bg-neutral-50 border border-black/10 text-neutral-800 focus:outline-none"
          />
        </div>
      </section>

      {/* 2. Código QR para Estados e Impresos */}
      <section className="pt-5 border-t border-black/10 space-y-3">
        <div className="flex items-center gap-2">
          <QrCode className="w-4 h-4 text-neutral-700" />
          <h2 className="text-xs font-semibold text-neutral-900">
            2. Código QR para Estados de WhatsApp y tienda
          </h2>
        </div>
        <p className="text-xs text-neutral-600 leading-relaxed">
          Descarga este QR para publicarlo en tus Estados de WhatsApp, tarjetas o mostrador. Al escanearlo, abre tu catálogo listo para recibir pedidos en tu WhatsApp.
        </p>

        <div className="p-4 rounded-lg border border-black/10 bg-white flex flex-col sm:flex-row items-center gap-4">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`Código QR de ${config.storeName}`}
              className="w-28 h-28 rounded border border-black/10 shrink-0"
            />
          ) : (
            <div className="w-28 h-28 rounded bg-neutral-100 flex items-center justify-center text-xs text-neutral-400 shrink-0">
              Generando QR
            </div>
          )}

          <div className="flex-1 space-y-2.5 text-center sm:text-left">
            <p className="text-xs font-medium text-neutral-900">
              {config.storeName} · {products.length} productos
            </p>
            <p className="text-[11px] text-neutral-500 break-all">{publicUrl}</p>
            <button
              type="button"
              onClick={handleDownloadQr}
              disabled={!qrDataUrl}
              className="min-h-[38px] px-4 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar QR (PNG)</span>
            </button>
          </div>
        </div>
      </section>

      {/* 3. Sincronizar con el Catálogo Nativo de Meta / WhatsApp */}
      <section className="pt-5 border-t border-black/10 space-y-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-4 h-4 text-neutral-700" />
          <h2 className="text-xs font-semibold text-neutral-900">
            3. Exportar catálogo para Meta Commerce / WhatsApp
          </h2>
        </div>
        <p className="text-xs text-neutral-600 leading-relaxed">
          Descarga un archivo CSV con los productos de esta tienda para importarlos en el catálogo de Facebook e Instagram mediante Meta Commerce Manager.
        </p>
        <div className="rounded-lg border border-black/10 bg-neutral-50 p-3 space-y-1 text-xs text-neutral-700">
          <p className="font-semibold text-neutral-900">{products.length} productos incluidos en el archivo</p>
          <p>Se exportan nombre, descripción, precio, disponibilidad, SKU/ID, enlace del catálogo e imagen cuando tiene una URL pública.</p>
          {products.some(product => !/^https?:\/\//i.test((product.imageUrl || product.galleryUrls?.[0] || '').trim()) && !(product.imageUrl || '').startsWith('/')) && (
            <p className="text-amber-800">Algunos productos no tienen una imagen con URL pública. Meta necesitará una URL pública de imagen para mostrar esos productos.</p>
          )}
          {products.length === 0 && <p className="text-amber-800">Agrega productos al catálogo antes de descargar el archivo.</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleDownloadMetaCsv}
            disabled={products.length === 0}
            className="min-h-[40px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Descargar CSV para Meta ({products.length})</span>
          </button>

          <a
            href="https://business.facebook.com/commerce/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 underline"
          >
            <span>Abrir Meta Commerce Manager</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </section>
    </div>
  );
}
