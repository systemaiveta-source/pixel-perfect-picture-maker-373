import {
  CheckCircle2,
  Clock,
  MessageCircle,
  Loader2,
  Package,
  Search,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { subscribeOrderTracking, updateOrderStatusByAgentToken, updateOrderStatusByOwnerToken, updateOrderStatusRecord } from '../lib/catalogService';
import type { CatalogConfig, OrderStatus, OrderTrackingRecord } from '../types/catalog';
import { supabase } from '../lib/supabase';
import {
  buildOrderTrackingUrl,
  formatPrice,
  getOrderStatusLabel,
  getRadiusClass,
  sanitizePhoneDigits,
  sanitizeCustomerPhoneDigits,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { OrderReviewForm } from './OrderReviewForm';

interface OrderTrackerModalProps {
  open: boolean;
  onClose: () => void;
  config: CatalogConfig;
  storeSlug: string;
  initialOrderId?: string;
  recentOrderIds?: string[];
  agentActionToken?: string;
  ownerActionToken?: string;
  isStoreOwner?: boolean;
}

const TRACKING_STEPS: { status: OrderStatus; label: string }[] = [
  { status: 'pending', label: 'Pendiente' },
  { status: 'confirmed', label: 'Confirmado' },
  { status: 'preparing', label: 'En preparación' },
  { status: 'shipped', label: 'Enviado' },
  { status: 'completed', label: 'Entregado' },
];

function getStepIndex(status: OrderStatus): number {
  const idx = TRACKING_STEPS.findIndex((s) => s.status === status);
  return idx >= 0 ? idx : 0;
}

export function OrderTrackerModal({
  open,
  onClose,
  config,
  storeSlug,
  initialOrderId = '',
  recentOrderIds = [],
  agentActionToken = '',
  ownerActionToken = '',
  isStoreOwner = false,
}: OrderTrackerModalProps) {
  const [activeOrderId, setActiveOrderId] = useState(
    initialOrderId || recentOrderIds[0] || ''
  );
  const [searchInput, setSearchInput] = useState(
    initialOrderId || recentOrderIds[0] || ''
  );
  const [tracking, setTracking] = useState<OrderTrackingRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState<OrderStatus>('confirmed');
  const [agentNote, setAgentNote] = useState('');
  const [agentUpdating, setAgentUpdating] = useState(false);
  const [agentError, setAgentError] = useState('');
  const [oberTrackingAvailable, setOberTrackingAvailable] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextId = initialOrderId || recentOrderIds[0] || activeOrderId || '';
    if (nextId) {
      setActiveOrderId(nextId);
      setSearchInput(nextId);
    }
  }, [open, initialOrderId, recentOrderIds]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !activeOrderId.trim()) {
      setTracking(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    const unsubscribe = subscribeOrderTracking(
      activeOrderId.trim(),
      storeSlug,
      (rec) => {
        setTracking(rec);
        setLoading(false);
      },
      () => {
        setError('No se pudo consultar el estado del pedido.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [open, activeOrderId, storeSlug]);

  useEffect(() => {
    let active = true;
    let checking = false;
    let interval: number | undefined;
    setOberTrackingAvailable(false);
    if (!open || !tracking?.trackingCode) return () => { active = false; };
    const checkOberDelivery = async () => {
      if (checking || !active) return;
      checking = true;
      try {
        const { data, error } = await supabase.functions.invoke('get-ober-delivery-tracking', {
          body: { tracking_code: tracking.trackingCode },
        });
        if (!active) return;
        const available = !error && data?.available === true;
        setOberTrackingAvailable(available);
        if (available && interval !== undefined) window.clearInterval(interval);
      } catch {
        if (active) setOberTrackingAvailable(false);
      } finally {
        checking = false;
      }
    };
    void checkOberDelivery();
    interval = window.setInterval(() => { void checkOberDelivery(); }, 10000);
    return () => {
      active = false;
      if (interval !== undefined) window.clearInterval(interval);
    };
  }, [open, tracking?.trackingCode]);

  if (!open) return null;

  const radius = getRadiusClass(config.cardRadius);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    if (!cleaned) return;
    setActiveOrderId(cleaned);
  };

  const renderStatusIcon = (status: OrderStatus) => {
    switch (status) {
      case 'shipped':
        return <Truck className="w-5 h-5" />;
      case 'completed':
        return <CheckCircle2 className="w-5 h-5" />;
      case 'cancelled':
        return <XCircle className="w-5 h-5" />;
      case 'preparing':
      case 'confirmed':
        return <Package className="w-5 h-5" />;
      case 'pending':
      default:
        return <Clock className="w-5 h-5" />;
    }
  };

  const handleAgentStatusUpdate = async () => {
    if ((!agentActionToken && !ownerActionToken && !isStoreOwner) || !tracking || agentUpdating) return;
    // iOS Safari blocks opening WhatsApp after an awaited network request.
    // Reserve the tab synchronously during the button gesture, then navigate
    // it once the database confirms the new status.
    const whatsappWindow = window.open('about:blank', '_blank');
    setAgentUpdating(true);
    setAgentError('');
    try {
      const result = agentActionToken
        ? await updateOrderStatusByAgentToken(tracking.id, agentActionToken, agentStatus, agentNote)
        : ownerActionToken
          ? await updateOrderStatusByOwnerToken(tracking.id, ownerActionToken, agentStatus, agentNote)
          : isStoreOwner
            ? { ...(await updateOrderStatusRecord(tracking.id, agentStatus, agentNote)), storeName: config.storeName, status: agentStatus, shippingNote: agentNote.trim().slice(0, 240) }
            : null;
      if (!result) throw new Error('No tienes permiso para actualizar este pedido.');
      // Always send the canonical public tracking URL with this order's ID.
      // Never reuse the current admin/action URL, which may omit ?pedido=...
      const customerTrackingUrl = buildOrderTrackingUrl(config, tracking.trackingCode, storeSlug);
      const message = result.status === 'completed'
        ? `¡Hola ${result.customerName}! Tu pedido en ${result.storeName} ha sido entregado. ¡Gracias por tu compra! Puedes calificar tu experiencia aquí: ${customerTrackingUrl}`
        : `Hola ${result.customerName}, el estado de tu pedido en ${result.storeName} cambió a: ${getOrderStatusLabel(result.status)}.${result.shippingNote ? ` Detalle: ${result.shippingNote}.` : ''} Puedes consultar el seguimiento aquí: ${customerTrackingUrl}`;
      const phone = sanitizeCustomerPhoneDigits(result.customerPhone);
      if (phone) {
        const destination = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        if (whatsappWindow && !whatsappWindow.closed) {
          whatsappWindow.location.href = destination;
        } else {
          // Same-tab navigation is allowed by iOS even when popups are blocked.
          window.location.assign(destination);
        }
      } else {
        whatsappWindow?.close();
        setAgentError('El estado se actualizó, pero el pedido no tiene un número de WhatsApp válido.');
      }
    } catch (err) {
      whatsappWindow?.close();
      setAgentError(err instanceof Error ? err.message : 'No se pudo actualizar el pedido.');
    } finally {
      setAgentUpdating(false);
    }
  };

  const currentStep = tracking ? getStepIndex(tracking.status) : 0;
  const whatsappAskUrl = tracking
    ? `https://wa.me/${sanitizePhoneDigits(config.whatsappNumber)}?text=${encodeURIComponent(
        `Hola ${config.storeName}, consulto por mi pedido #${tracking.id.slice(-6).toUpperCase()} (${tracking.itemsSummary}).`
      )}`
    : `https://wa.me/${sanitizePhoneDigits(config.whatsappNumber)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-tracker-title"
    >
      <div
        className={`w-full max-w-lg max-h-[90vh] overflow-y-auto bg-[var(--surface)] text-[var(--ink)] border border-[var(--hairline)] shadow-2xl ${radius}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[var(--hairline)] flex items-center justify-between gap-4">
          <div>
            <h2 id="order-tracker-title" className="text-lg font-semibold">
              Estado y envío de pedido
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Actualización en tiempo real · {config.storeName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar seguimiento de pedido"
            className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!initialOrderId && recentOrderIds.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                Tus pedidos recientes en esta tienda
              </p>
              <div className="flex flex-wrap gap-2">
                {recentOrderIds.slice(0, 5).map((id) => {
                  const selected = activeOrderId === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveOrderId(id);
                        setSearchInput(id);
                      }}
                      className={`px-3 py-1.5 text-xs font-mono-num border transition-colors cursor-pointer ${radius} ${
                        selected
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                          : 'bg-[var(--canvas)] text-[var(--ink)] border-[var(--hairline)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      #{id.slice(-6).toUpperCase()}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {!initialOrderId && <form onSubmit={handleSearchSubmit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)] pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Ingresa tu código de pedido (ej. ord-...)"
                aria-label="Código de pedido"
                className={`w-full min-h-[40px] pl-9 pr-3 py-2 text-xs font-mono-num bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}
              />
            </div>
            <button
              type="submit"
              className={`min-h-[40px] px-4 py-2 text-xs font-medium bg-[var(--ink)] text-[var(--canvas)] hover:opacity-90 cursor-pointer shrink-0 ${radius}`}
            >
              Buscar
            </button>
          </form>}

          {loading && (
            <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
              Consultando estado de tu pedido...
            </div>
          )}

          {error && (
            <div
              className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] text-xs text-[var(--ink-muted)] ${radius}`}
            >
              {error}
            </div>
          )}

          {!loading && !error && activeOrderId && !tracking && (
            <div
              className={`p-5 border border-[var(--hairline)] bg-[var(--canvas)] text-center space-y-1.5 ${radius}`}
            >
              <p className="text-sm font-medium">No encontramos ese pedido</p>
              <p className="text-xs text-[var(--ink-muted)]">
                Verifica el código completo recibido al enviar tu pedido por WhatsApp.
              </p>
            </div>
          )}

          {!loading && tracking && (
            <div className="space-y-4">
              {/* Order Summary Card with Product Image */}
              <div
                className={`p-4 border border-[var(--hairline)] bg-[var(--canvas)] flex items-start gap-3.5 ${radius}`}
              >
                <div
                  className={`w-16 h-16 shrink-0 overflow-hidden bg-[var(--surface-muted)] border border-[var(--hairline)] ${radius}`}
                >
                  <ResilientImage
                    src={tracking.coverImageUrl}
                    alt={tracking.itemsSummary}
                    fallbackTitle={tracking.storeName}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono-num font-semibold">
                      Pedido #{tracking.id.slice(-6).toUpperCase()}
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {formatPrice(tracking.totalAmount, tracking.currency)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--ink-muted)] line-clamp-2">
                    {tracking.itemsSummary}
                  </p>
                </div>
              </div>

              {/* Current Status Highlight */}
              <div
                className={`p-4 border flex items-start gap-3 ${radius} ${
                  tracking.status === 'shipped'
                    ? 'border-[var(--accent)] bg-[var(--surface-muted)]'
                    : tracking.status === 'cancelled'
                      ? 'border-red-300 bg-red-50/70 text-red-950'
                      : 'border-[var(--hairline)] bg-[var(--surface-muted)]'
                }`}
              >
                <div className="mt-0.5 shrink-0 text-[var(--accent)]">
                  {renderStatusIcon(tracking.status)}
                </div>
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-semibold">
                    Estado actual: {getOrderStatusLabel(tracking.status)}
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {tracking.status === 'pending' &&
                      'Tu pedido fue recibido y está esperando confirmación del vendedor.'}
                    {tracking.status === 'confirmed' &&
                      'El vendedor confirmó tu pedido y lo está agendando.'}
                    {tracking.status === 'preparing' &&
                      'Tu pedido está siendo alistado para despacho.'}
                    {tracking.status === 'shipped' &&
                      'Tu pedido ya fue enviado hacia tu dirección de entrega.'}
                    {tracking.status === 'completed' &&
                      'Tu pedido fue entregado exitosamente.'}
                    {tracking.status === 'cancelled' &&
                      'Este pedido fue cancelado por la tienda.'}
                  </p>
                  {tracking.shippingNote && (
                    <div
                      className={`mt-2 px-3 py-2 border border-[var(--hairline)] bg-[var(--surface)] text-xs ${radius}`}
                    >
                      <span className="font-semibold">Mensaje de la tienda: </span>
                      <span>{tracking.shippingNote}</span>
                    </div>
                  )}
                </div>
              </div>

              {oberTrackingAvailable && (
                <a
                  href={`https://oberr.app/delivery?tracking_code=${encodeURIComponent(tracking.trackingCode)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full min-h-[46px] px-4 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity ${radius}`}
                >
                  <Truck className="w-5 h-5" />
                  Ver conductor en el mapa de Ober
                </a>
              )}

              {(agentActionToken || ownerActionToken || isStoreOwner) && (
                <section className={`p-4 border border-[var(--accent)] bg-[var(--surface)] space-y-3 ${radius}`}>
                  <div>
                    <h3 className="text-sm font-semibold">{agentActionToken ? "Acciones del agente asignado" : "Administrar pedido"}</h3>
                    <p className="text-xs text-[var(--ink-muted)]">{agentActionToken ? 'Este enlace privado solo autoriza al agente asignado a este pedido.' : ownerActionToken ? 'Este enlace privado autoriza al propietario registrado de esta tienda.' : 'Sesión del propietario verificada: puedes administrar este pedido.'}</p>
                  </div>
                  <select
                    value={agentStatus}
                    onChange={(event) => setAgentStatus(event.target.value as OrderStatus)}
                    className={`w-full min-h-[42px] px-3 text-sm border border-[var(--hairline)] bg-[var(--canvas)] ${radius}`}
                    aria-label="Nuevo estado del pedido"
                  >
                    <option value="pending">Pendiente</option>
                    <option value="confirmed">Confirmado</option>
                    <option value="preparing">En preparación</option>
                    <option value="shipped">Enviado</option>
                    <option value="completed">Entregado</option>
                    <option value="cancelled">Cancelado</option>
                  </select>
                  <textarea
                    value={agentNote}
                    onChange={(event) => setAgentNote(event.target.value.slice(0, 240))}
                    rows={2}
                    placeholder="Nota para el cliente (opcional)"
                    className={`w-full px-3 py-2 text-xs border border-[var(--hairline)] bg-[var(--canvas)] ${radius}`}
                  />
                  {agentError && <p role="alert" className="text-xs text-red-600">{agentError}</p>}
                  <button
                    type="button"
                    onClick={handleAgentStatusUpdate}
                    disabled={agentUpdating}
                    className={`w-full min-h-[44px] px-4 py-2 inline-flex items-center justify-center gap-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-60 ${radius}`}
                  >
                    {agentUpdating ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                    {agentUpdating ? 'Actualizando pedido...' : 'Enviar nuevo estado'}
                  </button>
                </section>
              )}

              {/* Step Timeline */}
              {tracking.status !== 'cancelled' && (
                <div className="space-y-2 pt-1">
                  <p className="text-[11px] font-medium text-[var(--ink-muted)]">
                    Progreso del pedido
                  </p>
                  <div className="grid grid-cols-5 gap-1.5">
                    {TRACKING_STEPS.map((step, idx) => {
                      const reached = idx <= currentStep;
                      return (
                        <div key={step.status} className="space-y-1.5">
                          <div
                            className={`h-1.5 w-full ${radius} ${
                              reached
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--surface-muted)]'
                            }`}
                          />
                          <p
                            className={`text-[10px] leading-tight ${
                              reached
                                ? 'font-semibold text-[var(--ink)]'
                                : 'text-[var(--ink-muted)]'
                            }`}
                          >
                            {step.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tracking.status === 'completed' && (
                <OrderReviewForm trackingCode={tracking.trackingCode} config={config} />
              )}

              <a
                href={whatsappAskUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`w-full min-h-[42px] px-4 py-2 inline-flex items-center justify-center gap-2 text-xs font-medium border border-[var(--hairline)] bg-[var(--canvas)] hover:bg-[var(--surface-muted)] transition-colors ${radius}`}
              >
                <MessageCircle className="w-4 h-4" />
                <span>Escribir a {config.storeName} por WhatsApp</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
