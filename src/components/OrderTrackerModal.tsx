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
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { subscribeOrderTracking, updateOrderStatusByAgentToken, updateOrderStatusByOwnerToken, updateOrderStatusRecord } from '../lib/catalogService';
import type { CatalogConfig, OrderStatus, OrderTrackingRecord } from '../types/catalog';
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
import { OberDriverRatingForm } from './OberDriverRatingForm';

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
  const oberTrackingRedirectedRef = useRef('');

  useEffect(() => {
    // Keep the customer's latest order observable even while the tracker panel
    // is closed, so an accepted Ober driver can open the Ober app immediately.
    const nextId = initialOrderId || recentOrderIds[0] || activeOrderId || '';
    if (nextId) {
      setActiveOrderId(nextId);
      setSearchInput(nextId);
    }
  }, [initialOrderId, recentOrderIds]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    const customerBackgroundTracking = !isStoreOwner && !agentActionToken && !ownerActionToken;
    if (!activeOrderId.trim() || (!open && !customerBackgroundTracking)) {
      if (!open) setTracking(null);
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
  }, [open, activeOrderId, storeSlug, isStoreOwner, agentActionToken, ownerActionToken]);

  useEffect(() => {
    if (isStoreOwner || agentActionToken || ownerActionToken || !tracking?.trackingCode || !tracking.storeId) return;
    const status = tracking.oberDelivery?.status;
    // Open Ober as soon as the customer's Ober delivery order is trackable,
    // including merchant review and the waiting-for-driver stage.
    if (!status || !['awaiting_merchant', 'awaiting_dispatch', 'searching', 'no_driver', 'accepted', 'at_pickup', 'picked_up', 'in_transit'].includes(status)) return;
    if (oberTrackingRedirectedRef.current === tracking.id) return;
    if (!/^[0-9a-f-]{36}$/i.test(tracking.trackingCode) || !/^[0-9a-f-]{36}$/i.test(tracking.storeId)) return;
    oberTrackingRedirectedRef.current = tracking.id;
    const query = new URLSearchParams({ tracking_code: tracking.trackingCode, store_id: tracking.storeId });
    const target = 'https://oberr.app/delivery?' + query.toString();
    if (window.parent !== window) {
      window.parent.postMessage({
        type: 'WHATSShop_OBER_DELIVERY_TRACKING',
        tracking_code: tracking.trackingCode,
        store_id: tracking.storeId,
      }, 'https://oberr.app');
    } else {
      window.location.assign(target);
    }
  }, [isStoreOwner, agentActionToken, ownerActionToken, tracking?.id, tracking?.trackingCode, tracking?.storeId, tracking?.oberDelivery?.status]);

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

              {tracking.oberDelivery && (
                <section className={`p-4 border border-[var(--accent)] bg-[var(--canvas)] space-y-3 ${radius}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">Seguimiento de entrega Ober</h3>
                      <p className="text-[11px] text-[var(--ink-muted)]">Estado sincronizado automáticamente</p>
                    </div>
                    <span className="text-[10px] font-semibold px-2 py-1 rounded-full bg-[var(--surface-muted)]">
                      {tracking.oberDelivery.status === 'searching' ? 'Buscando chofer' :
                       tracking.oberDelivery.status === 'accepted' ? 'Chofer asignado' :
                       tracking.oberDelivery.status === 'at_pickup' ? 'Llegó al comercio' :
                       tracking.oberDelivery.status === 'picked_up' ? 'Pedido recogido' :
                       tracking.oberDelivery.status === 'in_transit' ? 'En camino a ti' :
                       tracking.oberDelivery.status === 'delivered' ? 'Entregado' :
                       tracking.oberDelivery.status === 'no_driver' ? 'Sin chofer disponible' :
                       tracking.oberDelivery.status === 'cancelled' ? 'Entrega cancelada' : 'Preparando entrega'}
                    </span>
                  </div>
                  {!tracking.oberDelivery.driver && !['delivered','cancelled'].includes(tracking.oberDelivery.status) && (
                    <p className="text-xs text-[var(--ink-muted)]">
                      {tracking.oberDelivery.status === 'no_driver'
                        ? 'Ober no encontró un conductor disponible todavía. El pedido sigue registrado y se actualizará cuando haya novedades.'
                        : 'Ober está coordinando tu entrega. Te mostraremos los datos del conductor cuando acepte el servicio.'}
                    </p>
                  )}
                  {tracking.oberDelivery.driver && (
                    <div className="rounded-xl border border-[var(--hairline)] p-3 space-y-2">
                      <p className="text-xs font-semibold">Tu conductor</p>
                      <p className="text-sm font-semibold">{tracking.oberDelivery.driver.name}</p>
                      {tracking.oberDelivery.driver.vehicle && (
                        <p className="text-xs text-[var(--ink-muted)]">
                          {[
                            tracking.oberDelivery.driver.vehicle.color,
                            tracking.oberDelivery.driver.vehicle.make,
                            tracking.oberDelivery.driver.vehicle.model,
                            tracking.oberDelivery.driver.vehicle.plate ? 'Placa ' + tracking.oberDelivery.driver.vehicle.plate : '',
                          ].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {tracking.oberDelivery.driver.phone && (
                          <a href={`tel:${tracking.oberDelivery.driver.phone}`} className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-[var(--hairline)] px-3 text-xs font-medium">
                            Llamar al conductor
                          </a>
                        )}
                        {tracking.oberDelivery.driver.rating != null && (
                          <span className="inline-flex min-h-[38px] items-center px-3 text-xs text-[var(--ink-muted)]">
                            ★ {Number(tracking.oberDelivery.driver.rating).toFixed(1)} · {tracking.oberDelivery.driver.completed_trips} entregas/viajes
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                  {tracking.oberDelivery.location && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold">Ubicación actual del conductor</p>
                        <span className="text-[10px] text-[var(--ink-muted)]">GPS en vivo</span>
                      </div>
                      <div className="overflow-hidden rounded-xl border border-[var(--hairline)]">
                        <iframe
                          title="Ubicación en vivo del conductor Ober"
                          src={`https://www.google.com/maps?q=${tracking.oberDelivery.location.latitude},${tracking.oberDelivery.location.longitude}&z=16&output=embed`}
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                          className="w-full h-56 border-0"
                        />
                      </div>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${tracking.oberDelivery.location.latitude},${tracking.oberDelivery.location.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-ink)]"
                      >
                        Ver ubicación en Google Maps
                      </a>
                    </div>
                  )}
                  {tracking.oberDelivery.status === 'delivered' && (
                    <p className="text-xs font-semibold">Tu pedido fue entregado. ¡Gracias por usar Ober!</p>
                  )}

                  {tracking.oberDelivery.status === 'delivered' && tracking.oberDelivery.driver && tracking.trackingCode && tracking.storeId && (
                    <OberDriverRatingForm
                      trackingCode={tracking.trackingCode}
                      storeId={tracking.storeId}
                      driverName={tracking.oberDelivery.driver.name}
                      alreadyRated={tracking.oberDelivery.rating_submitted}
                    />
                  )}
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
