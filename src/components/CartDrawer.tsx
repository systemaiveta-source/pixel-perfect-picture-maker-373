import { Check, Copy, MapPin, MessageCircle, Minus, Plus, ShoppingBag, Trash2, Truck, X } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { makeId } from '../lib/catalogService';
import type { CartItem, CatalogConfig, CatalogProduct, StoreCheckoutPaymentMethod, StoreCheckoutShippingMethod } from '../types/catalog';
import {
  buildOrderSummaryText,
  buildOrderTrackingUrl,
  buildWhatsAppOrderUrl,
  formatPrice,
  getRadiusClass,
  parseRestaurantExtras,
  type OrderCustomerDetails,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { getRestaurantSelectedOptions, getRestaurantSelectionPrice, getRestaurantUnitBasePrice, parseRestaurantOptionGroups } from '../utils/restaurantOptions';
import { resolveCheckoutContact, type SavedCustomerContact } from '../utils/customerProfile';
import { OBER_MERCHANT_UNAVAILABLE_MESSAGE, isOberMerchantUnavailableError } from '../utils/oberQuote';

interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
  config: CatalogConfig;
  products: CatalogProduct[];
  cartItems: CartItem[];
  onUpdateQuantity: (productId: string, variant: string, delta: number, selectedExtras?: string[]) => void;
  onRemoveItem: (productId: string, variant: string, selectedExtras?: string[]) => void;
  onClearCart: () => void;
  onOberCheckoutComplete?: (trackingCode: string) => void;
  paymentEnabled?: boolean;
  paymentMethods?: StoreCheckoutPaymentMethod[];
  shippingEnabled?: boolean;
  shippingMethods?: StoreCheckoutShippingMethod[];
  oberAvailable?: boolean;
  oberPickupConfigured?: boolean;
  onSubmitOrder?: (
    customer: OrderCustomerDetails,
    draftOrderId: string,
    proofFile?: File
  ) => Promise<{ trackingCode: string; paymentProofUrl?: string } | null>;
  onOpenOrderTracker?: (orderId: string) => void;
  savedProfileContact?: SavedCustomerContact | null;
  onQuoteOberDelivery?: (latitude: number, longitude: number) => Promise<{
    feeMinor: number;
    currency: string;
    currencyExponent: number;
    distanceMeters: number;
    expiresAt: string;
  }>;
}

function getCartExtraLabels(product: CatalogProduct, selectedExtras: string[], _products: CatalogProduct[], currency: CatalogConfig['currency']): string {
  const legacy = parseRestaurantExtras(product.categoryData?.extras).filter(extra => selectedExtras.includes(extra.name));
  const configured = getRestaurantSelectedOptions(product.categoryData?.optionGroups, selectedExtras);
  return [...legacy, ...configured].map(extra => `${extra.name} (+${formatPrice(extra.price,currency)})`).join(', ');
}

function getLinkedCartExtras(selectedExtras: string[], products: CatalogProduct[]): CatalogProduct[] {
  return products.filter(product => selectedExtras.includes('linked-product-extra::' + product.id));
}

