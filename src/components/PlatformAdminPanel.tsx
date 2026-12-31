import {
  Activity,
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  HardDrive,
  LogOut,
  MapPin,
  MessageCircle,
  Package,
  QrCode,
  RotateCcw,
  Share2,
  ShieldCheck,
  Store,
  Truck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  adminApprovePaymentRequest,
  adminRejectPaymentRequest,
  getStoreVerificationDocumentsForAdmin,
  setStoreVerificationDocumentStatus,
  adminToggleProfileStatus,
  adminToggleStoreStatus,
  adminToggleStoreVisibility,
  adminUpdateStoreCategory,
  adminCreateStoreForUser,
  DEFAULT_PLATFORM_PLANS,
  getAllPaymentRequestsForAdmin,
  getAllPlatformOrdersForAdmin,
  getPlatformAdminOverview,
  logSensitiveAction,
  PLAN_CATALOG,
  savePlatformSettings,
  getSubscriptionConfiguration,
  updateOrderStatusRecord,
} from '../lib/catalogService';
import { STORE_CATEGORIES } from '../data/storeCategories';
import type {
  ActivityLogRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  PaymentRequestRecord,
  PlatformSettingsRecord,
  PaymentMethodConfig,
  SubscriptionPlanConfig,
  ProductCapacityAddonConfig,
  ToolAddonConfig,
  StoreRecord,
  UserPlanId,
  UserProfile,
} from '../types/catalog';
import {
  buildPlatformInviteMessage,
  buildPlatformInviteWhatsAppUrl,
  formatPrice,
  getOrderStatusLabel,
  getShareableOrigin,
} from '../utils/catalogHelpers';
import type { StoreVerificationDocumentRecord } from '../lib/catalogService';
import { supabase } from '../lib/supabase';
import { ResilientImage } from './ResilientImage';
import { SalesAgentsManager } from './SalesAgentsManager';
import { SalesAgentStoreCommissionSettings } from './SalesAgentStoreCommissionSettings';
import { StoreMembershipGrant } from './StoreMembershipGrant';
import { AdvertisingAdminManager } from './AdvertisingComponents';
import { LivePlatformMonitor } from './LivePlatformMonitor';
import { PwaInstallAnalytics } from './PwaInstallAnalytics';
import { StoreRolesManager } from './StoreRolesManager';
import { PlatformCustomersManager } from './PlatformCustomersManager';
import { BranchPricingAdmin } from './BranchPricingAdmin';
import { ClosersCRM } from './ClosersCRM';
import { getProfilePurchaseActivity } from '../utils/customerProfile';
import { RefreshScreenButton } from './RefreshScreenButton';
import { BusinessDirectoryAdminManager } from './BusinessDirectoryAdminManager';

interface PlatformAdminPanelProps {
  onNavigate: (path: string) => void;
  onSignOut: () => Promise<void>;
}

type AdminTab = 'payments' | 'share' | 'users' | 'stores' | 'orders' | 'plans' | 'methods' | 'logs' | 'agents' | 'agent-commissions' | 'advertising' | 'live' | 'roles' | 'pwa' | 'customers' | 'branches' | 'closers' | 'directory';

const ADMIN_SHARE_BASE_KEY = 'catalogo_admin_share_base_url';

// Settings are stored as JSON in Supabase and may outlive changes to the
// editor schema. Validate them before they reach JSX (especially the initial
// Users tab, which renders the plan selector immediately).
function normalizeAdminSettings(data: Awaited<ReturnType<typeof getPlatformAdminOverview>>) {
  const defaults = DEFAULT_PLATFORM_PLANS;
  const rawPlans = data.plans?.subscriptionPlans;
  const rawMethods = data.plans?.paymentMethods;
  const rawProductAddons = data.plans?.productCapacityAddons;
  const rawToolAddons = data.plans?.toolAddons;
  const plans = Array.isArray(rawPlans)
    ? rawPlans.filter((item): item is SubscriptionPlanConfig =>
        Boolean(item && typeof item === 'object' &&
          typeof item.id === 'string' && typeof item.plan === 'string' &&
          typeof item.label === 'string'))
    : [];
  const methods = Array.isArray(rawMethods)
    ? rawMethods.filter((item): item is PaymentMethodConfig =>
        Boolean(item && typeof item === 'object' &&
          typeof item.id === 'string' && typeof item.name === 'string'))
    : [];
  const rawPricing = data.plans?.advertisingPricing;
  const category = rawPricing?.category && typeof rawPricing.category === 'object'
    ? rawPricing.category as Record<string, unknown> : {} as Record<string, unknown>;
  const homepage = rawPricing?.homepage && typeof rawPricing.homepage === 'object'
    ? rawPricing.homepage as Record<string, unknown> : {} as Record<string, unknown>;
  return {
    subscriptionPlans: plans.length ? plans : (defaults.subscriptionPlans || []),
    paymentMethods: methods.length ? methods : (defaults.paymentMethods || []),
    productCapacityAddons: Array.isArray(rawProductAddons) ? rawProductAddons.filter((item): item is ProductCapacityAddonConfig => Boolean(item && typeof item.id === 'string' && Number.isFinite(Number(item.quantity)) && Number.isFinite(Number(item.priceUsd)))) : (defaults.productCapacityAddons || []),
    toolAddons: Array.isArray(rawToolAddons) ? rawToolAddons.filter((item): item is ToolAddonConfig => Boolean(item && typeof item.id === 'string' && typeof item.label === 'string' && Number.isFinite(Number(item.priceUsd)))) : (defaults.toolAddons || []),
    advertisingPricing: {
      category: {
        day: Number.isFinite(Number(category.day)) ? Number(category.day) : defaults.advertisingPricing.category.day,
        week: Number.isFinite(Number(category.week)) ? Number(category.week) : defaults.advertisingPricing.category.week,
        month: Number.isFinite(Number(category.month)) ? Number(category.month) : defaults.advertisingPricing.category.month,
      },
      homepage: {
        day: Number.isFinite(Number(homepage.day)) ? Number(homepage.day) : defaults.advertisingPricing.homepage.day,
        week: Number.isFinite(Number(homepage.week)) ? Number(homepage.week) : defaults.advertisingPricing.homepage.week,
        month: Number.isFinite(Number(homepage.month)) ? Number(homepage.month) : defaults.advertisingPricing.homepage.month,
      },
    },
  };
}

export function PlatformAdminPanel({ onNavigate, onSignOut }: PlatformAdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('users');
  const initialTabSelectedRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [branchPaymentRequests, setBranchPaymentRequests] = useState<Array<Record<string, any>>>([]);
  const [processingBranchPaymentId, setProcessingBranchPaymentId] = useState<string | null>(null);
  const [branchPaymentNotes, setBranchPaymentNotes] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [processingPaymentId, setProcessingPaymentId] = useState<string | null>(null);
  const [previewReceiptReq, setPreviewReceiptReq] = useState<PaymentRequestRecord | null>(null);
  const [verificationDocuments, setVerificationDocuments] = useState<StoreVerificationDocumentRecord[]>([]);
  const [loadingVerificationDocuments, setLoadingVerificationDocuments] = useState(false);
  const [processingVerificationDocumentId, setProcessingVerificationDocumentId] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [orderItems, setOrderItems] = useState<OrderItemRecord[]>([]);
  const [shippingNotes, setShippingNotes] = useState<Record<string, string>>({});
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [plans, setPlans] = useState<PlatformSettingsRecord>(DEFAULT_PLATFORM_PLANS);
  const [savingPlans, setSavingPlans] = useState(false);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanConfig[]>(DEFAULT_PLATFORM_PLANS.subscriptionPlans || []);
  const [productCapacityAddons, setProductCapacityAddons] = useState<ProductCapacityAddonConfig[]>(DEFAULT_PLATFORM_PLANS.productCapacityAddons || []);
  const [toolAddons, setToolAddons] = useState<ToolAddonConfig[]>(DEFAULT_PLATFORM_PLANS.toolAddons || []);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>(DEFAULT_PLATFORM_PLANS.paymentMethods || []);
  const [advertisingPricing, setAdvertisingPricing] = useState(DEFAULT_PLATFORM_PLANS.advertisingPricing);
  const [newStoreOwnerUid, setNewStoreOwnerUid] = useState('');
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreSlug, setNewStoreSlug] = useState('');
  const [newStoreCategory, setNewStoreCategory] = useState('tienda');
  const [newStorePlan, setNewStorePlan] = useState<UserPlanId>('free');
  const [newStoreDuration, setNewStoreDuration] = useState(1);
  const [creatingStore, setCreatingStore] = useState(false);


  const [shareBaseUrl, setShareBaseUrl] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(ADMIN_SHARE_BASE_KEY);
      if (saved && (saved.startsWith('http://') || saved.startsWith('https://'))) {
        return saved;
      }
    } catch {
      // Ignore storage access issues
    }
    return getShareableOrigin();
  });
  const [shareTargetRoute, setShareTargetRoute] = useState<'crear' | 'home'>('crear');
  const [targetInvitePhone, setTargetInvitePhone] = useState('');
  const [customInviteMsg, setCustomInviteMsg] = useState('');
  const [inviteMessageEdited, setInviteMessageEdited] = useState(false);
  const [inviteQrDataUrl, setInviteQrDataUrl] = useState('');
  const [copiedShareField, setCopiedShareField] = useState<'url' | 'msg' | null>(null);

  const inviteUrl = useMemo(() => {
    const cleanBase =
      (shareBaseUrl || '').trim().replace(/\/+$/, '') || getShareableOrigin();
    return shareTargetRoute === 'crear' ? `${cleanBase}/crear` : cleanBase;
  }, [shareBaseUrl, shareTargetRoute]);

  const effectiveInviteMessage = useMemo(
    () =>
      inviteMessageEdited && customInviteMsg.trim()
        ? customInviteMsg
        : buildPlatformInviteMessage(inviteUrl),
    [customInviteMsg, inviteMessageEdited, inviteUrl]
  );

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 440,
      margin: 2,
      color: {
        dark: '#171716',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setInviteQrDataUrl(url);
      })
      .catch(() => {
        if (active) setInviteQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [inviteUrl]);

  const handleSaveBaseUrl = (nextVal: string) => {
    setShareBaseUrl(nextVal);
    try {
      window.localStorage.setItem(ADMIN_SHARE_BASE_KEY, nextVal);
    } catch {
      // Ignore storage issues
    }
  };

  const handleResetBaseUrl = () => {
    const defOrigin = getShareableOrigin();
    setShareBaseUrl(defOrigin);
    try {
      window.localStorage.removeItem(ADMIN_SHARE_BASE_KEY);
    } catch {
      // Ignore storage issues
    }
  };

  const handleCopyShare = async (text: string, field: 'url' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedShareField(field);
      window.setTimeout(() => setCopiedShareField(null), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Crea tu tienda y catálogo digital para WhatsApp',
          text: effectiveInviteMessage,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to copy on cancel/error
      }
    }
    await handleCopyShare(inviteUrl, 'url');
  };

  const handleDownloadInviteQr = () => {
    if (!inviteQrDataUrl) return;
    const a = document.createElement('a');
    a.href = inviteQrDataUrl;
    a.download = 'qr-crear-tienda-catalogo-studio.png';
    a.click();
  };

  const loadOverview = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setError(null);
    try {
      const [data, ordersData, payments, branchPaymentsResult] = await Promise.all([
        getPlatformAdminOverview(),
        getAllPlatformOrdersForAdmin(),
        getAllPaymentRequestsForAdmin(),
        supabase.from('business_branch_payment_requests').select('*').order('created_at', { ascending: false }),
      ]);
      if (branchPaymentsResult.error) throw branchPaymentsResult.error;
      setBranchPaymentRequests(branchPaymentsResult.data || []);
      const safeSettings = normalizeAdminSettings(data);
      setProfiles(Array.isArray(data.profiles) ? data.profiles : []);
      setStores(Array.isArray(data.stores) ? data.stores : []);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setPlans(data.plans || DEFAULT_PLATFORM_PLANS);
      setSubscriptionPlans(safeSettings.subscriptionPlans);
      setProductCapacityAddons(safeSettings.productCapacityAddons);
      setToolAddons(safeSettings.toolAddons);
      setPaymentMethods(safeSettings.paymentMethods);
      setAdvertisingPricing(safeSettings.advertisingPricing);
      setOrders(Array.isArray(ordersData.orders) ? ordersData.orders : []);
      setOrderItems(Array.isArray(ordersData.orderItems) ? ordersData.orderItems : []);
      setPaymentRequests(Array.isArray(payments) ? payments : []);
      if (!initialTabSelectedRef.current) {
        initialTabSelectedRef.current = true;
        setTab('users');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No tienes permisos para ver el panel general.'
      );
    } finally {
      if (showLoader) setLoading(false);
    }
  }, []);

  // Mantiene el panel general sincronizado con los cambios confirmados en Supabase.
  // Los eventos se agrupan brevemente para evitar múltiples consultas cuando una operación
  // modifica varias tablas (por ejemplo, crear tienda + categorías + productos).
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const realtimeRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let realtimeConnected = false;
    const refreshAfterChange = () => {
      if (realtimeRefreshTimer.current) clearTimeout(realtimeRefreshTimer.current);
      realtimeRefreshTimer.current = setTimeout(() => {
        void loadOverview(false);
        if (previewReceiptReq?.requestType === 'verification') {
          void getStoreVerificationDocumentsForAdmin(previewReceiptReq.storeId)
            .then(setVerificationDocuments)
            .catch(() => undefined);
        }
      }, 250);
    };

    const channel = supabase
      .channel('platform-admin-live-updates')
      .on('postgres_changes', { event: '*', schema: 'public' }, refreshAfterChange)
      .subscribe((status, error) => {
        realtimeConnected = status === 'SUBSCRIBED';
        setRealtimeStatus(realtimeConnected ? 'connected' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED' ? 'disconnected' : 'connecting');
        if (realtimeConnected) {
          // Reconcile after every successful (re)connection to recover changes
          // that happened while the device was offline or the channel was down.
          refreshAfterChange();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          console.warn('WhatsShop platform-admin realtime disconnected:', status, error);
        }
      });

    // Do not leave the global admin dashboard stale if Realtime is unavailable.
    const recoveryInterval = window.setInterval(() => {
      if (!realtimeConnected && document.visibilityState === 'visible') {
        void loadOverview(false);
      }
    }, 15_000);

    return () => {
      window.clearInterval(recoveryInterval);
      if (realtimeRefreshTimer.current) clearTimeout(realtimeRefreshTimer.current);
      void supabase.removeChannel(channel);
    };
  }, [loadOverview, previewReceiptReq]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    let cancelled = false;
    setVerificationDocuments([]);
    if (previewReceiptReq?.requestType !== 'verification') return;
    setLoadingVerificationDocuments(true);
    getStoreVerificationDocumentsForAdmin(previewReceiptReq.storeId)
      .then((documents) => { if (!cancelled) setVerificationDocuments(documents); })
      .catch((err) => { if (!cancelled) setFeedback(err instanceof Error ? err.message : 'No se pudieron cargar los documentos.'); })
      .finally(() => { if (!cancelled) setLoadingVerificationDocuments(false); });
    return () => { cancelled = true; };
  }, [previewReceiptReq]);

  const metrics = useMemo(() => {
    const activeStores = stores.filter((s) => s.published && s.status === 'active').length;
    const pendingPayments = paymentRequests.filter((p) => p.status === 'pending').length;
    const totalStorageBytes = profiles.reduce(
      (sum, p) => sum + (p.storageUsedBytes || 0),
      0
    );
    return {
      totalUsers: profiles.length,
      totalStores: stores.length,
      activeStores,
      pendingPayments,
      totalStorageMb: (totalStorageBytes / (1024 * 1024)).toFixed(2),
    };
  }, [profiles, stores, paymentRequests]);

  const purchaseActivityByUid = useMemo(() => new Map(
    profiles.map((profile) => [profile.uid, getProfilePurchaseActivity(profile, orders)]),
  ), [profiles, orders]);

  const handleProfileUpdate = async (
    profile: UserProfile,
    nextStatus: UserProfile['status'],
    nextPlan: UserPlanId
  ) => {
    setFeedback(null);
    try {
      await adminToggleProfileStatus(profile, nextStatus, nextPlan);
      setProfiles((prev) =>
        prev.map((p) =>
          p.uid === profile.uid ? { ...p, status: nextStatus, plan: nextPlan } : p
        )
      );
      setFeedback(`Cuenta ${profile.email} actualizada.`);
      const refreshed = await getPlatformAdminOverview();
      setLogs(refreshed.logs);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Error al actualizar cuenta.'
      );
    }
  };

  const handleStoreVisibility = async (store: StoreRecord, makePublic: boolean) => {
    setFeedback(null);
    try {
      await adminToggleStoreVisibility(store, makePublic);
      setFeedback(`Visibilidad pública de /tienda/${store.slug}: ${makePublic ? 'activada' : 'desactivada'}.`);
      const refreshed = await getPlatformAdminOverview();
      setStores(refreshed.stores);
      setLogs(refreshed.logs);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Error al cambiar la visibilidad pública.');
    }
  };

  const handleStoreUpdate = async (
    store: StoreRecord,
    nextStatus: StoreRecord['status'],
    nextPlan: UserPlanId,
    suspensionMessage = ''
  ) => {
    setFeedback(null);
    if (nextStatus === 'suspended' && !suspensionMessage.trim()) {
      setFeedback('Debes escribir el motivo de la suspensión para continuar.');
      return;
    }
    try {
      await adminToggleStoreStatus(store, nextStatus, nextPlan, suspensionMessage);
      setFeedback(`Catálogo /tienda/${store.slug} actualizado.`);
      const refreshed = await getPlatformAdminOverview();
      setStores(refreshed.stores);
      setLogs(refreshed.logs);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'Error al actualizar catálogo.'
      );
    }
  };


  const handleCreateStoreForUser = async (event: FormEvent) => {
    event.preventDefault();
    const profile = profiles.find((item) => item.uid === newStoreOwnerUid);
    const storeName = newStoreName.trim();
    const slug = newStoreSlug.trim().toLowerCase();
    if (!profile) {
      setFeedback('Selecciona el usuario al que se le asignará la tienda.');
      return;
    }
    if (!storeName || storeName.length < 2 || storeName.length > 80) {
      setFeedback('El nombre de la tienda debe tener entre 2 y 80 caracteres.');
      return;
    }
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) {
      setFeedback('El enlace debe tener entre 3 y 60 caracteres: letras minúsculas, números y guiones.');
      return;
    }
    if (!profile.whatsappNumber?.trim()) {
      setFeedback('Este usuario no tiene un WhatsApp registrado. Completa su número antes de crear la tienda.');
      return;
    }
    setCreatingStore(true);
    setFeedback(null);
    try {
      const created = await adminCreateStoreForUser(profile, storeName, slug, newStoreCategory, newStorePlan, newStoreDuration);
      const assignedPlan = subscriptionPlans.find((option) => option.enabled && option.id !== 'trial-month' && option.plan === newStorePlan);
      setNewStoreName('');
      setNewStoreSlug('');
      setNewStoreCategory('tienda');
      setNewStorePlan('free');
      setNewStoreDuration(1);
      await loadOverview(false);
      const expiryLabel = created.expiresAt ? new Date(created.expiresAt).toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' }) : 'registrado';
      setFeedback(`Tienda /tienda/${created.slug} creada para ${profile.email} con membresía ${assignedPlan?.label || newStorePlan}, por ${newStoreDuration} ${newStoreDuration === 1 ? 'mes' : 'meses'}. Vence: ${expiryLabel}.`);
      setTab('stores');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo crear la tienda para este usuario.');
    } finally {
      setCreatingStore(false);
    }
  };

  const handleStoreCategoryChange = async (store: StoreRecord, nextCategory: string) => {
    const previousCategory = store.storeCategory || 'tienda';
    if (nextCategory === previousCategory) return;
    setFeedback(null);
    try {
      await adminUpdateStoreCategory(store, nextCategory);
      setStores((current) => current.map((item) =>
        item.id === store.id ? { ...item, storeCategory: nextCategory } : item
      ));
      setFeedback(`Categoría de ${store.storeName} actualizada. El cambio se sincroniza con el escaparate y las apps.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo actualizar la categoría del comercio.');
    }
  };

  const handleSavePlans = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPlans(true);
    setFeedback(null);
    try {
      await savePlatformSettings({
        freeMaxProducts: plans.freeMaxProducts,
        freeMaxStorageMb: plans.freeMaxStorageMb,
        proMaxProducts: plans.proMaxProducts,
        proMaxStorageMb: plans.proMaxStorageMb,
        businessMaxProducts: plans.businessMaxProducts,
        businessMaxStorageMb: plans.businessMaxStorageMb,
        enterpriseMaxProducts: plans.enterpriseMaxProducts ?? 5000,
        enterpriseMaxStorageMb: plans.enterpriseMaxStorageMb ?? 2048,
        subscriptionPlans,
        productCapacityAddons,
        toolAddons,
        paymentMethods,
        advertisingPricing,
      });
      setFeedback('Planes, precios y métodos de pago actualizados.');
      const refreshed = await getPlatformAdminOverview();
      setLogs(refreshed.logs);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudieron guardar los límites.'
      );
    } finally {
      setSavingPlans(false);
    }
  };

  const handleAdminOrderUpdate = async (
    order: OrderRecord,
    nextStatus: OrderStatus,
    explicitNote?: string
  ) => {
    const noteToSave =
      explicitNote ?? shippingNotes[order.id] ?? order.shippingNote ?? '';
    setFeedback(null);
    setUpdatingOrderId(order.id);
    try {
      await updateOrderStatusRecord(order.id, nextStatus, noteToSave);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, status: nextStatus, shippingNote: noteToSave.trim().slice(0, 240) }
            : o
        )
      );
      await logSensitiveAction(
        'UPDATE_ORDER_STATUS',
        'order',
        order.id,
        `Pedido #${order.id.slice(-6).toUpperCase()} (${order.storeId}) actualizado a ${getOrderStatusLabel(nextStatus)}`
      );
      setFeedback(
        `Pedido #${order.id.slice(-6).toUpperCase()} actualizado a ${getOrderStatusLabel(nextStatus)}.`
      );
      const refreshed = await getPlatformAdminOverview();
      setLogs(refreshed.logs);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo actualizar el pedido.'
      );
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleApprovePayment = async (req: PaymentRequestRecord) => {
    setFeedback(null);
    setProcessingPaymentId(req.id);
    try {
      await adminApprovePaymentRequest(req);
      setFeedback(req.requestType === 'verification'
        ? `Insignia azul aprobada para /tienda/${req.storeId} por ${req.durationMonths} ${req.durationMonths === 1 ? 'mes' : 'meses'}.`
        : req.requestType === 'catalog_addon' || req.requestType === 'tool_addon'
          ? `Complemento aprobado para /tienda/${req.storeId}. La membresía y su vencimiento no se modificaron.`
          : `Comprobante de ${req.amountUsd} USD por ${req.durationMonths} meses aprobado y catálogo /tienda/${req.storeId} activado.`);
      setPreviewReceiptReq(null);
      await loadOverview();
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo aprobar el comprobante.'
      );
    } finally {
      setProcessingPaymentId(null);
    }
  };

  const handleVerificationDocumentStatus = async (documentId: string, status: 'approved' | 'rejected') => {
    setProcessingVerificationDocumentId(documentId);
    setFeedback(null);
    try {
      await setStoreVerificationDocumentStatus(documentId, status, status === 'rejected' ? 'Documento rechazado por el administrador. Solicita un archivo legible y vigente.' : '');
      if (previewReceiptReq) {
        const documents = await getStoreVerificationDocumentsForAdmin(previewReceiptReq.storeId);
        setVerificationDocuments(documents);
      }
      setFeedback(status === 'approved' ? 'Documento aprobado. Ya puedes revisar el siguiente archivo.' : 'Documento rechazado. El propietario deberá cargar uno nuevo.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo actualizar el documento. Verifica que tu cuenta tenga rol de administrador.');
    } finally {
      setProcessingVerificationDocumentId(null);
    }
  };

  const handleReviewBranchPayment = async (requestId: string, decision: 'approved' | 'rejected') => {
    setProcessingBranchPaymentId(requestId);
    setFeedback(null);
    try {
      const { error: reviewError } = await supabase.rpc('admin_review_business_branch_payment', {
        p_request_id: requestId, p_decision: decision, p_admin_note: branchPaymentNotes[requestId] || '',
      });
      if (reviewError) throw reviewError;
      setFeedback(decision === 'approved' ? 'Compra de sucursal aprobada.' : 'Solicitud de compra de sucursal rechazada.');
      await loadOverview(false);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'No se pudo procesar la compra de sucursal.');
    } finally { setProcessingBranchPaymentId(null); }
  };

  const handleRejectPayment = async (req: PaymentRequestRecord) => {
    setFeedback(null);
    setProcessingPaymentId(req.id);
    try {
      await adminRejectPaymentRequest(req, rejectReasons[req.id] || '');
      setFeedback(`Comprobante de /tienda/${req.storeId} marcado como rechazado.`);
      setPreviewReceiptReq(null);
      await loadOverview();
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : 'No se pudo rechazar el comprobante.'
      );
    } finally {
      setProcessingPaymentId(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <p className="text-sm text-[#5C5B57]">Cargando administración general...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/10 rounded-xl p-8 text-center space-y-4">
          <ShieldCheck className="w-8 h-8 mx-auto text-red-600" />
          <h1 className="font-display text-2xl font-semibold">Acceso restringido</h1>
          <p className="text-xs text-[#5C5B57]">{error}</p>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="min-h-[40px] px-5 py-2 text-xs font-medium rounded-lg bg-[#171716] text-white cursor-pointer"
          >
            Volver al inicio
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="platform-admin-shell min-h-screen bg-[#FAF9F6] text-[#171716]">
      <header className="border-b border-black/10 bg-white relative z-30 sm:sticky sm:top-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 min-h-16 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="min-h-[38px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-neutral-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Inicio</span>
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold">Panel General de la Plataforma</h1>
              <p className={`text-[10px] font-medium mt-0.5 ${realtimeStatus === 'connected' ? 'text-emerald-700' : realtimeStatus === 'connecting' ? 'text-amber-700' : 'text-red-700'}`}>
                {realtimeStatus === 'connected' ? '● Sincronización en tiempo real activa' : realtimeStatus === 'connecting' ? '● Conectando actualizaciones en vivo…' : '● Sin conexión en vivo · intentando reconectar'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <RefreshScreenButton compact />
            <button
              type="button"
              onClick={() => onNavigate('/admin/closer-workspace')}
              className="min-h-[38px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-[#1B5E3A] text-white hover:bg-[#174F32] cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4" />
              <span>Ver panel Closer</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[38px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Salir</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/panel')}
              className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer whitespace-nowrap hidden sm:inline-flex items-center"
            >
              Mi panel de tienda
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {feedback && (
          <div className="p-3.5 rounded-lg bg-white border border-black/15 text-xs flex items-center justify-between">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[#5C5B57] underline cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        )}

        {/* Platform KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#5C5B57]">
              <Users className="w-4 h-4" />
              <span>Usuarios registrados</span>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{metrics.totalUsers}</p>
          </div>

          <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#5C5B57]">
              <Store className="w-4 h-4" />
              <span>Catálogos creados</span>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{metrics.totalStores}</p>
          </div>

          <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#5C5B57]">
              <CheckCircle2 className="w-4 h-4 text-[#1B5E3A]" />
              <span>Catálogos activos</span>
            </div>
            <p className="text-2xl font-semibold tabular-nums">{metrics.activeStores}</p>
          </div>

          <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#5C5B57]">
              <HardDrive className="w-4 h-4" />
              <span>Almacenamiento total</span>
            </div>
            <p className="text-2xl font-semibold tabular-nums">
              {metrics.totalStorageMb} MB
            </p>
          </div>
        </div>

        {/* Always-visible payment settings shortcut */}
        <section className="rounded-xl border-2 border-emerald-700/30 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-lg bg-emerald-50 text-emerald-800 flex items-center justify-center">
              <CreditCard className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Configuración de métodos de pago</h2>
              <p className="text-xs text-[#5C5B57] mt-1">Agrega, edita y activa los métodos que aparecerán al comprar suscripciones y el check azul.</p>
            </div>
          </div>
          <button type="button" onClick={() => setTab('methods')} className="min-h-[42px] w-full sm:w-auto shrink-0 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white hover:opacity-90">
            Abrir métodos de pago
          </button>
        </section>

        {/* Navigation Tabs */}
        <div className="platform-admin-tabs flex w-full flex-wrap items-center p-1 bg-white border border-black/10 rounded-xl gap-1">
          {[
            { id: 'methods' as AdminTab, icon: CreditCard, label: 'Métodos de pago' },
            {
              id: 'payments' as AdminTab,
              icon: CheckCircle2,
              label:
                metrics.pendingPayments > 0
                  ? `Comprobantes (${metrics.pendingPayments} pend.)`
                  : `Comprobantes (${paymentRequests.length})`,
            },
            { id: 'share' as AdminTab, icon: Share2, label: 'Compartir sistema' },
            { id: 'agents' as AdminTab, icon: Users, label: 'Promotores comerciales' },
            { id: 'agent-commissions' as AdminTab, icon: CreditCard, label: 'Comisiones de promotores' },
            { id: 'closers' as AdminTab, icon: Users, label: 'Closers digitales / CRM' },
            { id: 'roles' as AdminTab, icon: ShieldCheck, label: 'Roles y permisos' },
            { id: 'live' as AdminTab, icon: Activity, label: 'Rendimiento internacional' },
            { id: 'pwa' as AdminTab, icon: QrCode, label: 'Instalaciones PWA' },
            { id: 'users' as AdminTab, icon: Users, label: `Usuarios (${profiles.length})` },
            { id: 'stores' as AdminTab, icon: Store, label: `Catálogos (${stores.length})` },
            { id: 'orders' as AdminTab, icon: Truck, label: `Pedidos (${orders.length})` },
            { id: 'customers' as AdminTab, icon: Users, label: 'Base de clientes' },
            { id: 'plans' as AdminTab, icon: Package, label: 'Planes y límites' },
            { id: 'branches' as AdminTab, icon: Store, label: 'Sucursales y promociones' },
            { id: 'directory' as AdminTab, icon: MapPin, label: 'Directorio nacional' },
            { id: 'advertising' as AdminTab, icon: MessageCircle, label: 'Publicidad y tarifas' },
            { id: 'logs' as AdminTab, icon: HardDrive, label: 'Registro de actividad' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] flex-1 sm:flex-none px-3 sm:px-4 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                tab === item.id
                  ? 'bg-[#171716] text-white'
                  : 'text-[#5C5B57] hover:text-[#171716]'
              }`}
            >
              <item.icon className={`h-4 w-4 shrink-0 ${tab === item.id ? 'text-white' : 'text-[#1B5E3A]'}`} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {tab === 'agents' && <SalesAgentsManager />}
        {tab === 'agent-commissions' && <section className="space-y-4"><div><h2 className="text-base font-semibold">Comisiones por planes de tienda</h2><p className="mt-1 text-xs text-[#5C5B57]">Configura cuánto recibe cada ejecutivo o promotor por una venta aprobada de creación o suscripción de tienda. Los registros del Directorio Nacional no generan comisión.</p></div><SalesAgentStoreCommissionSettings /></section>}
        {tab === 'closers' && <ClosersCRM mode="admin" />}
        {tab === 'roles' && <StoreRolesManager profiles={profiles} stores={stores} />}
        {tab === 'live' && <LivePlatformMonitor stores={stores} orders={orders} paymentRequests={paymentRequests} />}
        {tab === 'pwa' && <PwaInstallAnalytics />}
        {tab === 'customers' && <PlatformCustomersManager />}
        {tab === 'branches' && <BranchPricingAdmin />}
        {tab === 'directory' && <BusinessDirectoryAdminManager />}

        {/* SHARE PLATFORM TAB */}
        {tab === 'share' && (
          <section className="p-6 rounded-xl bg-white border border-black/10 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  Compartir plataforma para que nuevos usuarios creen su tienda
                </h2>
                <p className="text-xs text-[#5C5B57] mt-1">
                  Envía este enlace público o código QR por WhatsApp, redes sociales o directamente a un emprendedor para que abra su propio catálogo.
                </p>
              </div>
              <div className="inline-flex items-center p-1 bg-[#FAF9F6] border border-black/10 rounded-lg gap-1 shrink-0 self-start">
                <button
                  type="button"
                  onClick={() => setShareTargetRoute('crear')}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    shareTargetRoute === 'crear'
                      ? 'bg-[#171716] text-white'
                      : 'text-[#5C5B57] hover:text-[#171716]'
                  }`}
                >
                  Registro directo (/crear)
                </button>
                <button
                  type="button"
                  onClick={() => setShareTargetRoute('home')}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    shareTargetRoute === 'home'
                      ? 'bg-[#171716] text-white'
                      : 'text-[#5C5B57] hover:text-[#171716]'
                  }`}
                >
                  Página principal (/)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Link & Direct WhatsApp Invite */}
              <div className="lg:col-span-7 space-y-5">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-[#171716]">
                    Enlace público para compartir con usuarios
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      type="url"
                      readOnly
                      value={inviteUrl}
                      aria-label="Enlace público para crear tienda"
                      className="flex-1 min-w-0 px-3 py-2.5 text-xs font-mono-num rounded-lg border border-black/15 bg-[#FAF9F6] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleCopyShare(inviteUrl, 'url')}
                      className="min-h-[40px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 shrink-0 cursor-pointer"
                    >
                      {copiedShareField === 'url' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedShareField === 'url' ? 'Enlace copiado' : 'Copiar enlace'}</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={buildPlatformInviteWhatsAppUrl(
                        inviteUrl,
                        '',
                        effectiveInviteMessage
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Compartir en WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={handleNativeShare}
                      className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Compartir rápido</span>
                    </button>

                    <a
                      href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(inviteUrl)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Facebook</span>
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(shareTargetRoute === 'crear' ? '/crear' : '/')
                      }
                      className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Probar vista de usuario</span>
                    </button>
                  </div>
                </div>

                {/* Direct send to a specific merchant's WhatsApp */}
                <div className="pt-4 border-t border-black/10 space-y-2.5">
                  <label
                    htmlFor="admin-invite-phone"
                    className="block text-xs font-medium text-[#171716]"
                  >
                    Enviar invitación directa a un WhatsApp específico (opcional)
                  </label>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <input
                      id="admin-invite-phone"
                      type="tel"
                      value={targetInvitePhone}
                      onChange={(e) => setTargetInvitePhone(e.target.value)}
                      placeholder="Ej. +505 8888 0000"
                      className="flex-1 min-w-0 px-3 py-2 text-xs font-mono-num rounded-lg border border-black/15 bg-white"
                    />
                    <a
                      href={buildPlatformInviteWhatsAppUrl(
                        inviteUrl,
                        targetInvitePhone,
                        effectiveInviteMessage
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 shrink-0"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>
                        {targetInvitePhone.replace(/\D/g, '').length >= 7
                          ? 'Enviar a este número'
                          : 'Elegir contacto en WhatsApp'}
                      </span>
                    </a>
                  </div>
                </div>

                {/* Ready-to-send invitation message */}
                <div className="pt-4 border-t border-black/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="admin-invite-msg"
                      className="text-xs font-medium text-[#171716]"
                    >
                      Mensaje de invitación para nuevos comercios
                    </label>
                    <div className="flex items-center gap-3">
                      {inviteMessageEdited && (
                        <button
                          type="button"
                          onClick={() => {
                            setInviteMessageEdited(false);
                            setCustomInviteMsg('');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] text-[#5C5B57] hover:text-[#171716] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restablecer texto</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopyShare(effectiveInviteMessage, 'msg')}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#1B5E3A] hover:underline cursor-pointer"
                      >
                        {copiedShareField === 'msg' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedShareField === 'msg' ? 'Mensaje copiado' : 'Copiar mensaje'}
                        </span>
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="admin-invite-msg"
                    rows={6}
                    value={effectiveInviteMessage}
                    onChange={(e) => {
                      setInviteMessageEdited(true);
                      setCustomInviteMsg(e.target.value);
                    }}
                    className="w-full p-3 text-xs rounded-lg border border-black/15 bg-[#FAF9F6] text-[#171716] leading-relaxed"
                  />
                </div>

                {/* Optional custom domain base URL override */}
                <div className="pt-4 border-t border-black/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="admin-base-url"
                      className="text-[11px] font-medium text-[#5C5B57]"
                    >
                      Dominio base de la plataforma (automático o personalizado)
                    </label>
                    <button
                      type="button"
                      onClick={handleResetBaseUrl}
                      className="inline-flex items-center gap-1 text-[11px] text-[#5C5B57] hover:text-[#171716] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Usar dominio oficial</span>
                    </button>
                  </div>
                  <input
                    id="admin-base-url"
                    type="url"
                    value={shareBaseUrl}
                    onChange={(e) => handleSaveBaseUrl(e.target.value)}
                    placeholder={getShareableOrigin()}
                    className="w-full px-3 py-2 text-xs font-mono-num rounded-lg border border-black/15 bg-white"
                  />
                </div>
              </div>

              {/* QR Code card for WhatsApp Status / Print / Instagram */}
              <div className="lg:col-span-5 p-5 rounded-xl border border-black/10 bg-[#FAF9F6] space-y-4">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#1B5E3A]" />
                  <h3 className="text-sm font-semibold">Código QR para crear tienda</h3>
                </div>
                <p className="text-xs text-[#5C5B57] leading-relaxed">
                  Descarga este QR para publicarlo en tus Estados de WhatsApp, tarjetas o redes sociales. Al escanearlo, lleva al usuario directo a abrir su propia tienda.
                </p>

                <div className="p-4 rounded-xl bg-white border border-black/10 flex flex-col items-center gap-3">
                  {inviteQrDataUrl ? (
                    <img
                      src={inviteQrDataUrl}
                      alt="Código QR para registrar tienda en Catálogo Studio"
                      className="w-48 h-48 rounded border border-black/10"
                    />
                  ) : (
                    <div className="w-48 h-48 rounded bg-neutral-100 flex items-center justify-center text-xs text-[#5C5B57]">
                      Generando QR...
                    </div>
                  )}
                  <p className="text-[11px] font-mono-num text-[#5C5B57] text-center break-all">
                    {inviteUrl}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!inviteQrDataUrl}
                  onClick={handleDownloadInviteQr}
                  className="w-full min-h-[40px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar código QR (PNG)</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* PAYMENTS APPROVAL TAB */}
        {tab === 'payments' && (
          <section className="p-5 rounded-xl bg-white border border-black/10 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">
                  Solicitudes de pago históricas
                </h2>
                <p className="text-xs text-[#5C5B57]">
                  Revisa los comprobantes LAFISE. Al aprobar una suscripción se activa el plan; al aprobar una verificación se activa únicamente la insignia azul.
                </p>
              </div>
              <span className="text-xs font-medium tabular-nums text-[#5C5B57]">
                {metrics.pendingPayments} pendientes
              </span>
            </div>

            {paymentRequests.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <CreditCard className="w-8 h-8 mx-auto text-[#5C5B57]" strokeWidth={1.5} />
                <p className="text-xs text-[#5C5B57]">
                  Aún no hay comprobantes de pago enviados por los comerciantes.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {paymentRequests.map((req) => {
                  const planInfo = PLAN_CATALOG[req.plan] || PLAN_CATALOG.free;
                  const isPending = req.status === 'pending';
                  const isBusy = processingPaymentId === req.id;

                  return (
                    <article
                      key={req.id}
                      className="p-4 rounded-xl border border-black/10 bg-[#FAF9F6] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        {req.paymentMethodId === 'promoter-cash' ? (
                          <div className="w-20 h-20 rounded-lg border border-emerald-200 bg-emerald-50 shrink-0 flex flex-col items-center justify-center gap-1 text-emerald-800">
                            <CreditCard className="w-6 h-6" />
                            <span className="text-[9px] font-bold text-center leading-tight">EFECTIVO</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPreviewReceiptReq(req)}
                            className="w-20 h-20 rounded-lg overflow-hidden border border-black/15 bg-white shrink-0 relative group cursor-pointer"
                            title="Ampliar comprobante"
                          >
                            <ResilientImage
                              src={req.receiptImageUrl}
                              alt={`Comprobante de ${req.storeName}`}
                              fallbackTitle="Comprobante"
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                              <Eye className="w-4 h-4" />
                            </span>
                          </button>
                        )}

                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#171716]">
                              {req.storeName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-[#5C5B57]">
                              /tienda/{req.storeId}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold tabular-nums text-[#1B5E3A]">
                              ${req.amountUsd} USD ({req.requestType === 'verification' ? 'Insignia azul' : req.requestType === 'catalog_addon' ? `Catálogo +${Number(req.promotionSnapshot?.quantity || 0).toLocaleString('es-NI')} productos` : req.requestType === 'tool_addon' ? `Herramienta ${req.subscriptionPlanId || ''}` : `${planInfo.name} · ${req.durationMonths} ${req.durationMonths === 1 ? 'mes' : 'meses'}`})
                            </span>
                          </div>
                          <p className="text-xs text-[#5C5B57]">
                            {req.ownerName} · {req.ownerEmail} · {req.whatsappNumber}
                          </p>
                          <p className="text-[11px] text-[#5C5B57] font-mono-num">
                            {req.paymentMethodName || req.bankName} · {req.paymentMethodId === 'promoter-cash' ? 'El promotor declara haber recibido el efectivo; falta confirmación administrativa' : req.bankAccount}
                            {req.paymentCheckoutUrl ? ` · Checkout: ${req.paymentCheckoutUrl}` : ''}
                            {req.referenceNumber ? ` · Ref: ${req.referenceNumber}` : req.paymentMethodId === 'promoter-cash' ? '' : ' · Sin referencia escrita'}
                          </p>
                          <p
                            className={`text-xs font-medium ${
                              req.status === 'approved'
                                ? 'text-[#1B5E3A]'
                                : req.status === 'rejected'
                                  ? 'text-red-700'
                                  : 'text-amber-800'
                            }`}
                          >
                            {req.status === 'pending'
                              ? 'Pendiente de aprobación'
                              : req.status === 'approved'
                                ? `Aprobado · ${req.adminNote}`
                                : `Rechazado · ${req.adminNote}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                        {isPending ? (
                          <>
                            <input
                              type="text"
                              value={rejectReasons[req.id] || ''}
                              onChange={(e) =>
                                setRejectReasons((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              placeholder="Motivo si rechazas (opcional)"
                              className="min-h-[34px] px-3 py-1 text-xs rounded-lg border border-black/15 bg-white w-full sm:w-56"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setPreviewReceiptReq(req)}
                                className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Ver foto</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRejectPayment(req)}
                                className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1 text-xs font-medium rounded-lg border border-red-200 text-red-700 bg-white hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Rechazar</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleApprovePayment(req)}
                                className="min-h-[36px] px-3.5 py-1.5 inline-flex items-center gap-1 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{isBusy ? 'Procesando...' : req.requestType === 'verification' ? 'Confirmar pago recibido y aprobar insignia' : req.requestType === 'catalog_addon' || req.requestType === 'tool_addon' ? 'Confirmar pago y activar complemento' : req.paymentMethodId === 'promoter-cash' ? 'Confirmar efectivo recibido y activar tienda' : 'Confirmar pago y activar'}</span>
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewReceiptReq(req)}
                              className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1 text-xs rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Ver comprobante</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onNavigate(`/tienda/${req.storeId}`)}
                              className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1 text-xs rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Abrir tienda</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {tab === 'payments' && (
          <section className="mt-5 rounded-xl border border-amber-300 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div><h2 className="text-sm font-semibold">Compras de sucursales</h2><p className="text-xs text-[#5C5B57]">Revisa cada comprobante antes de aprobar o rechazar la compra.</p></div>
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">{branchPaymentRequests.filter((r) => r.status === 'pending').length} pendientes</span>
            </div>
            {branchPaymentRequests.length === 0 ? <p className="py-5 text-center text-xs text-[#5C5B57]">No hay solicitudes de compra de sucursales.</p> : branchPaymentRequests.map((request) => {
              const busy = processingBranchPaymentId === request.id;
              return <article key={request.id} className="grid gap-4 rounded-xl border border-black/10 bg-[#FAF9F6] p-4 md:grid-cols-[120px_1fr_auto] md:items-center">
                <a href={request.receipt_image_url} target="_blank" rel="noreferrer"><ResilientImage src={request.receipt_image_url} alt="Comprobante de compra de sucursal" fallbackTitle="Comprobante de sucursal" className="h-28 w-full rounded-lg border border-black/10 bg-white object-contain" /></a>
                <div className="space-y-1 text-xs">
                  <p className="font-semibold">Tienda: {request.primary_store_id || 'No especificada'}</p>
                  <p>{request.quantity} sucursal(es) · {request.duration_months} mes(es) · <strong>${Number(request.amount_usd).toFixed(2)} USD</strong></p>
                  <p>{request.payment_method_name} {request.reference_number ? '· Ref: ' + request.reference_number : ''}</p>
                  <p className="text-[11px] text-[#5C5B57]">{new Date(request.created_at).toLocaleString('es-NI')}</p>
                  <p className={request.status === 'pending' ? 'font-semibold text-amber-800' : request.status === 'approved' ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>{request.status === 'pending' ? 'Pendiente de revisión' : request.status === 'approved' ? 'Aprobada' : 'Rechazada'}</p>
                  {request.status === 'pending' && <input value={branchPaymentNotes[request.id] || ''} onChange={(event) => setBranchPaymentNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Nota administrativa (opcional)" className="mt-2 min-h-9 w-full rounded-lg border border-black/15 bg-white px-3 text-xs" />}
                </div>
                {request.status === 'pending' && <div className="flex flex-wrap gap-2 md:flex-col">
                  <button type="button" disabled={busy} onClick={() => handleReviewBranchPayment(request.id, 'approved')} className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? 'Procesando…' : 'Aprobar sucursal'}</button>
                  <button type="button" disabled={busy} onClick={() => handleReviewBranchPayment(request.id, 'rejected')} className="rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">Rechazar</button>
                </div>}
              </article>;
            })}
          </section>
        )}

        {/* USERS TAB */}
        {tab === 'users' && (
          <>
            <form onSubmit={handleCreateStoreForUser} className="mb-5 rounded-xl border border-black/10 bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-sm font-semibold">Crear una tienda para un usuario</h2>
                <p className="mt-1 text-xs text-[#5C5B57]">Selecciona una cuenta existente. La tienda quedará vinculada a ese usuario y aparecerá en su panel al iniciar sesión.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-[#5C5B57]">
                  Usuario propietario
                  <select required value={newStoreOwnerUid} onChange={(e) => setNewStoreOwnerUid(e.target.value)} className="mt-1 w-full min-h-[40px] rounded-lg border border-black/15 bg-white px-3 py-2 text-sm">
                    <option value="">Seleccionar usuario…</option>
                    {profiles.map((profile) => {
                      const storeCount = stores.filter((store) => store.ownerUid === profile.uid).length;
                      return <option key={profile.uid} value={profile.uid}>{profile.ownerName} · {profile.email}{storeCount ? ` · ${storeCount} tienda(s)` : ' · Sin tienda'}</option>;
                    })}
                  </select>
                </label>
                <label className="text-xs font-medium text-[#5C5B57]">
                  Nombre del comercio
                  <input required minLength={2} maxLength={80} value={newStoreName} onChange={(e) => {
                    const value = e.target.value;
                    setNewStoreName(value);
                    setNewStoreSlug(value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50));
                  }} placeholder="Ej. Farmacia Central" className="mt-1 w-full min-h-[40px] rounded-lg border border-black/15 bg-white px-3 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-[#5C5B57]">
                  Enlace de la tienda
                  <input required minLength={3} maxLength={60} pattern="[a-z0-9-]+" value={newStoreSlug} onChange={(e) => setNewStoreSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60))} placeholder="farmacia-central" className="mt-1 w-full min-h-[40px] rounded-lg border border-black/15 bg-white px-3 py-2 text-sm" />
                  <span className="mt-1 block text-[10px] font-normal">Se publicará como /tienda/{newStoreSlug || 'enlace'}</span>
                </label>
                <label className="text-xs font-medium text-[#5C5B57]">
                  Categoría comercial
                  <select required value={newStoreCategory} onChange={(e) => setNewStoreCategory(e.target.value)} className="mt-1 w-full min-h-[40px] rounded-lg border border-black/15 bg-white px-3 py-2 text-sm">
                    {STORE_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-[#5C5B57]">
                  Plan de membresía
                  <select required value={newStorePlan} onChange={(e) => setNewStorePlan(e.target.value as UserPlanId)} className="mt-1 w-full min-h-[42px] rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:border-[#1B5E3A] focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/15">
                    {subscriptionPlans.filter((option, index, all) => option.enabled && option.id !== 'trial-month' && all.findIndex((candidate) => candidate.enabled && candidate.id !== 'trial-month' && candidate.plan === option.plan) === index).map((option) => (
                      <option key={option.id} value={option.plan}>{option.label} · ${option.priceUsd}/mes</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs font-medium text-[#5C5B57]">
                  Duración contratada
                  <select required value={newStoreDuration} onChange={(e) => setNewStoreDuration(Number(e.target.value))} className="mt-1 w-full min-h-[42px] rounded-xl border border-black/15 bg-white px-3 py-2 text-sm focus:border-[#1B5E3A] focus:outline-none focus:ring-2 focus:ring-[#1B5E3A]/15">
                    <option value={1}>1 mes</option>
                    <option value={3}>3 meses</option>
                    <option value={6}>6 meses</option>
                    <option value={12}>12 meses</option>
                  </select>
                </label>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-[#5C5B57]">La tienda se crea privada y activa. El plan y su vencimiento quedan asignados automáticamente desde hoy; el propietario podrá completar el catálogo y publicarlo cuando esté listo.</p>
                <button type="submit" disabled={creatingStore || profiles.length === 0} className="min-h-[40px] shrink-0 rounded-lg bg-[#1B5E3A] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">
                  {creatingStore ? 'Creando tienda y membresía…' : 'Crear tienda + asignar membresía'}
                </button>
              </div>
            </form>
            <section className="p-5 rounded-xl bg-white border border-black/10 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-black/10 text-[#5C5B57]">
                  <th className="py-2.5 pr-4 font-medium" >Nombre de usuario / correo</th>
                  <th className="py-2.5 px-4 font-medium">Tienda</th>
                  <th className="py-2.5 px-4 font-medium" >Teléfono del usuario</th>
                  <th className="py-2.5 px-4 font-medium">Plan</th>
                  <th className="py-2.5 px-4 font-medium">Compras</th>
                  <th className="py-2.5 px-4 font-medium text-right">Uso MB</th>
                  <th className="py-2.5 px-4 font-medium">Registro</th>
                  <th className="py-2.5 px-4 font-medium">Estado</th>
                  <th className="py-2.5 pl-4 font-medium text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10">
                {profiles.map((p) => (
                  <tr key={p.uid}>
                    <td className="py-3 pr-4">
                      <p className="font-medium">{p.ownerName || 'Usuario'}</p>
                      <p className="text-[11px] text-[#5C5B57]">{p.email || 'Sin correo electrónico'}</p>
                      <p className="mt-1 break-all font-mono-num text-[10px] text-[#5C5B57]">ID: {p.uid}</p>
                    </td>
                    <td className="py-3 px-4">
                      {stores.some((store) => store.ownerUid === p.uid) ? (
                        <span className="inline-flex rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">
                          {stores.filter((store) => store.ownerUid === p.uid).length} {stores.filter((store) => store.ownerUid === p.uid).length === 1 ? 'tienda' : 'tiendas'}
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-neutral-100 px-2 py-1 text-[11px] text-neutral-600">Sin tienda</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono-num">{p.whatsappNumber || 'No registrado'}</td>
                    <td className="py-3 px-4">
                      <select
                        value={p.plan}
                        onChange={(e) =>
                          handleProfileUpdate(p, p.status, e.target.value as UserPlanId)
                        }
                        aria-label={`Plan de ${p.email}`}
                        className="px-2 py-1 text-xs rounded border border-black/15 bg-white"
                      >
                        <option value="free">Free</option>
                        <option value="pro">Pro</option>
                        <option value="business">Business</option>
                      </select>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <p className="font-semibold tabular-nums">{purchaseActivityByUid.get(p.uid)?.orderCount || 0} pedidos</p>
                      <p className="mt-1 text-[10px] text-[#5C5B57]">{purchaseActivityByUid.get(p.uid)?.lastOrderAt ? `Última: ${new Date(String(purchaseActivityByUid.get(p.uid)?.lastOrderAt)).toLocaleDateString('es-NI')}` : 'Sin compras vinculadas'}</p>
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      {(p.storageUsedBytes / (1024 * 1024)).toFixed(2)}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {p.createdAt ? new Date(String(p.createdAt)).toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                    </td>
                    <td className="py-3 px-4">
                      {p.status === 'active' ? 'Activo' : 'Suspendido'}
                    </td>
                    <td className="py-3 pl-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          handleProfileUpdate(
                            p,
                            p.status === 'active' ? 'suspended' : 'active',
                            p.plan
                          )
                        }
                        className={`min-h-[34px] px-3 py-1 inline-flex items-center gap-1 text-xs font-medium rounded-lg border cursor-pointer ${
                          p.status === 'active'
                            ? 'border-red-200 text-red-700 hover:bg-red-50'
                            : 'border-[#1B5E3A]/30 text-[#1B5E3A] hover:bg-[#1B5E3A]/5'
                        }`}
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{p.status === 'active' ? 'Suspender' : 'Reactivar'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </section>
          </>
        )}

        {/* STORES TAB */}
        {tab === 'stores' && (
          <section className="p-5 rounded-xl bg-white border border-black/10 overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-black/10 text-[#5C5B57]">
                  <th className="py-2.5 pr-4 font-medium">Catálogo / Enlace</th>
                  <th className="py-2.5 px-4 font-medium">Categoría del comercio</th>
                  <th className="py-2.5 px-4 font-medium">WhatsApp</th>
                  <th className="py-2.5 px-4 font-medium text-right">Productos</th>
                  <th className="py-2.5 px-4 font-medium">Plan</th>
                  <th className="py-2.5 px-4 font-medium">Estado</th>
                  <th className="py-2.5 pl-4 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/10">
                {stores.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium">{s.storeName}</p>
                      <p className="text-[11px] font-mono-num text-[#5C5B57]">
                        /tienda/{s.slug}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={s.storeCategory || 'tienda'}
                        onChange={(e) => void handleStoreCategoryChange(s, e.target.value)}
                        aria-label={`Categoría del comercio ${s.storeName}`}
                        className="max-w-[220px] min-h-[34px] rounded-lg border border-black/15 bg-white px-2 py-1 text-xs"
                      >
                        {STORE_CATEGORIES.map((category) => (
                          <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 font-mono-num">{s.whatsappNumber}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{s.productsCount}</td>
                    <td className="py-3 px-4">
                      <span className="font-semibold">{(subscriptionPlans.find((option) => option.enabled && option.id === s.membershipPlanId) || subscriptionPlans.find((option) => option.enabled && option.id !== 'trial-month' && option.plan === s.plan))?.label || PLAN_CATALOG[s.plan]?.name || s.plan}</span>
                      <p className="mt-1 text-[10px] text-[#5C5B57]">{s.subscriptionExpiresAt ? `Vence: ${new Date(s.subscriptionExpiresAt).toLocaleDateString('es-NI')}` : 'Sin vencimiento registrado'}</p>
                    </td>
                    <td className="py-3 px-4 min-w-[220px]">
                      <StoreMembershipGrant
                        key={s.id}
                        store={s}
                        availablePlans={subscriptionPlans}
                        onGranted={() => {
                          setFeedback(`Membresía guardada para ${s.storeName}.`);
                          void loadOverview(false);
                        }}
                      />
                    </td>
                    <td className="py-3 px-4">
                      {s.status === 'pending_approval'
                        ? 'Pendiente aprobación'
                        : s.status === 'active'
                          ? s.published
                            ? 'Publicado'
                            : 'Pausado'
                          : 'Suspendido'}
                    </td>
                    <td className="py-3 px-4">
                      {s.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => void handleStoreVisibility(s, !s.published)}
                          className={`min-h-[34px] px-3 py-1 inline-flex items-center gap-1 text-xs font-medium rounded-lg border cursor-pointer ${
                            s.published
                              ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                              : 'border-[#1B5E3A]/30 text-[#1B5E3A] hover:bg-[#1B5E3A]/5'
                          }`}
                        >
                          <span>{s.published ? 'Quitar de pública' : 'Hacer pública'}</span>
                        </button>
                      ) : (
                        <span className="text-[#8A8984]">No disponible</span>
                      )}
                    </td>
                    <td className="py-3 pl-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/admin/tienda/${s.slug}`)}
                        className="min-h-[34px] px-2.5 py-1 inline-flex items-center gap-1 text-xs rounded-lg border border-[#1B5E3A]/30 text-[#1B5E3A] hover:bg-[#1B5E3A]/5 cursor-pointer"
                        aria-label={`Editar tienda ${s.storeName} como administrador general`}
                      >
                        <Store className="w-3.5 h-3.5" />
                        <span>Editar tienda</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate(`/tienda/${s.slug}`)}
                        className="min-h-[34px] px-2.5 py-1 inline-flex items-center gap-1 text-xs rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Abrir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (s.status === 'active') {
                            const message = window.prompt('Escribe el motivo de la suspensión. Este mensaje será visible para el propietario al entrar a editar su tienda (obligatorio, máximo 1000 caracteres):', 'Tu tienda fue suspendida temporalmente por el administrador. Corrige los puntos indicados y contacta con soporte para solicitar la reactivación.');
                            if (message === null) return;
                            const reason = message.trim();
                            if (!reason) {
                              setFeedback('Debes escribir el motivo de la suspensión para continuar.');
                              return;
                            }
                            if (reason.length > 1000) {
                              setFeedback('El motivo no puede superar los 1000 caracteres.');
                              return;
                            }
                            void handleStoreUpdate(s, 'suspended', s.plan, reason);
                          } else {
                            void handleStoreUpdate(s, 'active', s.plan);
                          }
                        }}
                        className={`min-h-[34px] px-3 py-1 inline-flex items-center gap-1 text-xs font-medium rounded-lg border cursor-pointer ${
                          s.status === 'active'
                            ? 'border-red-200 text-red-700 hover:bg-red-50'
                            : 'border-[#1B5E3A]/30 text-[#1B5E3A] hover:bg-[#1B5E3A]/5'
                        }`}
                      >
                        <span>{s.status === 'active' ? 'Suspender' : 'Activar'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <section className="p-5 rounded-xl bg-white border border-black/10 space-y-4">
            <div>
              <h2 className="text-sm font-semibold">Pedidos y envíos de la plataforma</h2>
              <p className="text-xs text-[#5C5B57]">
                Supervisa artículos pedidos con su fotografía y actualiza el estado de envío visible para el cliente.
              </p>
            </div>

            {orders.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Package className="w-8 h-8 mx-auto text-[#5C5B57]" strokeWidth={1.5} />
                <p className="text-xs text-[#5C5B57]">Aún no hay pedidos registrados.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const items = orderItems.filter((oi) => oi.orderId === order.id);
                  const currentNote =
                    shippingNotes[order.id] ?? order.shippingNote ?? '';
                  return (
                    <article
                      key={order.id}
                      className="p-4 rounded-xl border border-black/10 bg-[#FAF9F6] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono-num font-semibold">
                              #{order.id.slice(-6).toUpperCase()}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium">/tienda/{order.storeId}</span>
                            <span aria-hidden="true">·</span>
                            <span>{order.customerName}</span>
                            {order.customerPhone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num text-[#5C5B57]">
                                  {order.customerPhone}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-[11px] text-[#5C5B57]">
                            {order.paymentMethod}
                            {order.customerAddress ? ` · ${order.customerAddress}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-semibold tabular-nums">
                            {formatPrice(order.totalAmount, order.currency)}
                          </span>
                          <select
                            value={order.status}
                            disabled={updatingOrderId === order.id}
                            onChange={(e) =>
                              handleAdminOrderUpdate(
                                order,
                                e.target.value as OrderStatus
                              )
                            }
                            aria-label={`Estado del pedido ${order.id}`}
                            className="min-h-[36px] px-2.5 py-1 text-xs rounded-lg border border-black/15 bg-white"
                          >
                            <option value="pending">Pendiente</option>
                            <option value="confirmed">Confirmado</option>
                            <option value="preparing">En preparación</option>
                            <option value="shipped">Enviado</option>
                            <option value="completed">Entregado</option>
                            <option value="cancelled">Cancelado</option>
                          </select>
                        </div>
                      </div>

                      {items.length > 0 && (
                        <ul className="divide-y divide-black/10 bg-white border border-black/10 rounded-lg px-3 py-1 text-xs">
                          {items.map((item) => (
                            <li
                              key={item.id}
                              className="py-2 flex items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-10 h-10 rounded overflow-hidden bg-neutral-100 border border-black/10 shrink-0">
                                  <ResilientImage
                                    src={item.productImageUrl || ''}
                                    alt={item.productName}
                                    fallbackTitle={item.productName}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                                <span className="truncate">
                                  <span className="font-semibold tabular-nums">
                                    {item.quantity}x
                                  </span>{' '}
                                  {item.productName}
                                  {item.variant ? ` (${item.variant})` : ''}
                                </span>
                              </div>
                              <span className="tabular-nums text-[#5C5B57] shrink-0">
                                {formatPrice(item.subtotal, order.currency)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white border border-black/10 rounded-lg p-2.5">
                        <input
                          type="text"
                          value={currentNote}
                          onChange={(e) =>
                            setShippingNotes((prev) => ({
                              ...prev,
                              [order.id]: e.target.value,
                            }))
                          }
                          placeholder="Detalle de envío visible para el cliente (ej. Enviado por motorizado)"
                          aria-label={`Detalle de envío para pedido ${order.id}`}
                          className="flex-1 min-h-[34px] px-3 py-1 text-xs rounded border border-black/15 bg-[#FAF9F6]"
                        />
                        <div className="flex items-center gap-2 shrink-0">
                          {order.status !== 'shipped' && (
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={() =>
                                handleAdminOrderUpdate(order, 'shipped', currentNote)
                              }
                              className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded bg-[#1B5E3A] text-white hover:opacity-90 cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>Marcar enviado</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={updatingOrderId === order.id}
                            onClick={() =>
                              handleAdminOrderUpdate(order, order.status, currentNote)
                            }
                            className="min-h-[34px] px-3 py-1 text-xs font-medium rounded border border-black/15 hover:bg-neutral-50 cursor-pointer"
                          >
                            Guardar
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* PLANS TAB */}
        {tab === 'plans' && (
          <form
            onSubmit={handleSavePlans}
            className="p-6 rounded-xl bg-white border border-black/10 space-y-5 max-w-3xl"
          >
            <div>
              <h2 className="text-base font-semibold">Almacenamiento y beneficios por plan</h2>
              <p className="text-xs text-[#5C5B57]">
                El inventario interno se puede registrar sin límite y es independiente de las publicaciones del catálogo. Aquí se configura el almacenamiento; las fotos por producto y los demás beneficios siguen sujetos a cada membresía.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg border border-black/10 bg-[#FAF9F6] space-y-3">
                <h3 className="text-xs font-semibold">Mes de prueba ($1) / Plan Inicial ($5 al mes)</h3>
                <div><p className="mb-1 text-[11px] text-[#5C5B57]">Inventario interno</p><p className="text-sm font-semibold text-emerald-800">Disponible sin límite</p></div>
                <div>
                  <label className="block text-[11px] text-[#5C5B57] mb-1">
                    Almacenamiento (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={plans.freeMaxStorageMb}
                    onChange={(e) =>
                      setPlans({
                        ...plans,
                        freeMaxStorageMb: Number.parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded border border-black/15 bg-white tabular-nums"
                  />
                </div>
              </div>

              <div className="p-4 rounded-lg border border-black/10 bg-[#FAF9F6] space-y-3">
                <h3 className="text-xs font-semibold">Plan Pro ($15 al mes)</h3>
                <div><p className="mb-1 text-[11px] text-[#5C5B57]">Inventario interno</p><p className="text-sm font-semibold text-emerald-800">Disponible sin límite</p></div>
                <div>
                  <label className="block text-[11px] text-[#5C5B57] mb-1">
                    Almacenamiento (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={plans.proMaxStorageMb}
                    onChange={(e) =>
                      setPlans({
                        ...plans,
                        proMaxStorageMb: Number.parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded border border-black/15 bg-white tabular-nums"
                  />
                </div>
              </div>

              <div className="p-4 rounded-lg border border-black/10 bg-[#FAF9F6] space-y-3">
                <h3 className="text-xs font-semibold">Plan Empresarial ($25 al mes)</h3>
                <div><p className="mb-1 text-[11px] text-[#5C5B57]">Inventario interno</p><p className="text-sm font-semibold text-emerald-800">Disponible sin límite</p></div>
                <div>
                  <label className="block text-[11px] text-[#5C5B57] mb-1">
                    Almacenamiento (MB)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={plans.businessMaxStorageMb}
                    onChange={(e) =>
                      setPlans({
                        ...plans,
                        businessMaxStorageMb: Number.parseInt(e.target.value, 10) || 1,
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded border border-black/15 bg-white tabular-nums"
                  />
                </div>
              </div>
              <div className="p-4 rounded-lg border border-black/10 bg-[#FAF9F6] space-y-3">
                <h3 className="text-xs font-semibold">Plan Corporativo ($35 al mes) · 10 agentes</h3>
                <div><p className="mb-1 text-[11px] text-[#5C5B57]">Inventario interno</p><p className="text-sm font-semibold text-emerald-800">Disponible sin límite</p></div>
                <div>
                  <label className="block text-[11px] text-[#5C5B57] mb-1">Almacenamiento (MB)</label>
                  <input
                    type="number"
                    min={1}
                    value={plans.enterpriseMaxStorageMb ?? 2048}
                    onChange={(e) => setPlans({ ...plans, enterpriseMaxStorageMb: Number.parseInt(e.target.value, 10) || 1 })}
                    className="w-full px-3 py-2 text-xs rounded border border-black/15 bg-white tabular-nums"
                  />
                </div>
              </div>
            </div>

            
            <section className="space-y-4 border-t border-black/10 pt-5">
              <div>
                <h2 className="text-sm font-semibold">Planes, precios mensuales y descuentos anuales</h2>
                <p className="text-xs text-[#5C5B57]">Edita nombres, precios mensuales, beneficios y descuento anual. Los cambios se reflejan en los formularios de registro y renovación; no modifican ni cobran retroactivamente las suscripciones ya pagadas.</p>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="rounded-lg border border-black/10 bg-[#FAF9F6] p-3 space-y-3">
                  <h3 className="text-xs font-semibold">Ampliaciones de productos del catálogo</h3>
                  <p className="text-[11px] text-[#5C5B57]">El cliente podrá agregar estos paquetes a la capacidad incluida en su plan. El inventario interno no se limita.</p>
                  {productCapacityAddons.map((addon) => (
                    <div key={addon.id} className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-[#5C5B57]">Productos adicionales
                        <input type="number" min={1} step={1} value={addon.quantity} onChange={(e) => setProductCapacityAddons((items) => items.map((item) => item.id === addon.id ? { ...item, quantity: Math.max(1, Number(e.target.value) || 1) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs"/>
                      </label>
                      <label className="text-[11px] text-[#5C5B57]">Precio adicional (USD)
                        <input type="number" min={0} step="0.01" value={addon.priceUsd} onChange={(e) => setProductCapacityAddons((items) => items.map((item) => item.id === addon.id ? { ...item, priceUsd: Math.max(0, Number(e.target.value) || 0) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs"/>
                      </label>
                    </div>
                  ))}
                  <button type="button" onClick={() => setProductCapacityAddons((items) => [...items, { id: 'products-custom-' + Date.now(), quantity: 2000, priceUsd: 0 }])} className="min-h-8 rounded-md border border-dashed border-[#1B5E3A]/40 px-3 text-[11px] font-semibold text-[#1B5E3A]">Agregar otro paquete de productos</button>
                </section>
                <section className="rounded-lg border border-black/10 bg-[#FAF9F6] p-3 space-y-3">
                  <h3 className="text-xs font-semibold">Herramientas que se pueden contratar por separado</h3>
                  {toolAddons.map((addon) => (
                    <div key={addon.id} className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-[#5C5B57]">Herramienta
                        <input value={addon.label} onChange={(e) => setToolAddons((items) => items.map((item) => item.id === addon.id ? { ...item, label: e.target.value } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs"/>
                      </label>
                      <label className="text-[11px] text-[#5C5B57]">Precio por activación (USD)
                        <input type="number" min={0} step="0.01" value={addon.priceUsd} onChange={(e) => setToolAddons((items) => items.map((item) => item.id === addon.id ? { ...item, priceUsd: Math.max(0, Number(e.target.value) || 0) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs"/>
                      </label>
                    </div>
                  ))}
                </section>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {subscriptionPlans.map((plan) => (
                  <div key={plan.id} className="rounded-lg border border-black/10 bg-[#FAF9F6] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <input value={plan.label} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, label: e.target.value } : item))} className="min-w-0 flex-1 rounded border border-black/15 bg-white px-2 py-2 text-xs font-semibold" aria-label="Nombre del plan" />
                      <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={plan.enabled} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, enabled: e.target.checked } : item))} />Activo</label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-[#5C5B57]">Precio mensual (USD)<input type="number" min={0.01} step="0.01" value={plan.priceUsd} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, priceUsd: Math.max(0.01, Number(e.target.value) || 0.01) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                      <label className="text-[11px] text-[#5C5B57]">Descuento anual (%)<input type="number" min={0} max={90} step="1" value={plan.annualDiscountPercent ?? (plan.id === 'trial-month' ? 0 : 20)} disabled={plan.id === 'trial-month'} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, annualDiscountPercent: Math.min(90, Math.max(0, Number(e.target.value) || 0)) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs disabled:opacity-50" /></label>
                    </div>
                    <label className="block text-[11px] text-[#5C5B57]">Descripción<textarea rows={2} value={plan.description || ''} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, description: e.target.value } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                    <label className="block text-[11px] text-[#5C5B57]">Beneficios (un beneficio por línea)<textarea rows={4} value={(plan.features || []).join('\n')} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, features: e.target.value.split('\n').map((value) => value.trim()).filter(Boolean).slice(0, 12) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                    <label className="block text-[11px] text-[#5C5B57]">Máximo de productos publicados en el catálogo
                      <input type="number" min={1} max={1000000} step={1} value={plan.maxCatalogProducts ?? 2147483647} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, maxCatalogProducts: Math.max(1, Math.min(1000000, Number.parseInt(e.target.value, 10) || 1)) } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" />
                    </label>
                    <div className="space-y-2 rounded border border-black/10 bg-white p-2">
                      <p className="text-[11px] font-semibold text-[#343A35]">Herramientas incluidas en este plan</p>
                      {([
                        ['store', 'Tienda y catálogo'],
                        ['pos', 'Sistema POS'],
                        ['accounting', 'Sistema contable'],
                        ['multiStore', 'Multitiendas'],
                        ['advanced', 'Todas las herramientas avanzadas'],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="flex items-center gap-2 text-[11px] text-[#5C5B57]">
                          <input type="checkbox" checked={plan.tools?.[key] ?? (plan.id === 'trial-month' ? key === 'store' : true)} onChange={(e) => setSubscriptionPlans((items) => items.map((item) => item.id === plan.id ? { ...item, tools: { store: item.tools?.store ?? true, pos: item.tools?.pos ?? false, accounting: item.tools?.accounting ?? false, multiStore: item.tools?.multiStore ?? false, advanced: item.tools?.advanced ?? false, [key]: e.target.checked } } : item))} />
                          {label}
                        </label>
                      ))}
                    </div>
                    <p className="text-[10px] text-[#5C5B57]">Nivel de acceso y límites asociados: {plan.plan}</p>
                    <p className="text-[10px] font-semibold text-[#1B5E3A]">{plan.id === 'trial-month' ? 'Un mes por $1' : 'Anual con descuento: $' + (plan.priceUsd * 12 * (1 - (plan.annualDiscountPercent ?? 20) / 100)).toFixed(2) + ' USD'}</p>
                  </div>
                ))}
              </div>
            </section>

            <button
              type="submit"
              disabled={savingPlans}
              className="min-h-[42px] px-5 py-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {savingPlans ? 'Guardando...' : 'Guardar configuración de planes'}
            </button>
          </form>
        )}


        {/* ADVERTISING PRICING TAB */}
        {tab === 'advertising' && (
          <form onSubmit={handleSavePlans} className="max-w-4xl space-y-5 rounded-xl border border-black/10 bg-white p-5 sm:p-6">
            <AdvertisingAdminManager />
            <div>
              <h2 className="text-base font-semibold">Tarifas de publicidad</h2>
              <p className="mt-1 text-xs text-[#5C5B57]">El administrador general puede modificar estos precios cuando lo necesite. Los nuevos importes se aplicarán a las nuevas solicitudes de anuncios; las campañas ya pagadas conservarán el precio contratado.</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <section className="space-y-3 rounded-xl border border-black/10 bg-[#FAF9F6] p-4">
                <h3 className="text-sm font-semibold">Banners dentro de cada categoría</h3>
                <p className="text-xs text-[#687168]">Restaurantes, farmacias, librerías, ferreterías y demás categorías.</p>
                {(['day', 'week', 'month'] as const).map((period) => (
                  <label key={period} className="block text-xs font-medium text-[#525B53]">{period === 'day' ? 'Por día (USD)' : period === 'week' ? 'Por semana (USD)' : 'Por mes (USD)'}
                    <input type="number" min="0" step="0.01" value={advertisingPricing.category[period]} onChange={(e) => setAdvertisingPricing((current) => ({ ...current, category: { ...current.category, [period]: Math.max(0, Number(e.target.value) || 0) } }))} className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm tabular-nums"/>
                  </label>
                ))}
              </section>
              <section className="space-y-3 rounded-xl border border-black/10 bg-[#FAF9F6] p-4">
                <h3 className="text-sm font-semibold">Banner de la página principal</h3>
                <p className="text-xs text-[#687168]">Publicidad general para comercios de todas las categorías.</p>
                {(['day', 'week', 'month'] as const).map((period) => (
                  <label key={period} className="block text-xs font-medium text-[#525B53]">{period === 'day' ? 'Por día (USD)' : period === 'week' ? 'Por semana (USD)' : 'Por mes (USD)'}
                    <input type="number" min="0" step="0.01" value={advertisingPricing.homepage[period]} onChange={(e) => setAdvertisingPricing((current) => ({ ...current, homepage: { ...current.homepage, [period]: Math.max(0, Number(e.target.value) || 0) } }))} className="mt-1 w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm tabular-nums"/>
                  </label>
                ))}
              </section>
            </div>
            <button type="submit" disabled={savingPlans} className="min-h-[42px] rounded-lg bg-[#1B5E3A] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">{savingPlans ? 'Guardando tarifas...' : 'Guardar tarifas de publicidad'}</button>
          </form>
        )}

        {/* PAYMENT METHODS TAB */}
        {tab === 'methods' && (
          <form onSubmit={handleSavePlans} className="p-5 sm:p-6 rounded-xl bg-white border border-black/10 space-y-5 max-w-3xl">
            <section className="space-y-4 border-t border-black/10 pt-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div><h2 className="text-sm font-semibold">Métodos y pasarelas de pago</h2><p className="text-xs text-[#5C5B57]">Agrega, edita y activa los métodos que se mostrarán al pagar suscripciones y solicitar la insignia azul. Marca en cada método si aplica a suscripciones, insignia azul o ambas.</p></div>
                <button type="button" onClick={() => setPaymentMethods((items) => [...items, { id: `payment-${Date.now()}`, name: 'Nuevo método', type: 'bank_transfer', details: '', instructions: '', checkoutUrl: '', enabled: true, subscriptions: true, verification: false }])} className="min-h-[36px] rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">+ Agregar método</button>
              </div>
              {paymentMethods.map((method) => (
                <article key={method.id} className="rounded-xl border border-black/10 bg-[#FAF9F6] p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input value={method.name} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, name: e.target.value } : item))} className="min-w-0 flex-1 rounded border border-black/15 bg-white px-3 py-2 text-sm font-semibold" aria-label="Nombre del método" />
                    <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={method.enabled} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, enabled: e.target.checked } : item))} />Disponible</label>
                    <button type="button" onClick={() => setPaymentMethods((items) => items.filter((item) => item.id !== method.id))} className="min-h-[34px] rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-700">Eliminar</button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="text-[11px] text-[#5C5B57]">Tipo<select value={method.type} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, type: e.target.value as PaymentMethodConfig['type'] } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs"><option value="bank_transfer">Transferencia bancaria</option><option value="digital_wallet">Billetera digital</option><option value="payment_link">Enlace de pago / checkout</option><option value="cryptocurrency">Criptomoneda</option></select></label>
                    {method.type === 'cryptocurrency' && <>
                    <label className="text-[11px] text-[#5C5B57]">Criptomoneda (ej. USDT, BTC, ETH)<input value={method.cryptoCurrency || ''} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, cryptoCurrency: e.target.value.toUpperCase() } : item))} placeholder="USDT" className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                    <label className="text-[11px] text-[#5C5B57]">Red / blockchain (ej. TRC20, ERC20, BEP20)<input value={method.cryptoNetwork || ''} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, cryptoNetwork: e.target.value } : item))} placeholder="TRC20" className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                    <label className="text-[11px] text-[#5C5B57] sm:col-span-2">Dirección de billetera / wallet<input value={method.walletAddress || ''} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, walletAddress: e.target.value.trim() } : item))} placeholder="Pega aquí la dirección pública para recibir pagos" className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                  </>}
                  <label className="text-[11px] text-[#5C5B57]">Cuenta, usuario o referencia pública<input value={method.details} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, details: e.target.value } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-2 py-2 text-xs" /></label>
                    <label className="text-[11px] text-[#5C5B57] sm:col-span-2">Instrucciones para el cliente<textarea rows={2} value={method.instructions} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, instructions: e.target.value } : item))} className="mt-1 w-full rounded border border-black/15 bg-white px-3 py-2 text-xs" /></label>
                    <label className="text-[11px] text-[#5C5B57] sm:col-span-2">URL pública de checkout (opcional)<input type="url" value={method.checkoutUrl} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, checkoutUrl: e.target.value } : item))} placeholder="https://" className="mt-1 w-full rounded border border-black/15 bg-white px-3 py-2 text-xs" /></label>
                  </div>
                  <div className="flex flex-wrap gap-4 text-xs"><label className="flex items-center gap-2"><input type="checkbox" checked={method.subscriptions} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, subscriptions: e.target.checked } : item))} />Suscripciones</label><label className="flex items-center gap-2"><input type="checkbox" checked={method.verification} onChange={(e) => setPaymentMethods((items) => items.map((item) => item.id === method.id ? { ...item, verification: e.target.checked } : item))} />Insignia azul</label></div>
                </article>
              ))}
              <p className="text-[11px] text-amber-800">Seguridad: esta configuración solo guarda datos públicos. No pegues claves secretas ni tokens de pasarelas aquí. Para cobros automáticos y confirmación directa se requiere conectar cada proveedor mediante funciones seguras del servidor.</p>
            </section>
            <button type="submit" disabled={savingPlans} className="min-h-[42px] px-5 py-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer">
              {savingPlans ? 'Guardando...' : 'Guardar métodos de pago'}
            </button>
          </form>
        )}

        {/* ACTIVITY LOGS TAB */}
        {tab === 'logs' && (
          <section className="p-5 rounded-xl bg-white border border-black/10 space-y-3">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#5C5B57]" />
              <h2 className="text-sm font-semibold">Registro de operaciones sensibles</h2>
            </div>

            {logs.length === 0 ? (
              <p className="text-xs text-[#5C5B57] py-4">No hay eventos registrados aún.</p>
            ) : (
              <ul className="divide-y divide-black/10 text-xs">
                {logs.map((log) => (
                  <li key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div>
                      <span className="font-mono-num font-semibold">{log.action}</span>
                      <span className="mx-2 text-[#5C5B57]">·</span>
                      <span>{log.details}</span>
                    </div>
                    <span className="text-[11px] text-[#5C5B57] shrink-0">
                      {log.actorEmail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {previewReceiptReq && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewReceiptReq(null)}
        >
          <div
            className="bg-white rounded-xl max-w-lg w-full overflow-hidden border border-black/10 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-black/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">
                  {previewReceiptReq.requestType === 'verification' ? 'Verificación · ' : previewReceiptReq.requestType === 'catalog_addon' || previewReceiptReq.requestType === 'tool_addon' ? 'Complemento · ' : 'Comprobante · '}{previewReceiptReq.storeName}
                </p>
                <p className="text-[11px] text-[#5C5B57] tabular-nums">
                  ${previewReceiptReq.amountUsd} USD · {previewReceiptReq.requestType === 'catalog_addon' || previewReceiptReq.requestType === 'tool_addon' ? 'pago único' : previewReceiptReq.durationMonths + ' meses'} · {previewReceiptReq.bankName} {previewReceiptReq.bankAccount}
                  {previewReceiptReq.referenceNumber ? ` · Ref: ${previewReceiptReq.referenceNumber}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceiptReq(null)}
                aria-label="Cerrar vista de comprobante"
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg hover:bg-neutral-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {feedback && (
              <div role="status" aria-live="polite" className="mx-4 mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-950">
                {feedback}
              </div>
            )}
            {previewReceiptReq.requestType === 'verification' && (
              <section className="p-4 border-b border-black/10 space-y-3">
                <div>
                  <p className="text-sm font-semibold">Documentos para verificar la tienda</p>
                  <p className="text-[11px] text-[#5C5B57]">Debes aprobar la identificación y el registro comercial antes de activar la insignia.</p>
                </div>
                {loadingVerificationDocuments ? <p className="text-xs">Cargando documentos…</p> : verificationDocuments.length === 0 ? <p className="text-xs text-red-700">No hay documentos adjuntos. No apruebes esta solicitud.</p> : verificationDocuments.map((doc) => (
                  <div key={doc.id} className="rounded-lg border border-black/10 bg-[#FAF9F6] p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold">{doc.documentType === 'identity' ? 'Identificación del propietario' : doc.documentType === 'business_registration' ? 'Registro comercial / RUC' : 'Documento adicional'}</p>
                      <span className="text-[10px] uppercase">{doc.status === 'approved' ? 'Aprobado' : doc.status === 'rejected' ? 'Rechazado' : 'Pendiente'}</span>
                    </div>
                    {doc.signedUrl ? <a href={doc.signedUrl} target="_blank" rel="noreferrer" className="text-xs text-sky-700 underline inline-flex items-center gap-1"><ExternalLink className="h-3 w-3" />Abrir documento privado</a> : <p className="text-[11px] text-red-700">No se pudo generar el enlace privado. Comprueba el acceso al archivo en Storage.</p>}
                    {doc.status === 'pending' && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={processingVerificationDocumentId !== null} onClick={() => handleVerificationDocumentStatus(doc.id, 'rejected')} className="rounded-lg border border-red-200 px-3 py-1.5 text-[11px] text-red-700 disabled:opacity-50">{processingVerificationDocumentId === doc.id ? 'Guardando…' : 'Rechazar documento'}</button>
                        <button type="button" disabled={processingVerificationDocumentId !== null} onClick={() => handleVerificationDocumentStatus(doc.id, 'approved')} className="rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] text-white disabled:opacity-50">{processingVerificationDocumentId === doc.id ? 'Guardando…' : 'Aprobar documento'}</button>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            )}
            <div className="p-4 bg-[#FAF9F6] flex items-center justify-center max-h-[65vh] overflow-auto">
              {previewReceiptReq.paymentMethodId === 'promoter-cash' ? (
                <div className="max-w-md rounded-xl border border-emerald-200 bg-white p-6 text-center space-y-2">
                  <CreditCard className="mx-auto h-10 w-10 text-emerald-700" />
                  <p className="text-sm font-bold text-emerald-900">Pago en efectivo declarado por el promotor</p>
                  <p className="text-xs leading-5 text-[#5C5B57]">Confirma la recepción real del efectivo antes de aprobar. La tienda permanecerá privada y sin membresía activa hasta que confirmes.</p>
                </div>
              ) : (
                <ResilientImage
                  src={previewReceiptReq.receiptImageUrl}
                  alt={`Comprobante de ${previewReceiptReq.storeName}`}
                  fallbackTitle="Comprobante de depósito"
                  className="max-h-[58vh] w-auto rounded-lg border border-black/10 object-contain"
                />
              )}
            </div>
            <div className="px-4 py-3 border-t border-black/10 flex items-center justify-end gap-2 bg-white">
              {previewReceiptReq.status === 'pending' && (
                <>
                  <button
                    type="button"
                    disabled={processingPaymentId === previewReceiptReq.id}
                    onClick={() => handleRejectPayment(previewReceiptReq)}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Rechazar
                  </button>
                  <button
                    type="button"
                    disabled={processingPaymentId === previewReceiptReq.id}
                    onClick={() => handleApprovePayment(previewReceiptReq)}
                    className="min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 cursor-pointer"
                  >
                    {processingPaymentId === previewReceiptReq.id ? 'Procesando aprobación…' : previewReceiptReq.requestType === 'verification' ? 'Confirmar pago recibido y aprobar insignia azul' : previewReceiptReq.requestType === 'catalog_addon' || previewReceiptReq.requestType === 'tool_addon' ? 'Confirmar pago y activar complemento' : previewReceiptReq.paymentMethodId === 'promoter-cash' ? 'Confirmar efectivo recibido y activar tienda' : 'Confirmar pago y activar tienda'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setPreviewReceiptReq(null)}
                className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