export function CartDrawer({
  open,
  onClose,
  config,
  products,
  cartItems,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOberCheckoutComplete,
  onSubmitOrder,
  onOpenOrderTracker,
  paymentEnabled = false,
  paymentMethods = [],
  shippingEnabled = false,
  shippingMethods = [],
  oberAvailable = false,
  oberPickupConfigured = false,
  savedProfileContact = null,
  onQuoteOberDelivery,
}: CartDrawerProps) {
  const [customer, setCustomer] = useState<OrderCustomerDetails>({
    name: '',
    phone: '',
    address: '',
    paymentMethod: '',
    shippingMethod: shippingMethods.find(method => method.enabled)?.name || '',
    deliveryProvider: (() => { try { return typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('delivery') === 'ober' || window.sessionStorage.getItem('whatsshop:preferred-delivery') === 'ober') ? 'ober' : 'store'; } catch { return 'store'; } })(),
    notes: '',
  });
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [orderSent, setOrderSent] = useState(false);
  const [draftOrderId, setDraftOrderId] = useState<string>(() => makeId('ord'));
  const [recordedOrderId, setRecordedOrderId] = useState<string | null>(null);
  const [recordedPaymentProofUrl, setRecordedPaymentProofUrl] = useState<string | undefined>(undefined);
  const [submittedDraftId, setSubmittedDraftId] = useState<string | null>(null);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [editingProfileContact, setEditingProfileContact] = useState(false);
  const [oberQuote, setOberQuote] = useState<{ feeMinor: number; currency: string; currencyExponent: number; distanceMeters: number; expiresAt: string } | null>(null);
  const [oberQuoteLoading, setOberQuoteLoading] = useState(false);
  const [oberQuoteError, setOberQuoteError] = useState<string | null>(null);
  // The store has no usable Ober pickup point: an informational state, not an error.
  const [oberMerchantUnavailable, setOberMerchantUnavailable] = useState(false);
  const [addressSuggestions, setAddressSuggestions] = useState<Array<{ label: string; latitude: number; longitude: number }>>([]);
  const [addressSearching, setAddressSearching] = useState(false);
  const [gpsTrackingEnabled, setGpsTrackingEnabled] = useState(false);
  const lastWatchPositionRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const autoLocationRequestedRef = useRef(false);
  const selectedAddressRef = useRef('');
  const savedName = savedProfileContact?.name.trim() || '';
  const savedPhone = savedProfileContact?.phone.trim() || '';

  useEffect(() => {
    let localContact: { name?: string; phone?: string } | null = null;
    try {
      const saved = localStorage.getItem('whatsshop:last-customer');
      if (saved) localContact = JSON.parse(saved) as { name?: string; phone?: string };
    } catch {
      // Ignore unavailable or invalid local customer data.
    }
    setCustomer(current => resolveCheckoutContact(current, { name: savedName, phone: savedPhone }, localContact));
    setEditingProfileContact(false);
  }, [savedName, savedPhone]);

  useEffect(() => {
    if (paymentEnabled && !paymentMethods.some(method => method.enabled && method.name === customer.paymentMethod)) {
      const first = paymentMethods.find(method => method.enabled);
      if (first) setCustomer(current => ({ ...current, paymentMethod: first.name }));
    }
  }, [paymentEnabled, paymentMethods, customer.paymentMethod]);

  useEffect(() => {
    if (shippingEnabled && customer.deliveryProvider !== 'ober' && !shippingMethods.some(method => method.enabled && method.name === customer.shippingMethod)) {
      const first = shippingMethods.find(method => method.enabled);
      if (first) setCustomer(current => ({ ...current, shippingMethod: first.name }));
    }
  }, [shippingEnabled, shippingMethods, customer.shippingMethod, customer.deliveryProvider]);

  useEffect(() => {
    if (!shippingEnabled && oberAvailable) setCustomer(current => ({ ...current, deliveryProvider: 'ober' }));
    else if (!oberAvailable && customer.deliveryProvider === 'ober') {
      setCustomer(current => ({ ...current, deliveryProvider: 'store' }));
      try { window.sessionStorage.removeItem('whatsshop:preferred-delivery'); } catch { /* storage may be disabled */ }
    }
  }, [shippingEnabled, oberAvailable, customer.deliveryProvider]);

  useEffect(() => {
    if (customer.deliveryProvider !== 'ober') {
      setAddressSuggestions([]);
      setAddressSearching(false);
      setOberQuote(null);
      setOberQuoteError(null);
      setOberQuoteLoading(false);
      setOberMerchantUnavailable(false);
      return;
    }
    if (!oberPickupConfigured) {
      setOberQuote(null);
      setOberQuoteError(null);
      setOberQuoteLoading(false);
      setOberMerchantUnavailable(true);
      return;
    }
    setOberMerchantUnavailable(false);
    if (customer.deliveryLatitude == null || customer.deliveryLongitude == null || !onQuoteOberDelivery) {
      setOberQuote(null);
      return;
    }
    let active = true;
    setOberQuoteLoading(true);
    setOberQuoteError(null);
    setOberQuote(null);
    onQuoteOberDelivery(customer.deliveryLatitude, customer.deliveryLongitude)
      .then((quote) => {
        if (!active) return;
        if (!Number.isFinite(quote.feeMinor) || quote.feeMinor < 0 || !quote.expiresAt || Date.parse(quote.expiresAt) <= Date.now()) {
          throw new Error('OBER devolvió una cotización inválida o vencida.');
        }
        setOberQuote(quote);
      })
      .catch((error) => {
        if (!active) return;
        if (isOberMerchantUnavailableError(error)) setOberMerchantUnavailable(true);
        else setOberQuoteError(error instanceof Error ? error.message : 'No se pudo calcular la tarifa de Ober.');
      })
      .finally(() => { if (active) setOberQuoteLoading(false); });
    return () => { active = false; };
  }, [customer.deliveryProvider, customer.deliveryLatitude, customer.deliveryLongitude, oberPickupConfigured, onQuoteOberDelivery]);

  useEffect(() => {
    const query = customer.address.trim().replace(/\s+/g, ' ');
    if (customer.deliveryProvider !== 'ober' || query.length < 4 || selectedAddressRef.current === query) {
      setAddressSuggestions([]);
      setAddressSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setAddressSearching(true);
      try {
        const url = new URL('https://photon.komoot.io/api/');
        url.searchParams.set('q', query);
        url.searchParams.set('limit', '6');
        url.searchParams.set('lang', 'es');
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error('No se pudo buscar la dirección.');
        const data = await response.json();
        const suggestions = (Array.isArray(data.features) ? data.features : []).flatMap((feature: any) => {
          const coordinates = feature?.geometry?.coordinates;
          const p = feature?.properties || {};
          if (!Array.isArray(coordinates) || !Number.isFinite(Number(coordinates[0])) || !Number.isFinite(Number(coordinates[1]))) return [];
          const street = [p.housenumber, p.street].filter(Boolean).join(' ');
          const label = [p.name, street, p.district, p.city, p.county, p.state, p.country]
            .filter((part, index, all) => Boolean(part) && all.indexOf(part) === index).join(', ');
          return label ? [{ label, longitude: Number(coordinates[0]), latitude: Number(coordinates[1]) }] : [];
        });
        if (!controller.signal.aborted) setAddressSuggestions(suggestions);
      } catch {
        if (!controller.signal.aborted) setAddressSuggestions([]);
      } finally {
        if (!controller.signal.aborted) setAddressSearching(false);
      }
    }, 650);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [customer.address, customer.deliveryProvider]);

  useEffect(() => {
    if (!open || customer.deliveryProvider !== 'ober' || !gpsTrackingEnabled ||
        customer.deliveryLatitude == null || customer.deliveryLongitude == null || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition((position) => {
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      const previous = lastWatchPositionRef.current;
      if (previous) {
        const northMeters = (latitude - previous.latitude) * 111320;
        const eastMeters = (longitude - previous.longitude) * 111320 * Math.cos(latitude * Math.PI / 180);
        if (Math.hypot(northMeters, eastMeters) < 20) return;
      }
      lastWatchPositionRef.current = { latitude, longitude };
      setCustomer(current => ({ ...current, deliveryLatitude: latitude, deliveryLongitude: longitude }));
      setLocationMessage('Ubicación GPS en seguimiento. La tarifa se actualiza cuando cambias de ubicación.');
    }, () => {
      setGpsTrackingEnabled(false);
      setLocationMessage('Se perdió la señal GPS. Puedes volver a actualizar tu ubicación.');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(watchId);
  }, [open, customer.deliveryProvider, gpsTrackingEnabled, customer.deliveryLatitude != null, customer.deliveryLongitude != null]);

  // Request location automatically when the cart opens with Ober selected.
  // The browser still controls the permission prompt; the site cannot enable
  // the phone's system GPS or grant permission on the customer's behalf.
  useEffect(() => {
    if (!open || customer.deliveryProvider !== 'ober') {
      autoLocationRequestedRef.current = false;
      return;
    }
    if (customer.deliveryLatitude != null && customer.deliveryLongitude != null) return;
    if (autoLocationRequestedRef.current) return;
    autoLocationRequestedRef.current = true;
    if (!navigator.geolocation) {
      setLocationMessage('Tu navegador no permite obtener la ubicación. Activa la ubicación del teléfono o escribe tu dirección.');
      return;
    }
    setLocationLoading(true);
    setLocationMessage('Permite el acceso a tu ubicación cuando el teléfono te lo solicite.');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        setCustomer(current => ({ ...current, deliveryLatitude: latitude, deliveryLongitude: longitude }));
        lastWatchPositionRef.current = { latitude, longitude };
        setGpsTrackingEnabled(true);
        setLocationMessage('¡Ubicación obtenida! Ober la usará para calcular el delivery.');
        setLocationLoading(false);
      },
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? 'No se autorizó el GPS. Pulsa “ACTIVAR MI UBICACIÓN” y permite el acceso en tu navegador.'
          : error.code === error.POSITION_UNAVAILABLE
            ? 'No se pudo detectar tu ubicación. Activa la ubicación del teléfono e inténtalo de nuevo.'
            : 'La ubicación tardó demasiado. Pulsa el botón para intentarlo otra vez o escribe tu dirección.';
        setLocationMessage(message);
        setLocationLoading(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }, [open, customer.deliveryProvider, customer.deliveryLatitude, customer.deliveryLongitude]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (cartItems.length === 0) {
      setOrderSent(false);
      setRecordedOrderId(null);
      setRecordedPaymentProofUrl(undefined);
      setSubmittedDraftId(null);
      setCheckoutError(null);
      setDraftOrderId(makeId('ord'));
    }
  }, [cartItems.length]);

  if (!open) return null;

  const radius = getRadiusClass(config.cardRadius);

  const enrichedItems = cartItems
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      return product ? { ...item, product } : null;
    })
    .filter((entry): entry is CartItem & { product: CatalogProduct } => entry !== null);

  const subtotalAmount = enrichedItems.reduce(
    (sum, entry) => sum + (getRestaurantUnitBasePrice(entry.product.price, entry.product.categoryData?.optionGroups, entry.selectedExtras || []) + parseRestaurantExtras(entry.product.categoryData?.extras).filter((extra) => (entry.selectedExtras || []).includes(extra.name)).reduce((extraSum, extra) => extraSum + extra.price, 0) + getRestaurantSelectionPrice(parseRestaurantOptionGroups(entry.product.categoryData?.optionGroups), (entry.selectedExtras || []).filter(value => value.startsWith('restaurant-option::')).map(value => value.slice('restaurant-option::'.length))) + products.filter(extra => (entry.selectedExtras || []).includes('linked-product-extra::' + extra.id)).reduce((extraSum, extra) => extraSum + extra.price, 0)) * entry.quantity,
    0
  );
  const selectedShipping = shippingMethods.find(method => method.enabled && method.name === customer.shippingMethod);
  const selectedShippingFee = customer.deliveryProvider !== 'ober' && shippingEnabled && selectedShipping
    ? Math.max(0, Number(selectedShipping.price) || 0)
    : 0;
  const totalAmount = subtotalAmount + selectedShippingFee;

  const checkoutCustomer = {
    ...customer,
    shippingFee: selectedShippingFee,
    oberDeliveryFee: customer.deliveryProvider === 'ober' && oberQuote
      ? oberQuote.feeMinor / Math.pow(10, oberQuote.currencyExponent)
      : undefined,
    oberDeliveryCurrency: oberQuote?.currency,
    oberDeliveryDistanceMeters: oberQuote?.distanceMeters,
  };

  // Called directly from a shopper action (including guest checkout) so Chrome
  // can display its native location permission prompt.
  const requestCustomerLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage('Este navegador no permite compartir la ubicación. Puedes escribir tu dirección.');
      return;
    }
    setLocationLoading(true);
    setLocationMessage('Chrome te pedirá permiso para compartir tu ubicación.');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCustomer(current => ({
          ...current,
          deliveryLatitude: position.coords.latitude,
          deliveryLongitude: position.coords.longitude,
        }));
        lastWatchPositionRef.current = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setGpsTrackingEnabled(true);
        setLocationMessage('Ubicación GPS compartida correctamente. Seguiremos actualizándola mientras el pedido esté abierto.');
        setLocationLoading(false);
      },
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? `Chrome bloqueó el permiso de ubicación. En Chrome, abre el candado junto a ${window.location.host} → Permisos → Ubicación → Permitir y vuelve a pulsar “Compartir mi ubicación”.`
          : error.code === error.POSITION_UNAVAILABLE
            ? 'No se pudo determinar tu ubicación. Activa la ubicación del teléfono e inténtalo de nuevo, o escribe tu dirección.'
            : 'La ubicación tardó demasiado. Inténtalo de nuevo o escribe tu dirección.';
        setLocationMessage(message);
        setLocationLoading(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };
  const trackingUrl = onSubmitOrder
    ? buildOrderTrackingUrl(config, recordedOrderId || draftOrderId)
    : undefined;
  const whatsappUrl = buildWhatsAppOrderUrl(
    config,
    cartItems,
    products,
    checkoutCustomer,
    trackingUrl
  );
  const summaryText = buildOrderSummaryText(
    config,
    cartItems,
    products,
    checkoutCustomer,
    trackingUrl
  );

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard may be blocked in restricted frames
    }
  };

  const oberCheckoutBlocked = customer.deliveryProvider === 'ober' && oberMerchantUnavailable;

  const handleCheckoutWhatsApp = async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    if (submittingOrder) return;
    // No valid Ober fee can exist for this store; the notice above the button explains why.
    if (oberCheckoutBlocked) return;
    if (!customer.name.trim()) {
      setCheckoutError('Escribe tu nombre para registrar el pedido. El número de WhatsApp es opcional.');
      document.getElementById('checkout-customer-name')?.focus();
      return;
    }

    // Open a blank tab synchronously from the tap so the browser does not block
    // the WhatsApp handoff while the order is saved securely in Supabase.
    const whatsappWindow = window.open('about:blank', '_blank');
    setSubmittingOrder(true);
    setCheckoutError(null);

    try {
      let trackingCode = recordedOrderId;
      let paymentProofUrl = recordedPaymentProofUrl;
      const selectedPayment = paymentMethods.find(method => method.enabled && method.name === customer.paymentMethod);
      if (paymentEnabled && !selectedPayment) throw new Error('Selecciona un método de pago válido.');
      if (selectedPayment?.requiresProof && !proofFile) throw new Error('Adjunta el comprobante de pago para continuar.');
      if (shippingEnabled && customer.deliveryProvider !== 'ober' && !shippingMethods.some(method => method.enabled && method.name === customer.shippingMethod)) {
        throw new Error('Selecciona un método de envío válido.');
      }
      if (customer.deliveryProvider === 'ober' && (!oberPickupConfigured || customer.deliveryLatitude == null || customer.deliveryLongitude == null)) {
        throw new Error(!oberPickupConfigured
          ? OBER_MERCHANT_UNAVAILABLE_MESSAGE
          : 'Comparte tu ubicación GPS para solicitar un viaje de Ober.');
      }
      if (customer.deliveryProvider === 'ober' && (!oberQuote || Date.parse(oberQuote.expiresAt) <= Date.now())) {
        throw new Error(oberQuoteError || 'Espera a que OBER calcule la tarifa antes de realizar el pedido.');
      }
      if (onSubmitOrder && submittedDraftId !== draftOrderId) {
        const submitted = await onSubmitOrder(checkoutCustomer, draftOrderId, proofFile || undefined);
        if (!submitted?.trackingCode) throw new Error('No se pudo registrar el pedido. Inténtalo nuevamente.');
        trackingCode = submitted.trackingCode;
        paymentProofUrl = submitted.paymentProofUrl;
        setRecordedOrderId(trackingCode);
        setRecordedPaymentProofUrl(paymentProofUrl);
        setSubmittedDraftId(draftOrderId);
      }

      // Remember the customer's editable contact details on this device only
      // after the order has been saved successfully.
      if (customer.phone.trim()) {
        try {
          localStorage.setItem('whatsshop:last-customer', JSON.stringify({
            name: customer.name.trim(),
            phone: customer.phone.trim(),
          }));
        } catch {
          // The server-side order registry remains authoritative.
        }
      }

      const finalTrackingUrl = onSubmitOrder
        ? buildOrderTrackingUrl(config, trackingCode || draftOrderId)
        : undefined;
      const finalWhatsappUrl = buildWhatsAppOrderUrl(
        config,
        cartItems,
        products,
        checkoutCustomer,
        finalTrackingUrl,
        paymentProofUrl
      );

      setOrderSent(true);
      // Vaciar el carrito solo después de guardar el pedido y completar la subida
      // del comprobante (si corresponde). Si algo falla, se conserva intacto.
      onClearCart();
      // Keep the merchant WhatsApp handoff for Ober orders too. The blank
      // tab was opened synchronously from the shopper tap, so populate it with
      // the order summary instead of closing it. In parallel, return the
      // embedded customer to Ober's live delivery tracking screen.
      if (checkoutCustomer.deliveryProvider === 'ober' && trackingCode) {
        if (whatsappWindow) {
          whatsappWindow.location.href = finalWhatsappUrl;
        } else {
          // If the browser blocked the pre-opened tab, make a best-effort
          // second-tab attempt without navigating the embedded Ober catalog.
          window.open(finalWhatsappUrl, '_blank', 'noopener,noreferrer');
        }
        onOberCheckoutComplete?.(trackingCode);
        return;
      }
      if (whatsappWindow) {
        whatsappWindow.location.href = finalWhatsappUrl;
      } else {
        window.location.assign(finalWhatsappUrl);
      }
    } catch (err) {
      whatsappWindow?.close();
      setOrderSent(false);
      setCheckoutError(err instanceof Error ? err.message : 'No se pudo registrar el pedido.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleClear = () => {
    setOrderSent(false);
    setRecordedOrderId(null);
    setRecordedPaymentProofUrl(undefined);
    setDraftOrderId(makeId('ord'));
    onClearCart();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <div
        className="w-full max-w-md h-full bg-[var(--surface)] text-[var(--ink)] border-l border-[var(--hairline)] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 border-b border-[var(--hairline)] flex items-center justify-between">
          <div>
            <h2 id="cart-drawer-title" className="text-lg font-semibold">
              Tu Pedido
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Tu pedido se envía directo al WhatsApp de la tienda
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar bolsa de pedido"
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {enrichedItems.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-9 h-9 mx-auto text-[var(--ink-muted)] opacity-55" strokeWidth={1.5} />
              <p className="text-sm font-medium">Tu bolsa está vacía</p>
              <p className="text-xs text-[var(--ink-muted)] max-w-[26ch] mx-auto">
                Agrega productos del catálogo para armar tu pedido y enviarlo por WhatsApp.
              </p>
            </div>
          ) : (
            <>
              <ul className="divide-y divide-[var(--hairline)]">
                {enrichedItems.map((entry) => (
                  <li
                    key={`${entry.productId}-${entry.variant}-${(entry.selectedExtras || []).join('|')}`}
                    className="py-4 first:pt-0 flex gap-4 items-start"
                  >
                    <div className={`w-20 h-20 shrink-0 overflow-hidden bg-[var(--surface-muted)] ${radius}`}>
                      <ResilientImage
                        src={entry.product.imageUrl}
                        alt={entry.product.name}
                        fallbackTitle={entry.product.name}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-medium leading-snug truncate">
                          {entry.product.name}
                        </h3>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(entry.productId, entry.variant, entry.selectedExtras || [])}
                          aria-label={`Eliminar ${entry.product.name}`}
                          className="p-1 text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      {entry.variant && (
                        <p className="text-xs text-[var(--ink-muted)]">{entry.variant}</p>
                      )}
                      {(entry.selectedExtras || []).length > 0 && (
                        <div className="space-y-1">
                          {getCartExtraLabels(entry.product, entry.selectedExtras || [], products, config.currency) && (
                            <p className="text-[11px] text-[var(--ink-muted)]">Opciones: {getCartExtraLabels(entry.product, entry.selectedExtras || [], products, config.currency)}</p>
                          )}
                          {getLinkedCartExtras(entry.selectedExtras || [], products).map(extra => (
                            <div key={extra.id} className="flex items-center justify-between gap-2 rounded-md bg-[var(--surface-muted)] px-2.5 py-1.5 text-xs">
                              <span className="min-w-0 text-[var(--ink)]">+ {extra.name} <span className="text-[var(--ink-muted)]">× {entry.quantity}</span></span>
                              {config.showPrices && <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatPrice(extra.price * entry.quantity, config.currency)}</span>}
                            </div>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <div className={`inline-flex items-center border border-[var(--hairline)] ${radius}`}>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQuantity(entry.productId, entry.variant, -1, entry.selectedExtras || [])
                            }
                            aria-label="Reducir cantidad"
                            className="w-8 h-8 flex items-center justify-center hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center text-xs font-medium tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateQuantity(entry.productId, entry.variant, 1, entry.selectedExtras || [])
                            }
                            aria-label="Aumentar cantidad"
                            className="w-8 h-8 flex items-center justify-center hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {config.showPrices && (
                          <span className="text-sm font-semibold tabular-nums">
                            {formatPrice((getRestaurantUnitBasePrice(entry.product.price, entry.product.categoryData?.optionGroups, entry.selectedExtras || []) + parseRestaurantExtras(entry.product.categoryData?.extras).filter((extra) => (entry.selectedExtras || []).includes(extra.name)).reduce((sum, extra) => sum + extra.price, 0) + getRestaurantSelectionPrice(parseRestaurantOptionGroups(entry.product.categoryData?.optionGroups), (entry.selectedExtras || []).filter(value => value.startsWith('restaurant-option::')).map(value => value.slice('restaurant-option::'.length))) ) * entry.quantity, config.currency)}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="pt-4 border-t border-[var(--hairline)] space-y-3">
                <p className="text-sm font-semibold text-[var(--ink)]">
                  Datos del cliente y opciones del pedido
                </p>
                <div className="space-y-4">
                  {!editingProfileContact && (savedName || savedPhone) && (
                    <div className={`space-y-2 border border-[var(--hairline)] bg-[var(--surface-muted)] p-3 ${radius}`}>
                      <p className="text-xs font-semibold text-[var(--ink)]">Contacto guardado en tu perfil</p>
                      {savedName && <p className="text-sm text-[var(--ink)]">{savedName}</p>}
                      {savedPhone && <p className="text-xs text-[var(--ink-muted)]">{savedPhone}</p>}
                      <button type="button" onClick={() => setEditingProfileContact(true)} className="min-h-9 text-xs font-semibold text-[var(--accent)] underline">Editar para este pedido</button>
                    </div>
                  )}
                  {(editingProfileContact || !savedName) && (
                    <div className="space-y-1.5">
                      <label htmlFor="checkout-customer-name" className="block text-xs font-semibold text-[var(--ink)]">Nombre completo</label>
                      <input id="checkout-customer-name" type="text" autoComplete="name" required maxLength={120} placeholder="Escribe tu nombre y apellido" value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`} />
                    </div>
                  )}
                  {(editingProfileContact || !savedPhone) && (
                    <div className="space-y-1.5">
                      <label htmlFor="checkout-customer-phone" className="block text-xs font-semibold text-[var(--ink)]">Número de WhatsApp</label>
                      <input id="checkout-customer-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={25} placeholder="Ej. 8888 8888" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`} />
                      <p className="text-xs text-[var(--ink-muted)]">Incluye el número donde la tienda puede contactarte.</p>
                    </div>
                  )}
                  {editingProfileContact && (savedName || savedPhone) && (
                    <button type="button" onClick={() => { setCustomer(current => ({ ...current, name: savedName, phone: savedPhone })); setEditingProfileContact(false); }} className="min-h-9 text-xs font-semibold text-[var(--accent)] underline">Usar mis datos guardados</button>
                  )}
                  {paymentEnabled && (
                    <section className={`space-y-2 rounded-xl border border-[var(--hairline)] p-3 ${radius}`}>
                      <div className="space-y-1">
                        <label htmlFor="checkout-payment-method" className="block text-sm font-semibold text-[var(--ink)]">¿Cómo deseas pagar?</label>
                        <p className="text-xs text-[var(--ink-muted)]">Selecciona uno de los métodos de pago disponibles en esta tienda.</p>
                      </div>
                      <select id="checkout-payment-method" value={customer.paymentMethod} onChange={e => { setCustomer({ ...customer, paymentMethod: e.target.value }); setProofFile(null); }} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}>
                        {paymentMethods.filter(method => method.enabled).map(method => <option key={method.id} value={method.name}>{method.name}</option>)}
                      </select>
                      {(() => {
                        const method = paymentMethods.find(item => item.enabled && item.name === customer.paymentMethod);
                        if (!method) return <p className="text-xs text-[var(--ink-muted)]">No hay métodos de pago activos disponibles. Contacta con la tienda.</p>;
                        return <div className="rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-3 space-y-2 text-[var(--ink)]">
                          {(method.bankName || method.accountNumber || method.recipientName) && <div className="space-y-1 rounded-md border border-[var(--hairline)] p-2 text-xs"><p className="font-semibold text-[var(--ink)]">Datos para realizar el pago</p>{method.bankName && <p>Banco o entidad: <strong>{method.bankName}</strong></p>}{method.accountNumber && <p>Número de cuenta: <strong className="select-all">{method.accountNumber}</strong></p>}{method.recipientName && <p>Destinatario: <strong>{method.recipientName}</strong></p>}</div>}
                          {(method.cryptoCurrency || method.cryptoNetwork || method.walletAddress) && <div className="space-y-2 rounded-md border border-[var(--hairline)] p-3 text-xs"><p className="font-semibold text-[var(--ink)]">Datos para pagar con criptomoneda</p>{method.cryptoCurrency && <p>Criptomoneda: <strong>{method.cryptoCurrency}</strong></p>}{method.cryptoNetwork && <p>Red: <strong>{method.cryptoNetwork}</strong></p>}{method.walletAddress && <div className="space-y-2"><p className="break-all font-semibold select-all">Wallet: {method.walletAddress}</p><button type="button" onClick={() => { void navigator.clipboard?.writeText(method.walletAddress || ''); }} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-[var(--hairline)] px-3 font-semibold"><Copy size={14}/> Copiar dirección</button></div>}</div>}
                          {method.instructions && <p className="whitespace-pre-wrap text-xs text-[var(--ink)]">{method.instructions}</p>}
                          {method.checkoutUrl && /^https:\/\//i.test(method.checkoutUrl) && <a href={method.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-ink)]">Abrir pasarela y pagar</a>}
                          {method.requiresProof && <>
                            <label htmlFor="checkout-payment-proof" className="block text-xs font-semibold text-[var(--ink)]">
                              Comprobante de pago (obligatorio)
                            </label>
                            <input
                              id="checkout-payment-proof"
                              name="payment-proof"
                              type="file"
                              accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => {
                                event.stopPropagation();
                                const input = event.currentTarget;
                                const selectedFile = input.files?.[0] || null;
                                if (!selectedFile) return;
                                const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
                                const extension = selectedFile.name.split('.').pop()?.toLowerCase() || '';
                                const allowedExtensions = ['jpg', 'jpeg', 'png', 'webp', 'pdf'];
                                if (!allowedTypes.includes(selectedFile.type) && !allowedExtensions.includes(extension)) {
                                  setProofFile(null);
                                  setCheckoutError('El comprobante debe ser JPG, PNG, WebP o PDF.');
                                  input.value = '';
                                  return;
                                }
                                if (selectedFile.size <= 0 || selectedFile.size > 5 * 1024 * 1024) {
                                  setProofFile(null);
                                  setCheckoutError('El comprobante debe pesar 5 MB o menos.');
                                  input.value = '';
                                  return;
                                }
                                setCheckoutError(null);
                                setProofFile(selectedFile);
                              }}
                              className="mt-2 block w-full text-xs text-[var(--ink)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--surface)] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[var(--ink)]"
                            />
                            <p className="text-xs text-[var(--ink-muted)]">{proofFile ? `Archivo seleccionado: ${proofFile.name}` : 'Adjunta una imagen o PDF de hasta 5 MB.'}</p>
                          </>}
                        </div>;
                      })()}
                    </section>
                  )}
                  {(shippingEnabled || oberAvailable) && (
                    <section className={`space-y-3 rounded-xl border border-[var(--hairline)] p-3 ${radius}`}>
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-[var(--ink)]">¿Quién realizará la entrega?</p>
                        <p className="text-xs text-[var(--ink-muted)]">Puedes usar el delivery del comercio o solicitar un conductor de Ober.</p>
                      </div>
                      <div className="space-y-2">
                        {shippingEnabled && (
                          <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${customer.deliveryProvider !== 'ober' ? 'border-[var(--accent)] bg-[var(--surface-muted)]' : 'border-[var(--hairline)]'}`}>
                            <input type="radio" name="checkout-delivery-provider" value="store" checked={customer.deliveryProvider !== 'ober'} onChange={() => { try { window.sessionStorage.removeItem('whatsshop:preferred-delivery'); } catch { /* storage may be disabled */ } setCustomer(current => ({ ...current, deliveryProvider: 'store' })); }} className="mt-0.5 accent-[var(--accent)]" />
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-[var(--ink)]">Delivery propio del comercio</span>
                              <span className="block text-xs text-[var(--ink-muted)]">La tienda coordina y realiza la entrega.</span>
                            </span>
                          </label>
                        )}
                        {oberAvailable && (
                          <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${customer.deliveryProvider === 'ober' ? 'border-[var(--accent)] bg-[var(--surface-muted)]' : 'border-[var(--hairline)]'}`}>
                            <input type="radio" name="checkout-delivery-provider" value="ober" checked={customer.deliveryProvider === 'ober'} onChange={() => { try { window.sessionStorage.setItem('whatsshop:preferred-delivery', 'ober'); } catch { /* storage may be disabled */ } setCustomer(current => ({ ...current, deliveryProvider: 'ober' })); }} className="mt-0.5 accent-[var(--accent)]" />
                            <span className="flex min-w-0 flex-1 items-start gap-3">
                              <img src="/ober-icon.svg" alt="Ober" className="mt-0.5 h-8 w-8 shrink-0 object-contain" />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-[var(--ink)]">Solicitar delivery con Ober</span>
                                <span className="block text-xs text-[var(--ink-muted)]">Ober buscará un conductor después de que el comercio confirme el pedido. El costo del delivery se paga directamente al conductor, nunca al comercio.</span>
                              </span>
                            </span>
                          </label>
                        )}
                      </div>
                      {customer.deliveryProvider === 'ober' && (
                        <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--surface-muted)] p-3 space-y-2 text-[var(--ink)]">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-semibold">Tarifa de delivery Ober</span>
                            {oberQuoteLoading ? <span className="text-xs text-[var(--ink-muted)]">Calculando…</span> :
                              oberQuote ? <strong className="text-base tabular-nums">{formatPrice(oberQuote.feeMinor / Math.pow(10, oberQuote.currencyExponent), config.currency)}</strong> : null}
                          </div>
                          {oberMerchantUnavailable && <p data-testid="ober-merchant-unavailable" className="text-xs text-[var(--ink-muted)]">{OBER_MERCHANT_UNAVAILABLE_MESSAGE}</p>}
                          {oberQuoteError && <p role="alert" className="text-xs text-red-700">{oberQuoteError}</p>}
                          {!oberQuote && !oberQuoteLoading && !oberQuoteError && !oberMerchantUnavailable && <p className="text-xs text-[var(--ink-muted)]">Comparte tu ubicación GPS para calcular la tarifa exacta.</p>}
                          {oberQuote && <p className="text-[11px] text-[var(--ink-muted)]">Distancia estimada: {(oberQuote.distanceMeters / 1000).toFixed(1)} km. Cotización válida por 5 minutos.</p>}
                          <div className="rounded-md border border-[var(--hairline)] bg-[var(--surface)] p-2 text-xs font-semibold">
                            Este importe se paga directamente al conductor de Ober al recibir el delivery. No se paga al comercio ni se incluye en el pago de los productos.
                          </div>
                        </div>
                      )}
                      {shippingEnabled && customer.deliveryProvider !== 'ober' && (
                        <>
                          <label htmlFor="checkout-shipping-method" className="block text-xs font-semibold text-[var(--ink)]">Método de entrega del comercio</label>
                          <select id="checkout-shipping-method" value={customer.shippingMethod || ''} onChange={e => setCustomer({ ...customer, shippingMethod: e.target.value })} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`}>
                            {shippingMethods.filter(method => method.enabled).map(method => <option key={method.id} value={method.name}>{method.zoneName ? `${method.name} — ${method.zoneName}` : method.name} · {formatPrice(method.price, config.currency)}</option>)}
                          </select>
                          {selectedShipping ? (
                            <div className="rounded-lg bg-[var(--surface-muted)] p-3 space-y-1 text-[var(--ink)]">
                              <p className="text-xs font-semibold text-[var(--ink)]">{selectedShipping.name}{selectedShipping.zoneName ? ` · ${selectedShipping.zoneName}` : ''}</p>
                              {selectedShipping.description && <p className="text-xs text-[var(--ink-muted)]">{selectedShipping.description}</p>}
                              <div className="flex items-center justify-between gap-3 border-t border-[var(--hairline)] pt-2">
                                <span className="text-xs text-[var(--ink-muted)]">Costo de entrega</span>
                                <strong className="text-sm tabular-nums text-[var(--ink)]">{selectedShippingFee > 0 ? formatPrice(selectedShippingFee, config.currency) : 'Sin costo adicional'}</strong>
                              </div>
                            </div>
                          ) : <p className="text-xs text-[var(--ink-muted)]">No hay métodos de entrega activos disponibles.</p>}
                        </>
                      )}
                    </section>
                  )}
                  <div className="space-y-1.5">
                    <label htmlFor="checkout-customer-address" className="block text-xs font-semibold text-[var(--ink)]">{customer.deliveryProvider === 'ober' ? 'Dirección de entrega para Ober' : 'Dirección o punto de entrega'}</label>
                    <input id="checkout-customer-address" type="text" autoComplete="street-address" placeholder="Escribe barrio, calle, ciudad o referencia" value={customer.address} onChange={(e) => { selectedAddressRef.current = ''; setGpsTrackingEnabled(false); lastWatchPositionRef.current = null; setCustomer(current => ({ ...current, address: e.target.value, deliveryLatitude: undefined, deliveryLongitude: undefined })); setOberQuote(null); }} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`} />
                    {customer.deliveryProvider === 'ober' && (addressSearching || addressSuggestions.length > 0) && (
                      <div className="overflow-hidden rounded-lg border border-[var(--hairline)] bg-[var(--surface)]">
                        {addressSearching && <p className="px-3 py-2 text-xs text-[var(--ink-muted)]">Buscando direcciones…</p>}
                        {addressSuggestions.map((suggestion, index) => (
                          <button key={suggestion.latitude + ':' + suggestion.longitude + ':' + index} type="button"
                            onClick={() => {
                              selectedAddressRef.current = suggestion.label.trim().replace(/\s+/g, ' ');
                              setGpsTrackingEnabled(false);
                              lastWatchPositionRef.current = null;
                              setCustomer(current => ({ ...current, address: suggestion.label, deliveryLatitude: suggestion.latitude, deliveryLongitude: suggestion.longitude }));
                              setAddressSuggestions([]);
                              setLocationMessage('Dirección localizada en el mapa. Calculando tarifa de Ober…');
                            }}
                            className="block w-full border-t border-[var(--hairline)] px-3 py-2.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--surface-muted)]">
                            {suggestion.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {customer.deliveryProvider === 'ober' && customer.deliveryLatitude != null && customer.deliveryLongitude != null && (
                      <div className="overflow-hidden rounded-lg border border-[var(--hairline)]">
                        <iframe title="Ubicación de entrega seleccionada" loading="lazy" className="h-40 w-full border-0"
                          src={`https://www.openstreetmap.org/export/embed.html?bbox=${customer.deliveryLongitude - 0.006}%2C${customer.deliveryLatitude - 0.004}%2C${customer.deliveryLongitude + 0.006}%2C${customer.deliveryLatitude + 0.004}&layer=mapnik&marker=${customer.deliveryLatitude}%2C${customer.deliveryLongitude}`} />
                        <p className="px-3 py-2 text-[11px] text-[var(--ink-muted)]">Punto de entrega seleccionado. Si cambias la dirección, selecciona nuevamente una sugerencia o actualiza tu GPS.</p>
                      </div>
                    )}
                    {customer.deliveryProvider === 'ober' && (
                      <div className="space-y-2 rounded-xl border-2 border-amber-500 bg-amber-50 p-3 text-amber-950 shadow-sm">
                        <p className="text-sm font-extrabold">📍 Para recibir tu pedido con Ober, comparte tu ubicación</p>
                        <p className="text-xs font-medium">Al entrar al carrito intentamos localizarte automáticamente. Si tu teléfono pide permiso, selecciona “Permitir”.</p>
                        <button type="button" disabled={locationLoading} onClick={requestCustomerLocation}
                          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg border-2 border-amber-700 bg-amber-500 px-4 py-3 text-sm font-extrabold text-white shadow-md transition-colors hover:bg-amber-600 disabled:cursor-wait disabled:opacity-70">
                          <MapPin className="h-5 w-5" />
                          {locationLoading ? 'OBTENIENDO UBICACIÓN…' : customer.deliveryLatitude != null ? 'ACTUALIZAR MI UBICACIÓN' : 'ACTIVAR MI UBICACIÓN'}
                        </button>
                        {locationMessage && <p role="status" aria-live="polite" className="text-xs font-semibold">{locationMessage}</p>}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="checkout-customer-notes" className="block text-xs font-semibold text-[var(--ink)]">Indicaciones adicionales (opcional)</label>
                    <textarea id="checkout-customer-notes" rows={2} placeholder="Ej. horario preferido, color o referencia adicional" value={customer.notes} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} className={`w-full px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] bg-[var(--canvas)] border border-[var(--hairline)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${radius}`} />
                  </div>
                </div>
              </div>

              {orderSent && (
                <div className={`p-3.5 text-xs bg-[var(--surface-muted)] border border-[var(--hairline)] space-y-2 ${radius}`}>
                  <p className="font-medium text-[var(--ink)]">
                    {recordedOrderId
                      ? `Pedido #${recordedOrderId.slice(-6).toUpperCase()} registrado con imágenes y enlace de seguimiento.`
                      : 'Pedido preparado para WhatsApp con fotos de los artículos.'}
                  </p>
                  <p className="text-[var(--ink-muted)]">
                    Si la ventana no abrió automáticamente, usa Copiar resumen. Cuando el vendedor marque tu pedido como Enviado podrás verlo aquí mismo.
                  </p>
                  {onOpenOrderTracker && recordedOrderId && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOrderTracker(recordedOrderId);
                      }}
                      className={`w-full min-h-[38px] px-3 py-1.5 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[var(--surface)] border border-[var(--hairline)] hover:bg-[var(--canvas)] cursor-pointer ${radius}`}
                    >
                      <Truck className="w-3.5 h-3.5" />
                      <span>Ver estado y envío del pedido</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {enrichedItems.length > 0 && (
          <div className="p-6 border-t border-[var(--hairline)] bg-[var(--surface)] space-y-3">
            {config.showPrices && (
              <div className="space-y-2 rounded-xl border border-[var(--hairline)] bg-[var(--canvas)] p-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-[var(--ink-muted)]">Subtotal de productos</span>
                  <span className="font-medium tabular-nums text-[var(--ink)]">{formatPrice(subtotalAmount, config.currency)}</span>
                </div>
                {shippingEnabled && customer.deliveryProvider !== 'ober' && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="text-[var(--ink-muted)]">Envío{selectedShipping ? ` · ${selectedShipping.name}` : ''}</span>
                    <span className="font-medium tabular-nums text-[var(--ink)]">{selectedShipping ? formatPrice(selectedShippingFee, config.currency) : 'Por seleccionar'}</span>
                  </div>
                )}
                {customer.deliveryProvider === 'ober' && (
                  <div className="space-y-1 border-t border-[var(--hairline)] pt-2 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--ink-muted)]">Delivery Ober (pago al conductor)</span>
                      <span className="font-semibold tabular-nums text-[var(--ink)]">{oberQuote ? formatPrice(oberQuote.feeMinor / Math.pow(10, oberQuote.currencyExponent), config.currency) : oberQuoteLoading ? 'Calculando…' : oberMerchantUnavailable ? 'No disponible' : 'Pendiente de cotización'}</span>
                    </div>
                    <p className="text-[11px] text-[var(--ink-muted)]">No se suma al total de productos que recibe el comercio.</p>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 border-t border-[var(--hairline)] pt-2">
                  <span className="text-sm font-semibold text-[var(--ink)]">Total{shippingEnabled ? ' con entrega' : ' del pedido'}</span>
                  <span className="text-xl font-bold tabular-nums text-[var(--ink)]">{formatPrice(totalAmount, config.currency)}</span>
                </div>
              </div>
            )}

            {checkoutError && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                {checkoutError}
              </p>
            )}
            {oberCheckoutBlocked && (
              <p className="rounded-lg border border-[var(--hairline)] bg-[var(--surface-muted)] p-3 text-xs text-[var(--ink-muted)]">
                {OBER_MERCHANT_UNAVAILABLE_MESSAGE}
              </p>
            )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={submittingOrder || oberCheckoutBlocked}
              onClick={handleCheckoutWhatsApp}
              className={`w-full min-h-[46px] px-5 py-3 inline-flex items-center justify-center gap-2 text-sm font-medium bg-[var(--accent)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity ${radius} ${submittingOrder ? 'opacity-60 pointer-events-none' : oberCheckoutBlocked ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <MessageCircle className="w-4 h-4" />
              <span>{submittingOrder ? 'Registrando pedido...' : 'Realizar pedido por WhatsApp'}</span>
            </a>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySummary}
                className={`flex-1 min-h-[40px] px-4 py-2 inline-flex items-center justify-center gap-2 text-xs font-medium border border-[var(--hairline)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer ${radius}`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Mensaje copiado' : 'Copiar resumen'}</span>
              </button>
              <button
                type="button"
                onClick={handleClear}
                className={`min-h-[40px] px-4 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] border border-[var(--hairline)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer ${radius}`}
              >
                Vaciar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
