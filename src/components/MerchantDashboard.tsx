import {
  ArrowLeft,
  Building2,
  BarChart3,
  BookOpen,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Eye,
  EyeOff,
  ImagePlus,
  Loader2,
  LogOut,
  MessageCircle,
  Megaphone,
  Package,
  Palette,
  Plus,
  QrCode,
  ShoppingBag,
  ShoppingCart,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_CATALOG_STATE } from '../data/defaultCatalog';
import {
  deleteCategoryRecord,
  deleteProductRecord,
  getPlatformSettings,
  getPlanLimits,
  getStoreBundle,
  getProductRecord,
  getStoreAgents,
  createStoreAgent,
  getStoreOrdersAndAnalytics,
  getUserPaymentRequests,
  getOrderPaymentProofUrl,
  incrementProfileStorage,
  makeId,
  PLAN_CATALOG,
  recordToCatalogProduct,
  saveCategoryRecord,
  saveStoreAndSettings,
  storeToCatalogConfig,
  submitStoreVerificationRequest,
  requestSubscriptionUpgrade,
  uploadStoreVerificationDocument,
  updateOrderStatusRecord,
  requestOberDelivery,
  updateOrderItemStatusRecord,
  updateOrderPaymentStatusRecord,
  issueAgentOrderActionToken,
  issueOwnerOrderActionToken,
  subscribeStoreOrders,
  subscribeStoreMembership,
  uploadValidatedImage,
  upsertProductRecord,
  updateStoreCategory,
  updateStoreLiveGps,
} from '../lib/catalogService';
import type {
  CatalogConfig,
  CatalogProduct,
  CategoryRecord,
  ConsultationRecord,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  PaymentRequestRecord,
  PlatformSettingsRecord,
  ProductRecord,
  StoreRecord,
  StoreWeeklyHours,
  StoreWeekday,
  StoreAgentRecord,
  StoreSettingsRecord,
  UserProfile,
} from '../types/catalog';
import {
  buildOrderTrackingUrl,
  buildSocialPreviewUrl,
  buildWhatsAppShareCatalogUrl,
  compressImageFile,
  formatPrice,
  getEffectivePublicUrl,
  getOrderStatusLabel,
  sanitizePhoneDigits,
  sanitizeCustomerPhoneDigits,
} from '../utils/catalogHelpers';
import { ResilientImage } from './ResilientImage';
import { StudioEditor, type StudioTab } from './StudioEditor';
import { StoreCheckoutSettings } from './StoreCheckoutSettings';

const STORE_WEEKDAYS: Array<{ key: StoreWeekday; label: string }> = [
  { key: 'monday', label: 'Lunes' },
  { key: 'tuesday', label: 'Martes' },
  { key: 'wednesday', label: 'Miércoles' },
  { key: 'thursday', label: 'Jueves' },
  { key: 'friday', label: 'Viernes' },
  { key: 'saturday', label: 'Sábado' },
  { key: 'sunday', label: 'Domingo' },
];

function getInitialWeeklyHours(store: StoreRecord | null | undefined): StoreWeeklyHours {
  if (store?.weeklyHours && typeof store.weeklyHours === 'object') return store.weeklyHours;
  const enabled = Boolean(store?.openingTime && store?.closingTime);
  return Object.fromEntries(STORE_WEEKDAYS.map(({ key }) => [key, {
    enabled,
    open: store?.openingTime?.slice(0, 5) || '',
    close: store?.closingTime?.slice(0, 5) || '',
  }])) as StoreWeeklyHours;
}

import { STORE_CATEGORIES } from '../data/storeCategories';
import { supabase } from '../lib/supabase';
import { StoreMembershipStatus } from './StoreMembershipStatus';
import { StoreCatalogAddons } from './StoreCatalogAddons';
import { AdvertisingCampaignManager } from './AdvertisingComponents';
import { AccountingDashboard } from './AccountingDashboard';
import { WhatsShopPOS } from './WhatsShopPOS';
import { StoreTeamRolesManager } from './StoreTeamRolesManager';
import { CategoryWorkspace } from './CategoryWorkspace';
import { BusinessBranchesManager } from './BusinessBranchesManager';
import { ActivePromotionBanner } from './ActivePromotionBanner';
import { RefreshScreenButton } from './RefreshScreenButton';

interface MerchantDashboardProps {
  profile: UserProfile;
  stores: StoreRecord[];
  initialSlug?: string;
  isAdmin: boolean;
  onRefreshStores: () => Promise<void>;
  onUpdateProfileLocal: (patch: Partial<UserProfile>) => void;
  onCreateNewStore: () => void;
  onSelectStoreSlug?: (slug: string) => void;
  onSignOut: () => Promise<void>;
  signOutLabel?: string;
  onNavigate: (path: string) => void;
  respectPlanEntitlements?: boolean;
}

type DashboardSection = 'overview' | 'orders' | 'agents' | 'checkout' | 'membership' | 'advertising' | 'accounting' | 'pos' | 'editor' | 'team' | 'branches';

export function MerchantDashboard({
  profile,
  stores,
  initialSlug,
  isAdmin,
  onRefreshStores,
  onUpdateProfileLocal,
  onCreateNewStore,
  onSelectStoreSlug,
  onSignOut,
  signOutLabel,
  onNavigate,
  respectPlanEntitlements = false,
}: MerchantDashboardProps) {
  const [selectedSlug, setSelectedSlug] = useState<string>(
    initialSlug || stores[0]?.slug || ''
  );
  const [membershipClock, setMembershipClock] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setMembershipClock(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);
  const [rolePermissions, setRolePermissions] = useState<Record<string, string[]>>({});
  const [storeModuleTools, setStoreModuleTools] = useState<Record<string, boolean> | null>(null);
  const [hasModularEntitlements, setHasModularEntitlements] = useState(false);
  const [moduleEntitlementsError, setModuleEntitlementsError] = useState(false);
  const canAccessModule = (module: string, action = 'view') => {
    const toolKey = module === 'branches' ? 'multiStore' : module === 'editor' ? 'store' : module === 'inventory' ? 'advanced' : module;
    // Plan-controlled modules must be explicitly granted by the active store plan.
    // This rule applies equally to owners and platform admins viewing a store;
    // role permissions must never override a plan restriction.
    if (['pos', 'accounting', 'multiStore', 'advanced', 'store'].includes(toolKey)) {
      return storeModuleTools?.[toolKey] === true;
    }
    // A tool explicitly disabled by the plan cannot be re-enabled by a role.
    if (Object.prototype.hasOwnProperty.call(storeModuleTools || {}, toolKey) &&
        storeModuleTools?.[toolKey] !== true) return false;
    return store?.ownerUid === profile.uid || (rolePermissions[module] || []).includes(action);
  };
  // Keep the verification checkout draft across mobile file-picker app switches
  // and browser tab restoration. Only storage paths/URLs and form choices are saved.
  const verificationDraftKey = `whatsshop:verification-draft:${profile.uid}`;
  const initialVerificationStoreSlug = initialSlug || stores[0]?.slug || '';
  const [savedVerificationDraft] = useState<{
    storeSlug?: string;
    months?: 1 | 12;
    paymentMethodId?: string;
    dialogOpen?: boolean;
    identityPath?: string;
    businessPath?: string;
    receiptUrl?: string;
    reference?: string;
  }>(() => {
    try {
      const raw = window.localStorage.getItem(verificationDraftKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const restoreVerificationDraft = savedVerificationDraft.storeSlug === initialVerificationStoreSlug;
  const dashboardSectionKey = `whatsshop:dashboard-section:${profile.uid}:${initialVerificationStoreSlug}`;
  const [section, setSection] = useState<DashboardSection>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('section') === 'membership') return 'membership';
    if (params.has('pedido') && params.has('accion')) return 'orders';
    try {
      const saved = window.sessionStorage.getItem(dashboardSectionKey);
      const allowed: DashboardSection[] = ['overview', 'orders', 'agents', 'checkout', 'membership', 'advertising', 'accounting', 'pos', 'editor', 'team', 'branches'];
      if (saved && allowed.includes(saved as DashboardSection)) return saved as DashboardSection;
    } catch {
      // Keep the dashboard usable when session storage is unavailable.
    }
    return 'overview';
  });
  useEffect(() => {
    try {
      window.sessionStorage.setItem(dashboardSectionKey, section);
    } catch {
      // Section persistence is an enhancement; the dashboard remains usable.
    }
  }, [dashboardSectionKey, section]);
  const [editorInitialTab, setEditorInitialTab] = useState<StudioTab>('products');
  // Edit from Inventory: the editor opens on one product and returns to the inventory.
  const [inventoryEditProductId, setInventoryEditProductId] = useState('');
  const [accountingEntry, setAccountingEntry] = useState<{ tab: 'overview' | 'inventory'; notice: string }>({ tab: 'overview', notice: '' });

  const [store, setStore] = useState<StoreRecord | null>(null);
  const isBasicPlan = store?.membershipPlanId === 'initial';
  const [settings, setSettings] = useState<StoreSettingsRecord | null>(null);
  const [config, setConfig] = useState<CatalogConfig | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [productRecords, setProductRecords] = useState<ProductRecord[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [agents, setAgents] = useState<StoreAgentRecord[]>([]);
  const [agentName, setAgentName] = useState('');
  const [agentWhatsapp, setAgentWhatsapp] = useState('');
  const [agentSlug, setAgentSlug] = useState('');
  const [agentSaving, setAgentSaving] = useState(false);
  const [agentMessage, setAgentMessage] = useState<string | null>(null);
  const [orderItems, setOrderItems] = useState<OrderItemRecord[]>([]);
  const [consultations, setConsultations] = useState<ConsultationRecord[]>([]);
  const [platformPlans, setPlatformPlans] = useState<PlatformSettingsRecord | null>(null);
  const [verificationPaymentMethodId, setVerificationPaymentMethodId] = useState(() => restoreVerificationDraft ? savedVerificationDraft.paymentMethodId || '' : '');
  // Platform payment methods arrive asynchronously. Select a valid verification
  // method as soon as settings load so the controlled select never stays empty
  // (which previously disabled submission for owners with no saved draft).
  useEffect(() => {
    const enabledMethods = (platformPlans?.paymentMethods || []).filter((method) => method.enabled && method.verification);
    if (!enabledMethods.length) {
      if (verificationPaymentMethodId) setVerificationPaymentMethodId('');
      return;
    }
    if (!enabledMethods.some((method) => method.id === verificationPaymentMethodId)) {
      setVerificationPaymentMethodId(enabledMethods[0].id);
    }
  }, [platformPlans?.paymentMethods, verificationPaymentMethodId]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [selectedSubscriptionOptionId, setSelectedSubscriptionOptionId] = useState('initial');
  const [subscriptionBillingCycle, setSubscriptionBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [subscriptionPaymentMethodId, setSubscriptionPaymentMethodId] = useState('');
  const [subscriptionReceiptUrl, setSubscriptionReceiptUrl] = useState('');
  const [subscriptionReference, setSubscriptionReference] = useState('');
  const [subscriptionBusy, setSubscriptionBusy] = useState(false);
  const [uploadingSubscriptionReceipt, setUploadingSubscriptionReceipt] = useState(false);
    const [subscriptionMessage, setSubscriptionMessage] = useState<string | null>(null);
  const [membershipPaymentQuote, setMembershipPaymentQuote] = useState<{plan_id:string;duration_months:number;membership_base_usd:number;branch_base_usd:number;base_amount_usd:number;membership_promotion_discount_usd:number;branch_promotion_discount_usd:number;promotion_discount_usd:number;membership_promotion_name:string|null;membership_promotion_ends_at:string|null;branch_promotion_name:string|null;branch_promotion_ends_at:string|null;annual_discount_percent:number;branch_annual_discount_percent:number;branch_count:number;additional_branches:number;total_usd:number}|null>(null);
  const [publicMembershipPromotions, setPublicMembershipPromotions] = useState<Array<{plan_id:string;promotion_details?:Array<{name:string;discount_type:string;discount_value:number;annual_only:boolean;ends_at:string|null;minimum_branches:number;minimum_memberships:number}>}>>([]);
  const subscriptionReceiptInputRef = useRef<HTMLInputElement>(null);
  const [annualIdentityPath, setAnnualIdentityPath] = useState('');
  const [annualBusinessPath, setAnnualBusinessPath] = useState('');
  const [uploadingAnnualDocument, setUploadingAnnualDocument] = useState<'identity' | 'business' | null>(null);
  useEffect(() => {
    let active = true;
    void supabase.rpc('get_public_membership_pricing').then(({data,error}) => { if (active && !error && Array.isArray(data)) setPublicMembershipPromotions(data as any); });
    setMembershipPaymentQuote(null);
    if (!store || !selectedSubscriptionOptionId) return () => { active = false; };
    supabase.rpc('get_membership_payment_quote', { p_store_id: store.id, p_subscription_plan_id: selectedSubscriptionOptionId, p_duration_months: subscriptionBillingCycle === 'annual' ? 12 : 1 })
      .then(({ data, error }) => { if (!active) return; setMembershipPaymentQuote(error || !data ? null : data as any); });
    return () => { active = false; };
  }, [store?.id, selectedSubscriptionOptionId, subscriptionBillingCycle]);

  const handleUploadAnnualDocument = async (event: ChangeEvent<HTMLInputElement>, documentType: 'identity' | 'business') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingAnnualDocument(documentType);
    setSubscriptionMessage(null);
    try {
      const path = await uploadStoreVerificationDocument(file);
      if (documentType === 'identity') setAnnualIdentityPath(path);
      else setAnnualBusinessPath(path);
      setSubscriptionMessage(documentType === 'identity' ? 'Identificación cargada correctamente.' : 'Registro comercial cargado correctamente.');
    } catch (cause) {
      setSubscriptionMessage(cause instanceof Error ? cause.message : 'No se pudo cargar el documento.');
    } finally { setUploadingAnnualDocument(null); }
  };
  const [submittingResubmit, setSubmittingResubmit] = useState(false);
  const [resubmitMessage, setResubmitMessage] = useState<string | null>(null);
  const [verificationMonths, setVerificationMonths] = useState<1 | 12>(() => restoreVerificationDraft ? savedVerificationDraft.months || 12 : 12);
  const [verificationDialogOpen, setVerificationDialogOpen] = useState(() => restoreVerificationDraft ? Boolean(savedVerificationDraft.dialogOpen) : false);
  const [resubmitReceiptUrl, setResubmitReceiptUrl] = useState(() => restoreVerificationDraft ? savedVerificationDraft.receiptUrl || '' : '');
  const [resubmitReference, setResubmitReference] = useState(() => restoreVerificationDraft ? savedVerificationDraft.reference || '' : '');
  const [uploadingResubmit, setUploadingResubmit] = useState(false);
  const [identityDocumentPath, setIdentityDocumentPath] = useState(() => restoreVerificationDraft ? savedVerificationDraft.identityPath || '' : '');
  const [businessDocumentPath, setBusinessDocumentPath] = useState(() => restoreVerificationDraft ? savedVerificationDraft.businessPath || '' : '');
  const [uploadingVerificationDocument, setUploadingVerificationDocument] = useState<'identity' | 'business' | null>(null);
  const identityFileInputRef = useRef<HTMLInputElement>(null);
  const businessFileInputRef = useRef<HTMLInputElement>(null);
  const receiptFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);

  const [loading, setLoading] = useState(true);
  const [storeGpsStatus, setStoreGpsStatus] = useState('GPS inactivo');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedTrackingId, setCopiedTrackingId] = useState<string | null>(null);
  const [shippingNotes, setShippingNotes] = useState<Record<string, string>>({});
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [updatingOrderItemId, setUpdatingOrderItemId] = useState<string | null>(null);
  const [statusReadyToSend, setStatusReadyToSend] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [savingStoreCategory, setSavingStoreCategory] = useState(false);
  const [storeCategoryMessage, setStoreCategoryMessage] = useState<string | null>(null);
  const [weeklyHours, setWeeklyHours] = useState<StoreWeeklyHours>(() => getInitialWeeklyHours(null));
  const [savingHours, setSavingHours] = useState(false);
  const [hoursMessage, setHoursMessage] = useState<string | null>(null);

  useEffect(() => {
    setWeeklyHours(getInitialWeeklyHours(store));
    setHoursMessage(null);
  }, [store?.id, store?.openingTime, store?.closingTime, store?.weeklyHours]);

  const handleSaveStoreHours = async () => {
    if (!store || savingHours) return;
    for (const { key, label } of STORE_WEEKDAYS) {
      const day = weeklyHours[key];
      if (!day?.enabled) continue;
      if (!day.open || !day.close) {
        setHoursMessage(`Completa la apertura y el cierre de ${label}, o desactiva ese día.`);
        return;
      }
      if (day.open === day.close) {
        setHoursMessage(`La apertura y el cierre de ${label} no pueden ser iguales.`);
        return;
      }
    }
    setSavingHours(true);
    setHoursMessage(null);
    try {
      const timezone = store.storeTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Managua';
      const firstOpenDay = STORE_WEEKDAYS.map(({ key }) => weeklyHours[key]).find((day) => day?.enabled && day.open && day.close);
      const { data, error: updateError } = await supabase.from('stores').update({
        weekly_hours: weeklyHours,
        opening_time: firstOpenDay?.open || null,
        closing_time: firstOpenDay?.close || null,
        store_timezone: timezone,
      }).eq('id', store.id).select('id').maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error('No se guardó el horario. Verifica que tengas permiso para administrar esta tienda.');
      setStore((current) => current ? { ...current, weeklyHours, openingTime: firstOpenDay?.open || null, closingTime: firstOpenDay?.close || null, storeTimezone: timezone } : current);
      setHoursMessage('Horario semanal guardado. La tienda mostrará Abierto o Cerrado según el día y la hora configurados.');
    } catch (cause) {
      setHoursMessage(cause instanceof Error ? cause.message : 'No se pudo guardar el horario.');
    } finally { setSavingHours(false); }
  };

  const handleStoreCategoryChange = async (nextCategory: string) => {
    if (!store || nextCategory === (store.storeCategory || 'tienda') || savingStoreCategory) return;
    setSavingStoreCategory(true);
    setStoreCategoryMessage(null);
    try {
      await updateStoreCategory(store, nextCategory);
      setStore((current) => current ? { ...current, storeCategory: nextCategory } : current);
      setStoreCategoryMessage('Categoría actualizada. El escaparate y las apps recibirán el cambio automáticamente.');
    } catch (cause) {
      setStoreCategoryMessage(cause instanceof Error ? cause.message : 'No se pudo cambiar la categoría.');
    } finally {
      setSavingStoreCategory(false);
    }
  };

  const saveTimerRef = useRef<number | null>(null);

  // Persist synchronously before opening the native mobile file picker. Some
  // Android/iOS browsers suspend or remount the page while the picker is open.
  const persistVerificationDraft = (
    dialogOpen = verificationDialogOpen,
    overrides: Partial<{
      identityPath: string;
      businessPath: string;
      receiptUrl: string;
      reference: string;
      months: 1 | 12;
      paymentMethodId: string;
    }> = {}
  ) => {
    try {
      window.localStorage.setItem(verificationDraftKey, JSON.stringify({
        storeSlug: selectedSlug,
        months: verificationMonths,
        paymentMethodId: verificationPaymentMethodId,
        dialogOpen,
        identityPath: identityDocumentPath,
        businessPath: businessDocumentPath,
        receiptUrl: resubmitReceiptUrl,
        reference: resubmitReference,
        ...overrides,
      }));
    } catch {
      // Keep the current form usable if browser storage is unavailable.
    }
  };

  useEffect(() => {
    const hasDraft = verificationDialogOpen || identityDocumentPath || businessDocumentPath || resubmitReceiptUrl || resubmitReference;
    try {
      if (!hasDraft) {
        window.localStorage.removeItem(verificationDraftKey);
        return;
      }
      window.localStorage.setItem(verificationDraftKey, JSON.stringify({
        storeSlug: selectedSlug,
        months: verificationMonths,
        paymentMethodId: verificationPaymentMethodId,
        dialogOpen: verificationDialogOpen,
        identityPath: identityDocumentPath,
        businessPath: businessDocumentPath,
        receiptUrl: resubmitReceiptUrl,
        reference: resubmitReference,
      }));
    } catch {
      // Storage may be disabled or full; the current form still remains usable.
    }
  }, [verificationDraftKey, selectedSlug, verificationMonths, verificationPaymentMethodId, verificationDialogOpen, identityDocumentPath, businessDocumentPath, resubmitReceiptUrl, resubmitReference]);

  useEffect(() => {
    if (initialSlug && stores.some((s) => s.slug === initialSlug)) {
      setSelectedSlug(initialSlug);
    } else if (!selectedSlug && stores.length > 0) {
      setSelectedSlug(stores[0].slug);
    }
  }, [initialSlug, stores, selectedSlug]);

  const loadStoreData = useCallback(
    async (slug: string) => {
      if (!slug) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      setStoreModuleTools(null);
      setHasModularEntitlements(false);
      setModuleEntitlementsError(false);
      try {
        const [bundle, analytics, agentRows, plans, payments] = await Promise.all([
          getStoreBundle(slug, false),
          getStoreOrdersAndAnalytics(slug, profile.uid, isAdmin),
          getStoreAgents(slug).catch(() => []),
          getPlatformSettings(),
          getUserPaymentRequests(profile.uid, slug).catch(() => []),
        ]);

        if (!bundle) {
          setError('No se pudo cargar este catálogo.');
          return;
        }

        setStore(bundle.store);
        const { data: moduleEntitlements, error: moduleEntitlementsError } = await supabase.rpc('get_store_module_entitlements', { p_store_id: bundle.store.id });
        if (!moduleEntitlementsError && moduleEntitlements?.tools) {
          setStoreModuleTools(moduleEntitlements.tools as Record<string, boolean>);
          setHasModularEntitlements(Boolean(moduleEntitlements.is_modular));
          setModuleEntitlementsError(false);
        } else {
          // A failed entitlement lookup must not grant paid modules. Existing
          // stores remain grandfathered because the RPC returns all tools for
          // stores without a modular-entitlement row.
          setStoreModuleTools(null);
          setHasModularEntitlements(false);
          setModuleEntitlementsError(true);
        }
        if (isAdmin || bundle.store.ownerUid === profile.uid) {
          setRolePermissions({ accounting: ['view','create','edit','delete'], sales: ['view','create','edit','delete'], inventory: ['view','create','edit','delete'], settings: ['view','create','edit','delete'] });
        } else {
          const { data: assignment, error: assignmentError } = await supabase
            .from('store_user_role_assignments')
            .select('store_access_roles(permissions,is_active)')
            .eq('store_id', bundle.store.id)
            .eq('user_id', profile.uid)
            .eq('is_active', true)
            .maybeSingle();
          if (assignmentError) throw new Error(assignmentError.message);
          const linkedRole = assignment?.store_access_roles as { permissions?: Record<string, string[]>; is_active?: boolean } | null;
          setRolePermissions(linkedRole?.is_active ? linkedRole.permissions || {} : {});
        }
        setSettings(bundle.settings);
        setConfig(storeToCatalogConfig(bundle.store, bundle.settings));
        setCategories(bundle.categories);
        setProductRecords(bundle.products);
        setAgents(agentRows);
        setOrders(
          analytics.orders.sort((a, b) => String(b.id).localeCompare(String(a.id)))
        );
        setOrderItems(analytics.orderItems);
        setConsultations(analytics.consultations);
        setPlatformPlans(plans);
        const planOrder = ['free', 'pro', 'business', 'enterprise'];
        const availableSubscriptionOptions = (plans.subscriptionPlans || []).filter((option) => option.enabled && option.id !== 'trial-month' && planOrder.indexOf(option.plan) >= planOrder.indexOf(bundle.store.plan));
        setSelectedSubscriptionOptionId((current) => availableSubscriptionOptions.some((option) => option.id === current) ? current : (availableSubscriptionOptions[0]?.id || ''));
        const availableSubscriptionMethods = (plans.paymentMethods || []).filter((method) => method.enabled && method.subscriptions);
        setSubscriptionPaymentMethodId((current) => availableSubscriptionMethods.some((method) => method.id === current) ? current : (availableSubscriptionMethods[0]?.id || ''));
        const availableVerificationMethods = (plans.paymentMethods || []).filter((method) => method.enabled && method.verification);
        setVerificationPaymentMethodId((current) => availableVerificationMethods.some((method) => method.id === current) ? current : (availableVerificationMethods[0]?.id || ''));
        setPaymentRequests(payments);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Error al cargar el panel de tienda.'
        );
      } finally {
        setLoading(false);
      }
    },
    [profile.uid, isAdmin]
  );

  useEffect(() => {
    loadStoreData(selectedSlug);
  }, [selectedSlug, loadStoreData]);

  // While a store is published (online), keep its pickup GPS flowing to
  // WhatsShop. A heartbeat refreshes the timestamp even when the device is
  // stationary; the delivery functions reject locations after the heartbeat
  // expires, so a closed dashboard cannot leave a stale pickup point usable.
  useEffect(() => {
    if (!store?.id) return;
    if (store.status !== 'active' || !store.published) {
      setStoreGpsStatus('GPS detenido: el comercio está fuera de línea.');
      return;
    }
    if (store.ownerUid !== profile.uid) {
      setStoreGpsStatus('El GPS en vivo lo transmite el propietario del comercio.');
      return;
    }
    if (!navigator.geolocation) {
      setStoreGpsStatus('Este dispositivo no ofrece GPS en el navegador.');
      return;
    }

    let disposed = false;
    let persisting = false;
    let reverseLookupStarted = false;
    let resolvedCity = store.city?.trim() || '';
    let resolvedRegion = store.region?.trim() || '';
    let lastSavedAt = 0;
    let lastLatitude: number | null = null;
    let lastLongitude: number | null = null;
    let watchId: number | null = null;
    let heartbeatId: number | null = null;

    const persistPosition = async (position: GeolocationPosition, force = false) => {
      if (disposed || persisting) return;
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      const now = Date.now();
      const movedMeters = lastLatitude == null || lastLongitude == null
        ? Number.POSITIVE_INFINITY
        : Math.hypot(
            (latitude - lastLatitude) * 111320,
            (longitude - lastLongitude) * 111320 * Math.cos(latitude * Math.PI / 180)
          );
      if (!force && now - lastSavedAt < 20000 && movedMeters < 25) return;

      persisting = true;
      try {
        if (!resolvedCity && !reverseLookupStarted) {
          reverseLookupStarted = true;
          try {
            const response = await fetch(
              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=10&addressdetails=1`,
              { headers: { Accept: 'application/json' } }
            );
            if (response.ok) {
              const result = await response.json();
              const address = result.address || {};
              resolvedCity = address.city || address.town || address.village || address.municipality || address.county || '';
              resolvedRegion = address.state || address.county || '';
            }
          } catch {
            // Coordinates are still saved; a city can be completed later.
          }
        }

        await updateStoreLiveGps(store, {
          latitude,
          longitude,
          city: resolvedCity,
          region: resolvedRegion,
        });
        if (disposed) return;
        lastSavedAt = Date.now();
        lastLatitude = latitude;
        lastLongitude = longitude;
        setStoreGpsStatus(
          `GPS transmitiendo en vivo · precisión ±${Math.round(position.coords.accuracy)} m`
        );
      } catch (cause) {
        if (!disposed) {
          setStoreGpsStatus(cause instanceof Error
            ? `No se pudo transmitir el GPS: ${cause.message}`
            : 'No se pudo transmitir el GPS del comercio.');
        }
      } finally {
        persisting = false;
      }
    };

    const onPositionError = (error: GeolocationPositionError) => {
      if (disposed) return;
      setStoreGpsStatus(error.code === error.PERMISSION_DENIED
        ? 'GPS sin permiso. Autoriza la ubicación en el navegador para recibir pedidos de Ober.'
        : 'Esperando señal GPS del dispositivo…');
    };

    setStoreGpsStatus('Activando ubicación automática del comercio…');

    // Ask for the first fresh fix immediately, then keep a watch running.
    // This avoids waiting for the browser's first watchPosition callback on
    // Android devices that delay delivery until the next location movement.
    const requestFreshPosition = (maximumAge = 5000) => {
      if (disposed || document.visibilityState === 'hidden') return;
      navigator.geolocation.getCurrentPosition(
        (position) => { void persistPosition(position, true); },
        onPositionError,
        { enableHighAccuracy: true, maximumAge, timeout: 20000 }
      );
    };

    requestFreshPosition(0);
    watchId = navigator.geolocation.watchPosition(
      (position) => { void persistPosition(position); },
      onPositionError,
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );

    // Refresh the heartbeat while stationary. Browsers may throttle this when
    // backgrounded; the app reacquires a fresh fix as soon as it resumes.
    heartbeatId = window.setInterval(() => requestFreshPosition(10000), 25000);

    const onResume = () => {
      if (document.visibilityState === 'visible') requestFreshPosition(0);
    };
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    window.addEventListener('pageshow', onResume);

    return () => {
      disposed = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (heartbeatId !== null) window.clearInterval(heartbeatId);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
      window.removeEventListener('pageshow', onResume);
    };
  }, [
    store?.id,
    store?.status,
    store?.published,
    store?.ownerUid,
    store?.city,
    store?.region,
    store?.storeCountryCode,
    store?.countryCode,
    profile.uid,
  ]);

  useEffect(() => {
    let active = true;
    const channel = supabase.channel('merchant-live-platform-plans')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings', filter: 'id=eq.plans' }, () => {
        void getPlatformSettings().then((next) => { if (active) setPlatformPlans(next); }).catch(() => undefined);
      })
      .subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, []);

  // Keep the merchant order list synchronized across tabs/devices without reload.
  useEffect(() => {
    if (!store?.id) return;
    return subscribeStoreOrders(store.id, profile.uid, (analytics) => {
      setOrders(analytics.orders.sort((a, b) => String(b.id).localeCompare(String(a.id))));
      setOrderItems(analytics.orderItems);
      setConsultations(analytics.consultations);
    }, isAdmin);
  }, [store?.id, profile.uid, isAdmin]);

  // Refresh only the records affected by membership events. Reloading the entire
  // dashboard here set loading=true and unmounted the editor during cosmetic saves.
  useEffect(() => {
    if (!store?.id || !store.slug) return;
    const activeStoreId = store.id;
    const activeSlug = store.slug;
    return subscribeStoreMembership(activeStoreId, (source) => {
      if (source === 'store') {
        void getStoreBundle(activeSlug, false).then(async (bundle) => {
          if (!bundle || bundle.store.id !== activeStoreId) return;
          setStore((current) => current?.id === activeStoreId ? { ...current, ...bundle.store } : current);
          const { data: entitlements, error: entitlementError } = await supabase.rpc('get_store_module_entitlements', { p_store_id: activeStoreId });
          if (entitlementError || !entitlements?.tools) {
            setStoreModuleTools(null);
            setModuleEntitlementsError(true);
            return;
          }
          setStoreModuleTools(entitlements.tools as Record<string, boolean>);
          setHasModularEntitlements(Boolean(entitlements.is_modular));
          setModuleEntitlementsError(false);
        }).catch(() => {
          setStoreModuleTools(null);
          setModuleEntitlementsError(true);
        });
        return;
      }
      void getUserPaymentRequests(profile.uid, activeSlug)
        .then(setPaymentRequests)
        .catch(() => undefined);
    });
  }, [store?.id, store?.slug, profile.uid]);

  const activeOrderCount = useMemo(
    () => orders.filter((order) => order.status !== 'completed' && order.status !== 'cancelled').length,
    [orders]
  );

  const [quickOrderAction, setQuickOrderAction] = useState<{ orderId: string; status: OrderStatus } | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get('pedido') || '';
    const status = params.get('accion') as OrderStatus | null;
    const allowed: OrderStatus[] = ['confirmed', 'preparing', 'shipped', 'completed', 'cancelled'];
    return orderId && status && allowed.includes(status) ? { orderId, status } : null;
  });

  // Consume a WhatsApp quick-action URL once. Keep the action in component state
  // for this visit, but remove its query parameters so reopening the app/dashboard
  // does not resurrect the same status card from browser/PWA history.
  useEffect(() => {
    if (!quickOrderAction) return;
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('accion');
    cleanUrl.searchParams.delete('pedido');
    window.history.replaceState({}, '', cleanUrl.toString());
  }, [quickOrderAction]);

  const catalogProducts = useMemo(
    () => productRecords.map(recordToCatalogProduct),
    [productRecords]
  );

  const planLimits = useMemo(
    () =>
      getPlanLimits(
        store?.plan || profile.plan,
        platformPlans || undefined
      ),
    [store?.plan, profile.plan, platformPlans]
  );

  const membershipExpiresAt = store?.subscriptionExpiresAt ? new Date(store.subscriptionExpiresAt).getTime() : null;
  const membershipMillisecondsLeft = membershipExpiresAt === null ? null : membershipExpiresAt - membershipClock;
  const membershipDaysLeft = membershipMillisecondsLeft === null ? null : Math.ceil(membershipMillisecondsLeft / 86400000);
  const membershipExpired = !isAdmin && membershipMillisecondsLeft !== null && membershipMillisecondsLeft <= 0;
  const membershipWarning = !isAdmin && membershipDaysLeft !== null && membershipDaysLeft > 0 && membershipDaysLeft <= 7;

  const mostConsultedProducts = useMemo(() => {
    const map = new Map<
      string,
      { productId: string; name: string; views: number; whatsappClicks: number; orderedQty: number }
    >();

    for (const p of catalogProducts) {
      map.set(p.id, {
        productId: p.id,
        name: p.name,
        views: 0,
        whatsappClicks: 0,
        orderedQty: 0,
      });
    }

    for (const c of consultations) {
      const current = map.get(c.productId) || {
        productId: c.productId,
        name: c.productName,
        views: 0,
        whatsappClicks: 0,
        orderedQty: 0,
      };
      if (c.source === 'whatsapp') current.whatsappClicks += 1;
      else current.views += 1;
      map.set(c.productId, current);
    }

    for (const item of orderItems) {
      const current = map.get(item.productId) || {
        productId: item.productId,
        name: item.productName,
        views: 0,
        whatsappClicks: 0,
        orderedQty: 0,
      };
      current.orderedQty += item.quantity;
      map.set(item.productId, current);
    }

    return Array.from(map.values())
      .map((entry) => ({
        ...entry,
        score: entry.views + entry.whatsappClicks * 2 + entry.orderedQty * 3,
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [catalogProducts, consultations, orderItems]);

  const schedulePersistConfig = useCallback(
    (nextConfig: CatalogConfig, nextPublished: boolean) => {
      if (!store) return;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      setSaveStatus('saving');
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          await saveStoreAndSettings(
            store,
            nextConfig,
            nextPublished,
            categories,
            productRecords,
            true
          );
          // Cosmetic editor changes must not replace the selected store object.
          // Replacing it here caused unnecessary dashboard subscriptions/rerenders
          // while the editor was still active.
          setSaveStatus('saved');
        } catch {
          setSaveStatus('error');
        }
      }, 400);
    },
    [store, categories, productRecords]
  );

  const handleUpdateConfig = useCallback(
    (patch: Partial<CatalogConfig>) => {
      if (!config || !store) return;
      const nextConfig = { ...config, ...patch };
      setConfig(nextConfig);
      schedulePersistConfig(nextConfig, store.published);
    },
    [config, store, schedulePersistConfig]
  );

  const handleExitStudio = async () => {
    if (!store || !config) {
      setSection('overview');
      return;
    }
    // Flush any pending autosave before unmounting the editor so the last
    // change is not lost when an admin exits immediately after editing.
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      setSaveStatus('saving');
      try {
        await saveStoreAndSettings(
          store,
          config,
          store.published,
          categories,
          productRecords,
          true
        );
        setSaveStatus('saved');
        setSection('overview');
      } catch {
        setSaveStatus('error');
      }
      return;
    }
    setSection('overview');
  };

  const handleEditProductFromInventory = async (productId: string) => {
    if (!store) throw new Error('La tienda no está disponible.');
    // Inventory edits (price, stock, SKU) are saved outside this screen: read the stored product first.
    const fresh = await getProductRecord(store, productId);
    if (!fresh) throw new Error('Este producto ya no existe en el inventario de esta tienda.');
    setProductRecords((current) => current.some((item) => item.id === fresh.id)
      ? current.map((item) => item.id === fresh.id ? fresh : item)
      : [fresh, ...current]);
    setInventoryEditProductId(productId);
    setEditorInitialTab('products');
    setSection('editor');
  };

  const returnToInventory = (notice = '') => {
    setInventoryEditProductId('');
    setAccountingEntry({ tab: 'inventory', notice });
    setSection('accounting');
  };

  const handleTogglePublish = async () => {
    if (!store || !config || store.status !== 'active') return;
    const nextPublished = !store.published;
    setSaveStatus('saving');
    try {
      await saveStoreAndSettings(
        store,
        config,
        nextPublished,
        categories,
        productRecords
      );
      setStore({ ...store, published: nextPublished });
      setSaveStatus('saved');
      await onRefreshStores();
    } catch {
      setSaveStatus('error');
    }
  };

  const handleUploadVerificationDocument = async (e: ChangeEvent<HTMLInputElement>, kind: 'identity' | 'business') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setResubmitMessage(null);
    setUploadingVerificationDocument(kind);
    try {
      // Camera photos can be very large on modern phones. Optimize images
      // before upload while preserving PDF documents exactly as selected.
      const isPdf = file.type.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name);
      let uploadFile = file;
      if (!isPdf) {
        const compressedDataUrl = await compressImageFile(file, 1800);
        const compressedBlob = await (await fetch(compressedDataUrl)).blob();
        uploadFile = new File(
          [compressedBlob],
          file.name.replace(/\.[^.]+$/, '') + '.jpg',
          { type: 'image/jpeg', lastModified: Date.now() }
        );
      }
      const path = await uploadStoreVerificationDocument(uploadFile);
      if (kind === 'identity') {
        setIdentityDocumentPath(path);
        persistVerificationDraft(true, { identityPath: path });
      } else {
        setBusinessDocumentPath(path);
        persistVerificationDraft(true, { businessPath: path });
      }
      setResubmitMessage(kind === 'identity' ? 'Identificación cargada correctamente.' : 'Registro comercial cargado correctamente.');
    } catch (err) {
      setResubmitMessage(err instanceof Error ? err.message : 'No se pudo subir el documento.');
    } finally {
      setUploadingVerificationDocument(null);
    }
  };

  const handleUploadResubmitReceipt = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setResubmitMessage(null);
    setUploadingResubmit(true);
    try {
      const compressed = await compressImageFile(file, 1200);
      const uploaded = await uploadValidatedImage(
        compressed,
        profile.storageUsedBytes,
        Math.max(20, planLimits.maxStorageMb)
      );
      setResubmitReceiptUrl(uploaded.url);
      persistVerificationDraft(true, { receiptUrl: uploaded.url });
      handleStorageAdded(uploaded.bytes);
      setResubmitMessage('Comprobante cargado correctamente.');
    } catch (err) {
      setResubmitMessage(err instanceof Error ? err.message : 'No se pudo subir el comprobante.');
    } finally {
      setUploadingResubmit(false);
    }
  };


  const handleUploadSubscriptionReceipt = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || !store) return;
    setSubscriptionMessage(null); setUploadingSubscriptionReceipt(true);
    try {
      if (!file.type.startsWith('image/')) throw new Error('Adjunta un comprobante JPG, PNG o WebP.');
      const compressed = await compressImageFile(file, 1400);
      const uploaded = await uploadValidatedImage(compressed, profile.storageUsedBytes, Math.max(20, planLimits.maxStorageMb), 'subscription_receipt');
      setSubscriptionReceiptUrl(uploaded.url); handleStorageAdded(uploaded.bytes);
      setSubscriptionMessage('Comprobante cargado correctamente.');
    } catch (err) { setSubscriptionMessage(err instanceof Error ? err.message : 'No se pudo cargar el comprobante.'); }
    finally { setUploadingSubscriptionReceipt(false); }
  };
  const handleSubmitSubscriptionUpgrade = async () => {
    if (!store || !platformPlans) return;
    const option = (platformPlans.subscriptionPlans || []).find((item) => item.id === selectedSubscriptionOptionId && item.enabled);
    const method = (platformPlans.paymentMethods || []).find((item) => item.id === subscriptionPaymentMethodId && item.enabled && item.subscriptions);
    const annual = subscriptionBillingCycle === 'annual';
    if (!option || !method || !subscriptionReceiptUrl) { setSubscriptionMessage('Selecciona un plan, un método de pago y adjunta el comprobante.'); return; }
    if (annual && (!annualIdentityPath || !annualBusinessPath)) { setSubscriptionMessage('Para la membresía anual debes adjuntar la cédula y el RUC o registro comercial.'); return; }
    if (uploadingAnnualDocument) { setSubscriptionMessage('Espera a que terminen de cargarse los documentos.'); return; }
    setSubscriptionBusy(true); setSubscriptionMessage(null);
    try {
      const created = await requestSubscriptionUpgrade(profile, store, option, subscriptionReceiptUrl, subscriptionReference, method, annual, annual ? [
        { documentType: 'identity', storagePath: annualIdentityPath },
        { documentType: 'business_registration', storagePath: annualBusinessPath },
      ] : undefined);
      setPaymentRequests((current) => [created, ...current]);
      setSubscriptionMessage(annual ? 'Solicitud anual enviada con identificación, registro comercial y comprobante. El check azul se activará cuando el pago y ambos documentos sean aprobados.' : 'Solicitud mensual enviada para aprobación. El plan mensual no incluye check azul.');
      setSubscriptionReceiptUrl(''); setSubscriptionReference('');
      setAnnualIdentityPath(''); setAnnualBusinessPath('');
      await onRefreshStores();
    } catch (err) { setSubscriptionMessage(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.'); }
    finally { setSubscriptionBusy(false); }
  };

  const handleSubmitResubmittedPayment = async () => {
    if (!store) return;
    const enabledVerificationMethods = (platformPlans?.paymentMethods || []).filter((method) => method.enabled && method.verification);
    const verificationMethod = enabledVerificationMethods.find((method) => method.id === verificationPaymentMethodId) || enabledVerificationMethods[0];
    if (!verificationMethod) {
      setResubmitMessage('Selecciona un método de pago habilitado para la verificación azul. Si no aparece ninguno, contacta al administrador.');
      return;
    }
    if (!identityDocumentPath || !businessDocumentPath || !resubmitReceiptUrl) {
      setResubmitMessage('Adjunta la identificación, el registro comercial y el comprobante de pago antes de enviar.');
      return;
    }
    if (uploadingVerificationDocument || uploadingResubmit) {
      setResubmitMessage('Espera a que terminen de cargarse todos los archivos.');
      return;
    }
    setSubmittingResubmit(true);
    setResubmitMessage(null);
    try {
      const created = await submitStoreVerificationRequest(
        profile,
        store,
        verificationMonths,
        resubmitReceiptUrl,
        resubmitReference,
        [
          { documentType: 'identity', storagePath: identityDocumentPath },
          { documentType: 'business_registration', storagePath: businessDocumentPath },
        ],
        verificationMethod
      );
      setPaymentRequests((prev) => [created, ...prev]);
      setIdentityDocumentPath('');
      setBusinessDocumentPath('');
      setResubmitReceiptUrl('');
      setResubmitReference('');
      try { window.localStorage.removeItem(verificationDraftKey); } catch { /* ignore storage cleanup errors */ }
      setVerificationDialogOpen(false);
      setResubmitMessage('Solicitud y comprobante enviados. La insignia se activará cuando el administrador verifique el pago y apruebe los documentos.');
    } catch (err) {
      setResubmitMessage(err instanceof Error ? err.message : 'No se pudo enviar la solicitud de verificación.');
    } finally {
      setSubmittingResubmit(false);
    }
  };

  const handleUploadDashboardLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !store || !config) return;
    setUploadingLogo(true);
    setSaveStatus('saving');
    try {
      const compressed = await compressImageFile(file, 512);
      const uploaded = await uploadValidatedImage(
        compressed,
        profile.storageUsedBytes,
        Math.max(20, planLimits.maxStorageMb)
      );
      handleStorageAdded(uploaded.bytes);
      const nextConfig = { ...config, logoUrl: uploaded.url };
      setConfig(nextConfig);
      await saveStoreAndSettings(
        store,
        nextConfig,
        store.published,
        categories,
        productRecords
      );
      setStore({ ...store, logoUrl: uploaded.url });
      setSaveStatus('saved');
      await onRefreshStores();
    } catch {
      setSaveStatus('error');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveDashboardLogo = async () => {
    if (!store || !config) return;
    setSaveStatus('saving');
    try {
      const nextConfig = { ...config, logoUrl: '' };
      setConfig(nextConfig);
      await saveStoreAndSettings(
        store,
        nextConfig,
        store.published,
        categories,
        productRecords
      );
      setStore({ ...store, logoUrl: '' });
      setSaveStatus('saved');
      await onRefreshStores();
    } catch {
      setSaveStatus('error');
    }
  };

  const handleUploadDashboardHero = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !store || !config) return;
    setUploadingHero(true);
    setSaveStatus('saving');
    try {
      const compressed = await compressImageFile(file, 1400);
      const uploaded = await uploadValidatedImage(
        compressed,
        profile.storageUsedBytes,
        Math.max(20, planLimits.maxStorageMb)
      );
      handleStorageAdded(uploaded.bytes);
      const nextConfig = { ...config, heroImageUrl: uploaded.url };
      setConfig(nextConfig);
      await saveStoreAndSettings(
        store,
        nextConfig,
        store.published,
        categories,
        productRecords
      );
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
    } finally {
      setUploadingHero(false);
    }
  };

  const handleRestoreDashboardHero = async () => {
    if (!store || !config) return;
    setSaveStatus('saving');
    try {
      const nextConfig = {
        ...config,
        heroImageUrl: DEFAULT_CATALOG_STATE.config.heroImageUrl,
      };
      setConfig(nextConfig);
      await saveStoreAndSettings(
        store,
        nextConfig,
        store.published,
        categories,
        productRecords
      );
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
    }
  };

  const handleSaveProduct = async (product: CatalogProduct, isNew: boolean) => {
    if (!store || !config) throw new Error('La tienda no está disponible. Tu borrador se conserva.');
    setSaveStatus('saving');
    try {
      // A retry after a lost response updates the same product, never inserts a duplicate.
      const saved = await upsertProductRecord(store, product, isNew && !productRecords.some(item => item.id === product.id));
      const nextRecords = productRecords.some(item => item.id === saved.id)
        ? productRecords.map(item => item.id === saved.id ? saved : item)
        : [saved, ...productRecords];
      setProductRecords(nextRecords);
      await saveStoreAndSettings(store, config, store.published, categories, nextRecords);
      setSaveStatus('saved');
    } catch (error) {
      setSaveStatus('error');
      throw error;
    }
  };

  const handleToggleProductPublication = async (product: CatalogProduct) => {
    if (!store || !config) return;
    const willPublish = product.isPublic !== true;
    if (willPublish && (!store.published || store.status !== 'active')) {
      throw new Error('Primero activa y publica la tienda. El artículo seguirá guardado en tu inventario y disponible en el POS.');
    }
    // Product and inventory quantity is unlimited on every membership.
    // Plan entitlements apply to image publication, storage, agents and other benefits.
    await handleSaveProduct({ ...product, isPublic: willPublish }, false);
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!store || !config) return;
    setSaveStatus('saving');
    await deleteProductRecord(productId);
    const nextRecords = productRecords.filter((p) => p.id !== productId);
    setProductRecords(nextRecords);
    await saveStoreAndSettings(store, config, store.published, categories, nextRecords);
    setSaveStatus('saved');
  };

  const handleDuplicateProduct = async (product: CatalogProduct) => {
    const copy: CatalogProduct = {
      ...product,
      id: makeId('prod'),
      name: `${product.name} (Copia)`,
      sku: product.sku ? `${product.sku}-B` : '',
    };
    await handleSaveProduct(copy, true);
  };

  const handleApplyCsvProducts = async (items: Array<{ product: CatalogProduct; isNew: boolean }>) => {
    if (!store || !config) return;
    setSaveStatus('saving');
    let nextRecords = [...productRecords];
    for (const item of items) {
      const saved = await upsertProductRecord(store, item.product, item.isNew);
      nextRecords = item.isNew
        ? [saved, ...nextRecords]
        : nextRecords.map((record) => record.id === saved.id ? saved : record);
    }
    setProductRecords(nextRecords);
    await saveStoreAndSettings(store, config, store.published, categories, nextRecords);
    setSaveStatus('saved');
  };

  const handleImportProducts = async (items: CatalogProduct[]) => {
    if (!store || !config) return;
    setSaveStatus('saving');
    const created: ProductRecord[] = [];
    for (const item of items) {
      const saved = await upsertProductRecord(store, item, true);
      created.push(saved);
    }
    const nextRecords = [...created, ...productRecords];
    setProductRecords(nextRecords);
    await saveStoreAndSettings(store, config, store.published, categories, nextRecords);
    setSaveStatus('saved');
  };

  const handleSaveCategory = async (name: string, existingId?: string) => {
    if (!store) return;
    const previousCategory = existingId
      ? categories.find((category) => category.id === existingId)
      : undefined;
    const saved = await saveCategoryRecord(
      store,
      name,
      categories.length + 1,
      existingId
    );
    setCategories((prev) =>
      existingId ? prev.map((c) => (c.id === existingId ? saved : c)) : [...prev, saved]
    );

    // saveCategoryRecord also renames linked product rows in Supabase.
    // Keep the in-memory catalog in sync immediately so the editor does not
    // show the old category or overwrite the renamed category on the next save.
    if (previousCategory && previousCategory.name !== saved.name) {
      setProductRecords((prev) => prev.map((product) =>
        product.category === previousCategory.name
          ? { ...product, category: saved.name }
          : product
      ));
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!store) throw new Error('La tienda aún no está cargada. Inténtalo de nuevo.');
    const result = await deleteCategoryRecord(store, categoryId);
    const moved = new Set(result.reassignedProductIds);
    setCategories((prev) => prev.filter((c) => c.id !== categoryId));
    // Products are kept; the ones that used the category become "Sin categoría".
    if (moved.size) setProductRecords((prev) => prev.map((p) => (moved.has(p.id) ? { ...p, category: '' } : p)));
  };

  const handleStorageAdded = (addedBytes: number) => {
    const nextBytes = profile.storageUsedBytes + addedBytes;
    onUpdateProfileLocal({ storageUsedBytes: nextBytes });
    incrementProfileStorage(profile.uid, nextBytes).catch(() => {});
  };

  const handleExportStoreJson = () => {
    if (!config || !store) return;
    const payload = {
      storeSlug: store.slug,
      exportedAt: new Date().toISOString(),
      config,
      products: catalogProducts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo-${store.slug}-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportStoreJson = async (data: {
    config?: Partial<CatalogConfig>;
    products?: CatalogProduct[];
  }) => {
    if (!store || !config) return;
    const nextConfig: CatalogConfig = {
      ...DEFAULT_CATALOG_STATE.config,
      ...config,
      ...data.config,
      publicCatalogUrl: config.publicCatalogUrl,
    };
    setConfig(nextConfig);

    let nextRecords = productRecords;
    if (Array.isArray(data.products)) {
      const allowed = data.products;
      const uploaded: ProductRecord[] = [];
      for (const prod of allowed) {
        const saved = await upsertProductRecord(store, { ...prod, id: makeId('prod'), isPublic: false }, true);
        uploaded.push(saved);
      }
      nextRecords = [...uploaded, ...productRecords];
      setProductRecords(nextRecords);
    }
    await saveStoreAndSettings(store, nextConfig, store.published, categories, nextRecords);
    setSaveStatus('saved');
  };

  const handleCreateAgent = async () => {
    if (!store) return;
    setAgentMessage(null);
    if (!agentName.trim() || !agentWhatsapp.trim() || !agentSlug.trim()) {
      setAgentMessage('Completa el nombre, WhatsApp y enlace del agente.');
      return;
    }
    setAgentSaving(true);
    try {
      await createStoreAgent(store.id, agentName, agentWhatsapp, agentSlug);
      const refreshed = await getStoreAgents(store.id);
      setAgents(refreshed);
      setAgentName('');
      setAgentWhatsapp('');
      setAgentSlug('');
      setAgentMessage('Agente creado. Su tienda ya utiliza el inventario central.');
    } catch (err) {
      setAgentMessage(err instanceof Error ? err.message : 'No se pudo crear el agente.');
    } finally {
      setAgentSaving(false);
    }
  };

  const handleConfirmPaymentAndDispatch = async (order: OrderRecord) => {
    if (updatingOrderId === order.id) return;
    const currentConfig = config;
    if (!currentConfig) {
      window.alert('La configuración de la tienda todavía no está disponible. Espera a que termine de cargar y vuelve a intentarlo.');
      return;
    }
    // A completed order or a delivery already marked delivered is terminal:
    // reopening its voucher must never roll it back or request another driver.
    if (order.status === 'completed' || order.externalDeliveryStatus === 'delivered') {
      window.alert('Este pedido ya está FINALIZADO. No es posible volver a solicitar un conductor.');
      return;
    }
    const phone = sanitizeCustomerPhoneDigits(order.customerPhone);
    const whatsappWindow = phone ? window.open('about:blank', '_blank') : null;
    setUpdatingOrderId(order.id);
    try {
      if (order.paymentStatus === 'submitted') await updateOrderPaymentStatusRecord(order.id, 'verified');
      if (order.status !== 'confirmed') await updateOrderStatusRecord(order.id, 'confirmed');

      // Ensure OBER dispatch even when the order was already confirmed and paid.
      // request-ober-delivery reuses an existing delivery ID and uses the order
      // ID as the partner idempotency key, preventing duplicate driver requests.
      const oberDispatch = order.deliveryPreference === 'ober'
        ? await requestOberDelivery(order.id)
        : null;

      setOrders(previous => previous.map(item => item.id === order.id
        ? {
            ...item,
            paymentStatus: 'verified',
            status: 'confirmed',
            ...(oberDispatch ? {
              externalDeliveryProvider: 'ober',
              externalDeliveryId: oberDispatch.delivery_id,
              externalDeliveryStatus: oberDispatch.status,
              externalDeliveryFeeMinor: oberDispatch.fee_minor ?? item.externalDeliveryFeeMinor ?? null,
              externalDeliveryCurrency: oberDispatch.currency ?? item.currency,
            } : {}),
          }
        : item));
      setStatusReadyToSend(previous => ({ ...previous, [order.id]: true }));
      if (phone) {
        const trackingUrl = buildOrderTrackingUrl(currentConfig, order.trackingCode || '', store?.slug);
        const message = [
          `Hola ${order.customerName}, confirmamos tu pago y tu pedido #${order.id.slice(-6).toUpperCase()} en ${store?.storeName || config?.storeName || 'WhatsShop'} está CONFIRMADO.`,
          oberDispatch ? `OBER recibió la solicitud de entrega. Estado: ${oberDispatch.status}.` : 'El comercio está preparando tu pedido.',
          `Consulta el estado aquí: ${trackingUrl}`,
        ].join('\n');
        const destination = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.location.replace(destination);
        else window.location.assign(destination);
      } else {
        whatsappWindow?.close();
        window.alert('Pago confirmado. El pedido fue actualizado, pero el teléfono del cliente no tiene un formato internacional válido para abrir WhatsApp.');
      }
    } catch (error) {
      whatsappWindow?.close();
      window.alert(error instanceof Error ? error.message : 'No se pudo confirmar el pago y solicitar el conductor.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleOrderStatusChange = async (
    orderId: string,
    nextStatus: OrderStatus,
    explicitNote?: string
  ) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    const noteToSave =
      explicitNote ?? shippingNotes[orderId] ?? targetOrder?.shippingNote ?? '';
    const targetCustomerPhone = sanitizeCustomerPhoneDigits(targetOrder?.customerPhone);
    const shouldOpenCustomerMessage = Boolean(targetCustomerPhone && config);
    // Open WhatsApp synchronously from the admin gesture for every status change.
    const whatsappWindow = shouldOpenCustomerMessage
      ? window.open('about:blank', '_blank')
      : null;
    setUpdatingOrderId(orderId);
    try {
      await updateOrderStatusRecord(orderId, nextStatus, noteToSave);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? { ...o, status: nextStatus, shippingNote: noteToSave.trim().slice(0, 240) }
            : o
        )
      );
      setStatusReadyToSend((prev) => ({ ...prev, [orderId]: true }));

      if (shouldOpenCustomerMessage && targetOrder && config) {
        const trackingUrl = buildOrderTrackingUrl(config, targetOrder?.trackingCode || '', store?.slug);
        const statusLabel = getOrderStatusLabel(nextStatus);
        const message = nextStatus === 'completed'
          ? [
              `¡Hola ${targetOrder.customerName}! Tu pedido #${orderId.slice(-6).toUpperCase()} en ${store?.storeName || config.storeName} ahora está: ${statusLabel}.`,
              '¡Gracias por tu compra! Puedes consultar el seguimiento y calificar tu experiencia aquí:',
              trackingUrl,
            ].join('\n')
          : [
              `Hola ${targetOrder.customerName}, el estado de tu pedido #${orderId.slice(-6).toUpperCase()} en ${store?.storeName || config.storeName} cambió a: ${statusLabel}.`,
              noteToSave.trim() ? `Detalle: ${noteToSave.trim()}.` : '',
              'Consulta el estado actualizado de tu pedido aquí:',
              trackingUrl,
            ].filter(Boolean).join('\n');
        const customerPhone = targetCustomerPhone;
        const destination = `https://wa.me/${customerPhone}?text=${encodeURIComponent(message)}`;
        // iOS Safari may block or discard a pre-opened blank tab. Fall back to
        // same-tab navigation so the customer notification draft is never lost.
        if (whatsappWindow && !whatsappWindow.closed) {
          whatsappWindow.location.replace(destination);
        } else {
          window.location.assign(destination);
        }
      } else if (whatsappWindow) {
        whatsappWindow.close();
      }
      if (targetOrder && config && !targetCustomerPhone) {
        window.alert('El estado del pedido se actualizó, pero este pedido no tiene un número de WhatsApp válido del cliente. Corrige el teléfono del pedido para poder enviarle el mensaje.');
      }
    } catch (error) {
      whatsappWindow?.close();
      throw error;
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleOberCustomerStatusNotification = async (
    order: OrderRecord,
    nextStatus: Extract<OrderStatus, 'confirmed' | 'preparing' | 'shipped' | 'completed'>
  ) => {
    if (!store || !config || updatingOrderId === order.id) return;
    const phone = sanitizeCustomerPhoneDigits(order.customerPhone);
    const whatsappWindow = phone ? window.open('about:blank', '_blank') : null;
    const orderNumber = order.id.slice(-6).toUpperCase();
    const storeName = store.storeName || config.storeName;
    const trackingUrl = buildOrderTrackingUrl(config, order.trackingCode || '', store.slug);
    const stageNote = nextStatus === 'confirmed'
      ? 'El chofer recibió la solicitud y se dirige al comercio.'
      : nextStatus === 'preparing'
        ? 'El chofer llegó al comercio. El pedido está siendo preparado para la entrega al chofer.'
        : nextStatus === 'shipped'
          ? 'El chofer recogió tu pedido y va en camino a tu dirección.'
          : 'El chofer confirmó que tu pedido fue entregado.';
    setUpdatingOrderId(order.id);
    try {
      // Update the customer-facing order timeline without invoking a second
      // OBER dispatch. The database trigger mirrors this status to order_tracking.
      if (order.status !== nextStatus) {
        const { data, error: statusError } = await supabase
          .from('orders')
          .update({ status: nextStatus, shipping_note: stageNote, updated_at: new Date().toISOString() })
          .eq('id', order.id)
          .select('id')
          .maybeSingle();
        if (statusError) throw new Error(statusError.message);
        if (!data) throw new Error('No se pudo actualizar el estado del cliente. Verifica los permisos de la tienda.');
      }
      setOrders(previous => previous.map(item => item.id === order.id
        ? { ...item, status: nextStatus, shippingNote: stageNote }
        : item));
      setStatusReadyToSend(previous => ({ ...previous, [order.id]: true }));

      if (phone) {
        const message = nextStatus === 'confirmed'
          ? [
              `Hola ${order.customerName}, tu pedido #${orderNumber} en ${storeName} está CONFIRMADO.`,
              'El chofer recibió la solicitud y se dirige al comercio para recoger tu pedido.',
              'Puedes consultar el estado actualizado aquí:', trackingUrl,
            ].join('\\n')
          : nextStatus === 'preparing'
            ? [
                `Hola ${order.customerName}, el chofer ya llegó al comercio de ${storeName}. Estamos preparando tu pedido para entregárselo.`,
                'Consulta el seguimiento aquí:', trackingUrl,
              ].join('\\n')
            : nextStatus === 'shipped'
              ? [
                  `Hola ${order.customerName}, tu pedido #${orderNumber} de ${storeName} ya fue recogido y está EN CAMINO a tu dirección.`,
                  'Consulta el seguimiento actualizado aquí:', trackingUrl,
                ].join('\\n')
              : [
                  `¡Hola ${order.customerName}! El chofer confirmó que tu pedido #${orderNumber} de ${storeName} fue ENTREGADO.`,
                  '¡Gracias por comprar! Puedes consultar el seguimiento y calificar tu experiencia aquí:', trackingUrl,
                ].join('\\n');
        const destination = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.location.replace(destination);
        else window.location.assign(destination);
      } else {
        whatsappWindow?.close();
        window.alert('El estado se actualizó, pero el pedido no tiene un WhatsApp válido para notificar al cliente.');
      }
    } catch (error) {
      whatsappWindow?.close();
      window.alert(error instanceof Error ? error.message : 'No se pudo notificar el nuevo estado al cliente.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleOrderItemStatusChange = async (order: OrderRecord, item: OrderItemRecord, nextStatus: OrderStatus) => {
    if (!store || !config || updatingOrderItemId === item.id || item.status === 'completed' || item.status === 'cancelled') return;
    const phone = sanitizeCustomerPhoneDigits(order.customerPhone);
    // Open the WhatsApp conversation from the select gesture so mobile browsers do not block it after the database request.
    const whatsappWindow = phone ? window.open('about:blank', '_blank') : null;
    setUpdatingOrderItemId(item.id);
    try {
      await updateOrderItemStatusRecord(item.id, nextStatus);
      setOrderItems((previous) => previous.map((row) => row.id === item.id
        ? { ...row, status: nextStatus, statusUpdatedAt: new Date().toISOString() }
        : row));
      if (phone) {
        const trackingUrl = buildOrderTrackingUrl(config, order.trackingCode || '', store.slug);
        const statusText = getOrderStatusLabel(nextStatus);
        const message = nextStatus === 'completed'
          ? `¡Hola ${order.customerName}! Tu artículo "${item.productName}" del pedido #${order.id.slice(-6).toUpperCase()} en ${store.storeName} fue entregado. ¡Gracias por tu compra! Seguimiento: ${trackingUrl}`
          : `Hola ${order.customerName}, el artículo "${item.productName}" (${item.quantity} unidad(es)) de tu pedido #${order.id.slice(-6).toUpperCase()} en ${store.storeName} cambió de estado a: ${statusText}. Consulta tu pedido: ${trackingUrl}`;
        const destination = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.location.replace(destination);
        else window.location.assign(destination);
      } else {
        whatsappWindow?.close();
        window.alert('El estado del artículo se guardó, pero el pedido no tiene un número de WhatsApp válido para notificar al cliente.');
      }
    } catch (error) {
      whatsappWindow?.close();
      window.alert(error instanceof Error ? error.message : 'No se pudo actualizar el estado del artículo.');
    } finally {
      setUpdatingOrderItemId(null);
    }
  };

  const handleCopyTrackingUrl = async (orderId: string) => {
    if (!config) return;
    try {
      const order = orders.find((item) => item.id === orderId);
      if (!order?.trackingCode) throw new Error('Este pedido no tiene un código seguro de seguimiento disponible.');
      await navigator.clipboard.writeText(buildOrderTrackingUrl(config, order.trackingCode));
      setCopiedTrackingId(orderId);
      setTimeout(() => setCopiedTrackingId(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  // Keep the current dashboard/editor mounted while refreshing the same store.
  // The previous unconditional loading gate unmounted StudioEditor on every
  // background reload, which also destroyed and recreated its live-preview iframe.
  // Only block the UI for the first load or while switching to another store.
  if (loading && (!store || store.slug !== selectedSlug || !config || !settings)) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <p className="text-sm text-[#5C5B57]">Cargando tu panel de administración...</p>
      </div>
    );
  }

  if (!store || !config || !settings) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center space-y-4">
          <h1 className="font-display text-2xl font-semibold">
            Crea tu primer catálogo
          </h1>
          <p className="text-xs text-[#5C5B57]">
            {error || 'Aún no tienes una tienda configurada en tu cuenta.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onCreateNewStore}
              className="min-h-[42px] px-5 py-2 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white cursor-pointer"
            >
              Crear catálogo
            </button>
            <button
              type="button"
              onClick={() => onNavigate(isAdmin ? '/admin' : '/')}
              className="min-h-[42px] px-4 py-2 text-xs font-medium rounded-lg border border-black/15 cursor-pointer"
            >
              Ir al inicio
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'editor' && store && canAccessModule('store', 'edit')) {
    return (
      <div className="merchant-dashboard-shell min-h-screen bg-[#FAF9F6]">
        <div className="sticky top-0 z-40 flex min-h-12 items-center justify-end border-b border-black/10 bg-white px-4 py-2 shadow-sm">
          <RefreshScreenButton />
        </div>
        <StudioEditor
        store={store}
        profile={profile}
        config={config}
        products={catalogProducts}
        categories={categories}
        planLimits={planLimits}
        saveStatus={saveStatus}
        initialTab={editorInitialTab}
        allowAdvanced={canAccessModule('advanced', 'view') && canAccessModule('inventory', 'edit')}
        onUpdateConfig={handleUpdateConfig}
        onSaveProduct={handleSaveProduct}
        onToggleProductPublication={handleToggleProductPublication}
        onDeleteProduct={handleDeleteProduct}
        onDuplicateProduct={handleDuplicateProduct}
        onImportProducts={handleImportProducts}
        onApplyCsvProducts={handleApplyCsvProducts}
        onSaveCategory={handleSaveCategory}
        onDeleteCategory={handleDeleteCategory}
        onStorageAdded={handleStorageAdded}
        onExportStoreJson={handleExportStoreJson}
        onImportStoreJson={handleImportStoreJson}
        onOpenPublicStore={() => onNavigate(`/tienda/${store.slug}`)}
        onExitStudio={inventoryEditProductId && canAccessModule('accounting', 'view') ? () => returnToInventory() : handleExitStudio}
        onSignOut={onSignOut}
        focusProductId={inventoryEditProductId || undefined}
        onFocusSaved={(product, published) => {
          const notice = `«${product.name}» se guardó correctamente. ${published ? 'Está publicado en la tienda con los datos actualizados.' : 'Queda guardado en el catálogo, sin publicar en la tienda.'}`;
          if (canAccessModule('accounting', 'view')) {
            returnToInventory(notice);
          } else {
            // Saving a catalog product must never require the optional accounting module.
            setInventoryEditProductId('');
            setAccountingEntry({ tab: 'overview', notice: '' });
            setSection('overview');
          }
        }}
        />
      </div>
    );
  }

  if (section === 'pos' && store && canAccessModule('pos', 'view')) {
    return <div className="merchant-dashboard-shell min-h-screen bg-background px-3 py-5 text-foreground sm:px-6 lg:px-8"><div className="sticky top-0 z-40 -mx-3 -mt-5 mb-4 flex min-h-12 items-center justify-end border-b border-black/10 bg-white px-4 py-2 shadow-sm"><RefreshScreenButton /></div><div className="mx-auto max-w-[1500px]"><WhatsShopPOS store={store} onExit={() => setSection('overview')} /></div></div>;
  }

  if (section === 'accounting' && store && canAccessModule('accounting', 'view')) {
    return <div className="merchant-dashboard-shell min-h-screen bg-[#FAF9F6] px-4 py-6 text-[#171716] sm:px-6 lg:px-8"><div className="sticky top-0 z-40 -mx-4 -mt-6 mb-4 flex min-h-12 items-center justify-end border-b border-black/10 bg-white px-4 py-2 shadow-sm"><RefreshScreenButton /></div><div className="mx-auto max-w-7xl"><AccountingDashboard store={store} settings={settings} orders={orders} isPlatformAdmin={isAdmin} initialTab={accountingEntry.tab} initialNotice={accountingEntry.notice} onEditProduct={canAccessModule('inventory', 'edit') ? handleEditProductFromInventory : undefined} onExit={() => { setAccountingEntry({ tab: 'overview', notice: '' }); setSection('overview'); }} /></div></div>;
  }

  const publicUrl = getEffectivePublicUrl(config);
  const shareableStoreUrl = buildSocialPreviewUrl(config);
  const shareWhatsAppUrl = buildWhatsAppShareCatalogUrl(config, shareableStoreUrl);
  const facebookShareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareableStoreUrl)}`;
  const storageUsedMb = (profile.storageUsedBytes / (1024 * 1024)).toFixed(2);

  const handleCopyPublicUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareableStoreUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="merchant-dashboard-shell min-h-screen bg-[#FAF9F6] text-[#171716]">
      {membershipExpired && section !== 'membership' && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-red-950/95 p-5 text-white" role="alertdialog" aria-modal="true" aria-labelledby="membership-suspended-title">
          <div className="w-full max-w-lg rounded-2xl border border-red-300/40 bg-white p-6 text-center text-red-950 shadow-2xl">
            <h1 id="membership-suspended-title" className="text-xl font-bold">Membresía vencida · servicio suspendido</h1>
            <p className="mt-3 text-sm">Tu período de pago terminó. No puedes editar, facturar, subir imágenes, registrar ventas ni realizar movimientos en POS o contabilidad. El sistema conserva tus datos y permanece disponible únicamente para gestionar la factura pendiente.</p>
            <button type="button" onClick={() => setSection('membership')} className="mt-5 min-h-12 w-full rounded-xl bg-red-700 px-5 py-3 text-sm font-bold text-white hover:bg-red-800">Ver factura y renovar membresía</button>
          </div>
        </div>
      )}
      {/* Top Bar Contract */}
      <header className="merchant-dashboard-header border-b border-black/10 bg-white relative z-30 sm:sticky sm:top-0">
        <div className="merchant-header-inner max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(isAdmin ? '/admin' : '/')}
              aria-label={isAdmin ? 'Volver a Super Admin' : 'Volver al inicio'}
              className="min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-neutral-50 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Inicio</span>
            </button>

            {config.logoUrl && (
              <ResilientImage
                src={config.logoUrl}
                alt={`Logo de ${store.storeName}`}
                fallbackTitle={store.storeName}
                className="w-9 h-9 rounded-lg object-contain p-0.5 border border-black/10 bg-white shrink-0 hidden sm:block"
              />
            )}

            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">
                Panel admin · {store.storeName}
              </p>
              <p className="text-[11px] text-[#5C5B57] font-mono-num truncate">
                /tienda/{store.slug}
              </p>
              <label className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[#5C5B57]">
                Categoría del comercio
                <select
                  value={store.storeCategory || 'tienda'}
                  onChange={(event) => void handleStoreCategoryChange(event.target.value)}
                  disabled={savingStoreCategory}
                  aria-label="Cambiar categoría principal del comercio"
                  className="max-w-[210px] min-h-7 rounded-md border border-black/15 bg-white px-2 text-[10px] text-[#20251F] disabled:opacity-60"
                >
                  {STORE_CATEGORIES.map((category) => (
                    <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>
                  ))}
                </select>
                {savingStoreCategory ? 'Guardando…' : null}
              </label>
              {storeCategoryMessage && <p role="status" className="mt-1 max-w-[260px] text-[10px] text-[#1B5E3A]">{storeCategoryMessage}</p>}
            </div>
          </div>

          <div className="merchant-header-actions flex items-center gap-2 shrink-0">
            <RefreshScreenButton compact />
            <button
              type="button"
              onClick={onCreateNewStore}
              className="mobile-header-action sm:hidden min-h-[44px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-lg bg-[#1B5E3A] text-white cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Crear tienda</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditorInitialTab('whatsapp');
                setSection('editor');
              }}
              className="mobile-header-action sm:hidden min-h-[44px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" />
              <span>QR</span>
            </button>

            {!isAdmin && (
              <a
                href={`https://wa.me/50577042368?text=${encodeURIComponent(`Hola, necesito soporte con mi empresa en WhatsShop: ${store.storeName}.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Contactar soporte de WhatsShop por WhatsApp"
                title="Contactar soporte por WhatsApp"
                className="mobile-header-action min-h-[44px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-lg border border-[#1B5E3A]/25 bg-[#EAF6EF] text-[#17643C] hover:bg-[#DDF0E5] cursor-pointer whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Soporte</span>
              </a>
            )}
            {stores.length > 1 && (
              <select
                value={selectedSlug}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedSlug(next);
                  onSelectStoreSlug?.(next);
                }}
                aria-label="Cambiar de tienda"
                className="min-h-[38px] px-2.5 py-1.5 text-xs rounded-lg border border-black/15 bg-white"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.slug}>
                    {s.storeName}
                  </option>
                ))}
              </select>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="min-h-[38px] px-3 py-1.5 inline-flex items-center text-xs font-medium rounded-lg border border-[#1B5E3A]/30 text-[#1B5E3A] hover:bg-[#1B5E3A]/5 cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">Admin</span>
                <span className="hidden sm:inline">Admin general</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate(`/tienda/${store.slug}`)}
              className="min-h-[38px] px-3.5 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ver tienda</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('/acceso-dispositivo')}
              aria-label="Vincular dispositivo"
              title="Vincular dispositivo"
              className="min-h-[38px] px-2.5 py-1.5 inline-flex items-center text-xs rounded-lg border border-[#1B5E3A]/25 text-[#1B5E3A] hover:bg-[#1B5E3A]/5 cursor-pointer"
            >
              <Smartphone className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              className="merchant-logout min-h-[40px] px-3 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{signOutLabel || 'Cerrar sesión'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <ActivePromotionBanner onAcquire={() => setSection('membership')} />
        {!isAdmin && membershipWarning && (
          <section role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-red-950 shadow-sm dark:border-red-900 dark:bg-red-950/50 dark:text-red-100">
            <div>
              <p className="text-sm font-bold">Tu membresía vence pronto</p>
              <p className="mt-1 text-sm">Te quedan {membershipDaysLeft} {membershipDaysLeft === 1 ? 'día' : 'días'} para vencer tu plan. Renueva a tiempo para evitar la pausa de operaciones.</p>
            </div>
            <button type="button" onClick={() => setSection('membership')} className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800">Renovar membresía</button>
          </section>
        )}
        {membershipExpired && (
          <section role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-500 bg-red-50 p-4 text-red-950 shadow-sm dark:border-red-700 dark:bg-red-950/60 dark:text-red-100">
            <div>
              <p className="text-sm font-bold">Membresía vencida · servicios suspendidos</p>
              <p className="mt-1 text-sm">Tu tienda está suspendida. No puedes editar, facturar, subir imágenes, registrar ventas ni realizar movimientos en POS o contabilidad. Solo puedes acceder a esta sección para pagar la factura pendiente. Tus datos se conservan.</p>
            </div>
            <button type="button" onClick={() => setSection('membership')} className="min-h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800">Enviar renovación</button>
          </section>
        )}
        {canAccessModule('settings', 'edit') && (
          <section className="rounded-xl border border-[#DCE7DE] bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><Clock className="h-5 w-5" /></div>
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold text-[#173D2B]">Días y horarios de atención</h2>
                <p className="mt-1 text-xs text-[#66736A]">Configura cada día por separado. Puedes cerrar un día o establecer horas distintas para cada jornada.</p>
                <div className="mt-4 space-y-2">
                  {STORE_WEEKDAYS.map(({ key, label }) => {
                    const day = weeklyHours[key] || { enabled: false, open: '', close: '' };
                    return (
                      <div key={key} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-[#E4EAE5] bg-[#FAFCFA] p-3 sm:grid-cols-[minmax(110px,1fr)_minmax(110px,1fr)_minmax(110px,1fr)]">
                        <label className="flex min-h-9 items-center gap-2 text-xs font-semibold text-[#34463A]">
                          <input type="checkbox" checked={day.enabled} onChange={(event) => setWeeklyHours((current) => ({ ...current, [key]: { ...day, enabled: event.target.checked } }))} className="h-4 w-4 accent-[#17643D]" />
                          {label}
                        </label>
                        <label className="text-[11px] font-medium text-[#66736A]">Abre
                          <input type="time" disabled={!day.enabled} value={day.open} onChange={(event) => setWeeklyHours((current) => ({ ...current, [key]: { ...day, open: event.target.value } }))} className="mt-1 min-h-10 w-full rounded-lg border border-[#D7E0D8] bg-white px-2 text-sm text-[#20251F] disabled:opacity-40" />
                        </label>
                        <label className="text-[11px] font-medium text-[#66736A]">Cierra
                          <input type="time" disabled={!day.enabled} value={day.close} onChange={(event) => setWeeklyHours((current) => ({ ...current, [key]: { ...day, close: event.target.value } }))} className="mt-1 min-h-10 w-full rounded-lg border border-[#D7E0D8] bg-white px-2 text-sm text-[#20251F] disabled:opacity-40" />
                        </label>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] text-[#68766C]">Zona horaria: {store.storeTimezone || 'America/Managua'} · Se admiten turnos que pasan de medianoche.</p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => void handleSaveStoreHours()} disabled={savingHours} className="min-h-10 rounded-lg bg-[#17643D] px-4 py-2 text-xs font-bold text-white disabled:opacity-60">{savingHours ? 'Guardando…' : 'Guardar horario'}</button>
                  {hoursMessage && <p role="status" className="text-xs text-[#315B3E]">{hoursMessage}</p>}
                </div>
              </div>
            </div>
          </section>
        )}
        {profile.status === 'suspended' || store.status === 'suspended' ? (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
            <strong className="block mb-1">Esta tienda fue suspendida por el administrador.</strong>
            <span>Tu tienda está oculta para el público, pero tu acceso sigue habilitado. Puedes editar la información, los productos, las imágenes y la configuración para corregir el motivo de la suspensión. Guarda los cambios y contacta con el administrador para solicitar la reactivación.</span>
            {store.suspensionMessage?.trim() ? <p className="mt-2 whitespace-pre-wrap"><strong>Motivo indicado por el administrador:</strong> {store.suspensionMessage}</p> : <p className="mt-2">El administrador no agregó un motivo. Contacta con soporte para conocer qué debes corregir.</p>}
          </div>
        ) : null}

        {store.status === 'pending_approval' && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            Este catálogo está pendiente de revisión y todavía no aparece en el directorio público. No necesitas realizar depósitos ni enviar comprobantes desde esta pantalla.
          </div>
        )}


        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-card-foreground">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500/10 text-sky-600"><ShieldCheck className="h-5 w-5" /></div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Verificación de tienda</h2>
              <p className="text-xs text-muted-foreground">
                {store.isVerified && store.verificationExpiresAt && new Date(store.verificationExpiresAt).getTime() > Date.now()
                  ? `Insignia activa hasta ${new Date(store.verificationExpiresAt).toLocaleDateString()}.`
                  : paymentRequests.some((request) => request.requestType === 'verification' && request.status === 'pending')
                    ? 'Solicitud pendiente de revisión.'
                    : 'Opcional · solicita la insignia azul cuando lo desees.'}
              </p>
            </div>
          </div>
          {!paymentRequests.some((request) => request.requestType === 'verification' && request.status === 'pending') && (
            <button type="button" onClick={() => { persistVerificationDraft(true); setVerificationDialogOpen(true); }} className="min-h-9 shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-muted">
              {store.isVerified ? 'Ver detalles' : 'Solicitar check azul'}
            </button>
          )}
        </section>

        {verificationDialogOpen && createPortal(
          <div
            className="fixed inset-0 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
            style={{ position: 'fixed', inset: 0, zIndex: 2147483647, isolation: 'isolate', pointerEvents: 'auto', backgroundColor: 'rgba(0, 0, 0, 0.82)', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)' }}
            role="presentation"
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="store-verification-title"
              className="w-full max-w-sm max-h-[82dvh] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 text-slate-900 dark:text-slate-100 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-sky-600" />
                  <h2 id="store-verification-title" className="text-sm font-bold">Solicitar check azul</h2>
                </div>
                <button type="button" onClick={() => setVerificationDialogOpen(false)} aria-label="Cerrar formulario" className="h-8 w-8 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-muted">✕</button>
              </div>
              <p className="mb-3 text-[11px] text-slate-600 dark:text-slate-300">Adjunta los documentos y el comprobante. El check se activa después de la aprobación del administrador.</p>
              {store.isVerified && store.verificationExpiresAt && new Date(store.verificationExpiresAt).getTime() > Date.now() && (
                <p className="mb-3 rounded-lg bg-sky-500/10 p-2 text-xs text-sky-700 dark:text-sky-300">Verificada hasta {new Date(store.verificationExpiresAt).toLocaleDateString()}.</p>
              )}
              {paymentRequests.some((request) => request.requestType === 'verification' && request.status === 'pending') ? (
                <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-slate-900 dark:text-slate-100">Tu solicitud ya fue enviada y está pendiente de revisión.</p>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setVerificationMonths(1)} className={`rounded-lg border p-2 text-left ${verificationMonths === 1 ? 'border-sky-500 bg-sky-500/10' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'}`}>
                      <span className="block text-xs font-semibold">Mensual</span><span className="text-sm font-bold">US$8</span>
                    </button>
                    <button type="button" onClick={() => setVerificationMonths(12)} className={`rounded-lg border p-2 text-left ${verificationMonths === 12 ? 'border-sky-500 bg-sky-500/10' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800'}`}>
                      <span className="block text-xs font-semibold">Anual</span><span className="text-sm font-bold">US$84</span>
                    </button>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-3 space-y-2">
                    <label className="block text-xs font-semibold">Método de pago
                      <select value={verificationPaymentMethodId || (platformPlans?.paymentMethods || []).find((method) => method.enabled && method.verification)?.id || ''} onChange={(e) => setVerificationPaymentMethodId(e.target.value)} className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs">
                        {(platformPlans?.paymentMethods || []).filter((method) => method.enabled && method.verification).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                      </select>
                    </label>
                    {(() => {
                      const method = (platformPlans?.paymentMethods || []).find((item) => item.id === verificationPaymentMethodId && item.enabled && item.verification);
                      return method ? <div className="space-y-1"><p className="text-xs text-slate-600 dark:text-slate-300">{method.details}</p>{method.instructions && <p className="text-xs text-slate-600 dark:text-slate-300">{method.instructions}</p>}{method.checkoutUrl && <a href={method.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white">Abrir pasarela de pago</a>}</div> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos para la insignia azul.</p>;
                    })()}
                    <p className="text-xs text-slate-600 dark:text-slate-300">Total: <strong className="text-foreground">US${verificationMonths === 1 ? '8' : '84'}</strong></p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium">Identificación del propietario</p>
                    <input type="file" onClick={() => persistVerificationDraft(true)} aria-label="Adjuntar identificación del propietario" accept="image/*,application/pdf" onChange={(e) => void handleUploadVerificationDocument(e, 'identity')} disabled={Boolean(uploadingVerificationDocument) || submittingResubmit} className="block min-h-11 w-full cursor-pointer rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2 py-2 text-[11px] text-slate-700 dark:text-slate-200 file:mr-3 file:min-h-8 file:cursor-pointer file:rounded-md file:border-0 file:bg-sky-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white disabled:cursor-not-allowed disabled:opacity-60" />
                    {uploadingVerificationDocument === 'identity' ? <p className="text-[11px] text-sky-600">Subiendo identificación…</p> : identityDocumentPath ? <p className="text-[11px] text-emerald-600">Identificación adjunta · puedes seleccionar otra para reemplazarla</p> : null}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium">Registro comercial / RUC</p>
                    <input type="file" onClick={() => persistVerificationDraft(true)} aria-label="Adjuntar registro comercial o RUC" accept="image/*,application/pdf" onChange={(e) => void handleUploadVerificationDocument(e, 'business')} disabled={Boolean(uploadingVerificationDocument) || submittingResubmit} className="block min-h-11 w-full cursor-pointer rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2 py-2 text-[11px] text-slate-700 dark:text-slate-200 file:mr-3 file:min-h-8 file:cursor-pointer file:rounded-md file:border-0 file:bg-sky-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white disabled:cursor-not-allowed disabled:opacity-60" />
                    {uploadingVerificationDocument === 'business' ? <p className="text-[11px] text-sky-600">Subiendo registro comercial…</p> : businessDocumentPath ? <p className="text-[11px] text-emerald-600">Registro adjunto · puedes seleccionar otro para reemplazarlo</p> : null}
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-medium">Comprobante de pago</p>
                    <input type="file" onClick={() => persistVerificationDraft(true)} aria-label="Adjuntar comprobante de pago" accept="image/*" onChange={(e) => void handleUploadResubmitReceipt(e)} disabled={uploadingResubmit || submittingResubmit} className="block min-h-11 w-full cursor-pointer rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2 py-2 text-[11px] text-slate-700 dark:text-slate-200 file:mr-3 file:min-h-8 file:cursor-pointer file:rounded-md file:border-0 file:bg-sky-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white disabled:cursor-not-allowed disabled:opacity-60" />
                    {uploadingResubmit ? <p className="text-[11px] text-sky-600">Subiendo comprobante…</p> : resubmitReceiptUrl ? <p className="text-[11px] text-emerald-600">Comprobante adjunto · puedes seleccionar otro para reemplazarlo</p> : null}
                  </div>
                  <input value={resubmitReference} onChange={(e) => setResubmitReference(e.target.value)} maxLength={120} placeholder="Referencia de pago (opcional)" className="w-full min-h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-xs text-foreground placeholder:text-slate-600 dark:text-slate-300" />
                  <button type="button" onClick={handleSubmitResubmittedPayment} disabled={!identityDocumentPath || !businessDocumentPath || !resubmitReceiptUrl || !verificationPaymentMethodId || !(platformPlans?.paymentMethods || []).some((method) => method.id === verificationPaymentMethodId && method.enabled && method.verification) || uploadingResubmit || Boolean(uploadingVerificationDocument) || submittingResubmit} className="w-full min-h-10 rounded-lg bg-sky-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
                    {submittingResubmit ? 'Enviando solicitud…' : 'Enviar solicitud'}
                  </button>
                </div>
              )}
              {resubmitMessage && <p className="mt-2 text-xs text-slate-600 dark:text-slate-300" role="status">{resubmitMessage}</p>}
              {paymentRequests.filter((request) => request.requestType === 'verification').slice(0, 2).map((request) => (
                <p key={request.id} className="mt-2 text-[10px] text-slate-600 dark:text-slate-300">Solicitud: {request.status === 'pending' ? 'pendiente' : request.status === 'approved' ? 'aprobada' : 'rechazada'}{request.adminNote ? ` · ${request.adminNote}` : ''}</p>
              ))}
            </section>
          </div>,
          document.body
        )}

        {moduleEntitlementsError && !isAdmin && (
          <p role="alert" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            No se pudieron verificar los permisos de tu plan. Las herramientas adicionales permanecerán ocultas hasta que se confirme el acceso. Actualiza el panel para volver a intentarlo.
          </p>
        )}

        {/* Mobile & Desktop Navigation Strip */}
        <div className="merchant-dashboard-nav flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full flex-wrap items-center gap-1 p-1 bg-card border border-border rounded-xl">
            <button
              type="button"
              onClick={() => setSection('overview')}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ${
                section === 'overview'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>Resumen</span>
            </button>
            {canAccessModule('sales', 'view') && <button
              type="button"
              onClick={() => setSection('orders')}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ${
                section === 'orders'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">Pedidos ({activeOrderCount})</span>
            </button>}
            {(isAdmin || store?.ownerUid === profile.uid) ? <button
              type="button"
              onClick={() => setSection('agents')}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ${
                section === 'agents' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Agentes ({agents.length}/{planLimits.maxAgents})</span>
            </button> : null}
            
            {(isAdmin || store?.ownerUid === profile.uid) && <button type="button" onClick={() => setSection('advertising')} className={'min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ' + (section === 'advertising' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted hover:text-foreground')}>
              <Megaphone className="w-4 h-4" /><span>Publicidad</span>
            </button>}
            {(isAdmin || store?.ownerUid === profile.uid) && <button type="button" onClick={() => setSection('membership')} className={'min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ' + (section === 'membership' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted hover:text-foreground')}>
              <ShieldCheck className="w-4 h-4" /><span>Planes, pagos y renovación</span>
            </button>}
            {canAccessModule('branches') && <button type="button" onClick={() => setSection('branches')} className={'min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-semibold rounded-lg border border-violet-700/20 bg-violet-50 text-violet-800 hover:bg-violet-100 dark:border-violet-300/20 dark:bg-violet-950/40 dark:text-violet-200 dark:hover:bg-violet-900/50 cursor-pointer ' + (section === 'branches' ? 'ring-2 ring-violet-600/30' : '')}><Building2 className="w-4 h-4" /><span>Multitiendas y sucursales</span></button>}
            {!isAdmin && store?.ownerUid === profile.uid && !isBasicPlan && <button type="button" onClick={() => setSection('team')} className={'min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ' + (section === 'team' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted hover:text-foreground')}>
              <ShieldCheck className="w-4 h-4" /><span>Equipo y permisos</span>
            </button>}
{(isAdmin || store?.ownerUid === profile.uid) && <button
              type="button"
              onClick={() => setSection('checkout')}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg cursor-pointer ${section === 'checkout' ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-muted hover:text-foreground'}`}
            >
              <Truck className="w-4 h-4" />
              <span>Pagos, pasarelas y envíos</span>
            </button>}
            {canAccessModule('store', 'edit') && <button
              type="button"
              onClick={() => {
                setEditorInitialTab('products');
                setSection('editor');
              }}
              className="min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg text-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <Palette className="w-4 h-4" />
              <span>Editar catálogo y fotos</span>
            </button>}
            {canAccessModule('advanced', 'view') && canAccessModule('inventory', 'edit') && <button
              type="button"
              onClick={() => {
                setEditorInitialTab('import');
                setSection('editor');
              }}
              className="min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-semibold rounded-lg border border-emerald-700/20 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-300/20 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-900/50 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Administración avanzada</span>
            </button>}
            {canAccessModule('pos', 'view') && <button
              type="button"
              onClick={() => setSection('pos')}
              className={'min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-semibold rounded-lg border border-sky-700/20 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-300/20 dark:bg-sky-950/40 dark:text-sky-200 dark:hover:bg-sky-900/50 cursor-pointer ' + (section === 'pos' ? 'ring-2 ring-sky-600/30' : '')}
            >
              <ShoppingCart className="w-4 h-4" />
              <span>POS · Ventas físicas</span>
            </button>}
            {canAccessModule('accounting', 'view') && <button
              type="button"
              onClick={() => setSection('accounting')}
              className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-semibold rounded-lg border border-emerald-700/20 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-300/20 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-900/50 cursor-pointer ${section === 'accounting' ? 'ring-2 ring-[#1B5E3A]/30' : ''}`}
            >
              <BookOpen className="w-4 h-4" />
              <span>Contabilidad</span>
            </button>}
          </div>

          {(!isBasicPlan || (isAdmin && !respectPlanEntitlements)) && <button
            type="button"
            onClick={onCreateNewStore}
            className="hidden sm:inline-flex min-h-[40px] px-4 py-2 items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Crear otro catálogo</span>
          </button>}
        </div>


        {section === 'team' && store && !isAdmin && store.ownerUid === profile.uid && !isBasicPlan && (
          <StoreTeamRolesManager key={store.id} storeId={store.id} />
        )}

        {section === 'branches' && store && canAccessModule('branches') && (
          <BusinessBranchesManager key={store.id} store={store} profile={profile} onOpenStore={(slug) => onNavigate(`/panel/${slug}`)} />
        )}

        {section === 'advertising' && store && (
          <AdvertisingCampaignManager store={store} pricing={platformPlans?.advertisingPricing || { category: { day: 5, week: 15, month: 25 }, homepage: { day: 10, week: 20, month: 50 } }} />
        )}

        {section === 'membership' && store && (
          <section className="space-y-5 rounded-xl border border-black/10 bg-white p-5">
            <div><h2 className="text-xl font-semibold">Planes, pagos y renovación</h2><p className="mt-1 text-sm text-[#5C5B57]">Tu plan actual: <strong>{platformPlans?.subscriptionPlans?.find((option) => option.enabled && option.id === store.membershipPlanId)?.label || platformPlans?.subscriptionPlans?.find((option) => option.enabled && option.id !== 'trial-month' && option.plan === store.plan)?.label || PLAN_CATALOG[store.plan]?.name || store.plan}</strong>. Tu tienda conserva sus productos, pedidos, agentes y enlace. El cambio se activa al aprobar el pago.</p></div>
            <StoreMembershipStatus store={store} availablePlans={platformPlans?.subscriptionPlans || []} />
            {paymentRequests.some((request) => request.requestType === 'subscription' && request.status === 'pending') ? <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Tu comprobante está pendiente de revisión del administrador general. El plan se actualizará automáticamente al aprobarse.</p> : <>
              <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold">Facturación:</span><button type="button" onClick={() => setSubscriptionBillingCycle('monthly')} className={'min-h-9 rounded-lg border px-3 text-xs font-semibold ' + (subscriptionBillingCycle === 'monthly' ? 'border-[#1B5E3A] bg-[#F2F8F2] text-[#1B5E3A]' : 'border-black/10')}>Mensual</button><button type="button" onClick={() => setSubscriptionBillingCycle('annual')} className={'min-h-9 rounded-lg border px-3 text-xs font-semibold ' + (subscriptionBillingCycle === 'annual' ? 'border-[#1B5E3A] bg-[#F2F8F2] text-[#1B5E3A]' : 'border-black/10')}>Anual · ahorra {platformPlans?.subscriptionPlans?.find((option) => option.id === selectedSubscriptionOptionId)?.annualDiscountPercent ?? 0}%</button></div>
              {subscriptionBillingCycle === 'annual' && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950" role="status"><div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-sky-600" />¡Check azul gratis por 1 año!</div><p className="mt-1 text-xs">Al adquirir cualquiera de estos planes con pago anual y una vez aprobado el comprobante, tu tienda recibirá automáticamente la insignia azul durante 12 meses, sin costo adicional.</p></div>}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {(platformPlans?.subscriptionPlans || []).filter((option) => option.enabled && option.id !== 'trial-month' && ['free', 'pro', 'business', 'enterprise'].indexOf(option.plan) >= ['free', 'pro', 'business', 'enterprise'].indexOf(store.plan)).map((option) => <button key={option.id} type="button" onClick={() => setSelectedSubscriptionOptionId(option.id)} className={'rounded-lg border p-4 text-left ' + (selectedSubscriptionOptionId === option.id ? 'border-[#1B5E3A] bg-[#1B5E3A]/5' : 'border-black/10')}><strong className="block">{option.label}</strong><span className="block text-xl font-semibold">{option.id === selectedSubscriptionOptionId && membershipPaymentQuote?.plan_id === option.id && membershipPaymentQuote.duration_months === (subscriptionBillingCycle === 'annual' ? 12 : 1) ? '$' + Number(membershipPaymentQuote.total_usd).toFixed(2) + ' USD total / ' + (subscriptionBillingCycle === 'annual' ? 'año' : 'mes') : subscriptionBillingCycle === 'annual' ? '$' + (option.priceUsd * 12 * (1 - (option.annualDiscountPercent ?? 0) / 100)).toFixed(2) + ' USD / año' : '$' + option.priceUsd.toFixed(2) + ' USD / mes'}</span><span className="block text-xs text-[#5C5B57]">{subscriptionBillingCycle === 'annual' ? '12 meses · descuento ' + (option.annualDiscountPercent ?? 0) + '%' : '1 mes'}</span>{(publicMembershipPromotions.find((p) => p.plan_id === option.id)?.promotion_details || []).map((promo) => <span key={promo.name} className="mt-2 block rounded-md bg-emerald-50 p-2 text-[11px] font-semibold text-emerald-800">{promo.name} · {promo.discount_type === 'percent' ? Number(promo.discount_value) + '%' : Number(promo.discount_value).toFixed(2) + ' USD'} · {promo.annual_only ? 'solo anual · ' : ''}vence {promo.ends_at ? new Date(promo.ends_at).toLocaleDateString('es-NI',{dateStyle:'long',timeZone:'America/Managua'}) : 'sin fecha'}</span>)}<span className="mt-2 block text-xs">{(option.features?.length ? option.features : PLAN_CATALOG[option.plan]?.features || []).join(' · ')}</span></button>)}
              </div>
              {subscriptionBillingCycle === 'annual' && <div className="grid grid-cols-1 gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-slate-900 sm:grid-cols-2">
                <div className="sm:col-span-2"><p className="text-sm font-bold">Documentos obligatorios para el check azul gratis</p><p className="mt-1 text-xs">Adjunta la cédula del propietario o representante y el RUC/registro comercial. Ambos quedarán pendientes de revisión administrativa.</p></div>
                <label className="space-y-1 text-xs font-medium">Cédula de identidad
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => void handleUploadAnnualDocument(event, 'identity')} disabled={Boolean(uploadingAnnualDocument) || subscriptionBusy} className="block min-h-10 w-full rounded-lg border border-dashed border-sky-300 bg-white p-2 text-xs" />
                  <span className={annualIdentityPath ? 'text-emerald-700' : 'text-slate-600'}>{uploadingAnnualDocument === 'identity' ? 'Subiendo…' : annualIdentityPath ? 'Documento adjunto' : 'JPG, PNG, WebP o PDF · máximo 8 MB'}</span>
                </label>
                <label className="space-y-1 text-xs font-medium">RUC o registro comercial
                  <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => void handleUploadAnnualDocument(event, 'business')} disabled={Boolean(uploadingAnnualDocument) || subscriptionBusy} className="block min-h-10 w-full rounded-lg border border-dashed border-sky-300 bg-white p-2 text-xs" />
                  <span className={annualBusinessPath ? 'text-emerald-700' : 'text-slate-600'}>{uploadingAnnualDocument === 'business' ? 'Subiendo…' : annualBusinessPath ? 'Documento adjunto' : 'JPG, PNG, WebP o PDF · máximo 8 MB'}</span>
                </label>
              </div>}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-black/10 p-4"><label className="block text-sm font-medium">Método de pago</label><select value={subscriptionPaymentMethodId} onChange={(event) => setSubscriptionPaymentMethodId(event.target.value)} className="min-h-11 w-full rounded-lg border border-black/15 px-3">{(platformPlans?.paymentMethods || []).filter((method) => method.enabled && method.subscriptions).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}</select>{(platformPlans?.paymentMethods || []).filter((method) => method.id === subscriptionPaymentMethodId && method.enabled && method.subscriptions).map((method) => <div key={method.id} className="rounded bg-[#F7F7F4] p-3 text-xs"><p>{method.details}</p><p className="mt-1">{method.instructions}</p>{method.checkoutUrl && <a href={method.checkoutUrl} target="_blank" rel="noreferrer" className="text-[#1B5E3A] underline">Abrir enlace de pago</a>}</div>)}</div>
                <div className="space-y-2 rounded-lg border border-black/10 p-4"><label className="block text-sm font-medium">Comprobante de pago</label><input ref={subscriptionReceiptInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUploadSubscriptionReceipt} className="block w-full text-xs" /><p className="text-xs text-[#5C5B57]">{subscriptionReceiptUrl ? 'Comprobante cargado correctamente.' : 'Adjunta una imagen JPG, PNG o WebP.'}</p><label className="block text-xs font-medium">Referencia (opcional)</label><input value={subscriptionReference} onChange={(event) => setSubscriptionReference(event.target.value)} maxLength={120} className="min-h-10 w-full rounded border px-3 text-sm" placeholder="Número de transacción" /><button type="button" disabled={subscriptionBusy || uploadingSubscriptionReceipt || Boolean(uploadingAnnualDocument) || !subscriptionReceiptUrl || (subscriptionBillingCycle === 'annual' && (!annualIdentityPath || !annualBusinessPath))} onClick={handleSubmitSubscriptionUpgrade} className="min-h-11 w-full rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-50">{subscriptionBusy ? 'Enviando…' : 'Enviar comprobante para aprobación'}</button></div>
              </div>
            </>}
            {membershipPaymentQuote && membershipPaymentQuote.plan_id === selectedSubscriptionOptionId && membershipPaymentQuote.duration_months === (subscriptionBillingCycle === 'annual' ? 12 : 1) && <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm space-y-1"><p className="font-semibold">Total a pagar · membresía + sucursales: US${Number(membershipPaymentQuote.total_usd).toFixed(2)}</p><p className="text-xs text-muted-foreground">Membresía: US${Number(membershipPaymentQuote.membership_base_usd).toFixed(2)} · {membershipPaymentQuote.additional_branches} sucursal(es) adicional(es): US${Number(membershipPaymentQuote.branch_base_usd).toFixed(2)}</p>{Number(membershipPaymentQuote.membership_promotion_discount_usd)>0 && <p className="text-xs text-emerald-700 dark:text-emerald-300">Descuento de membresía{membershipPaymentQuote.membership_promotion_name ? ' · '+membershipPaymentQuote.membership_promotion_name : ''}: −US${Number(membershipPaymentQuote.membership_promotion_discount_usd).toFixed(2)}</p>}{Number(membershipPaymentQuote.branch_promotion_discount_usd)>0 && <p className="text-xs text-emerald-700 dark:text-emerald-300">Descuento de sucursales{membershipPaymentQuote.branch_promotion_name ? ' · '+membershipPaymentQuote.branch_promotion_name : ''}: −US${Number(membershipPaymentQuote.branch_promotion_discount_usd).toFixed(2)}</p>}<p className="text-xs text-muted-foreground">Sucursales consideradas: {membershipPaymentQuote.branch_count}. Descuento anual de membresía: {Number(membershipPaymentQuote.annual_discount_percent||0)}% · descuento anual de sucursales: {Number(membershipPaymentQuote.branch_annual_discount_percent||0)}%.</p>{membershipPaymentQuote.membership_promotion_ends_at && <p className="text-[11px] text-muted-foreground">Promoción de membresía válida hasta {new Date(membershipPaymentQuote.membership_promotion_ends_at).toLocaleDateString('es-NI',{dateStyle:'long',timeZone:'America/Managua'})}.</p>}{membershipPaymentQuote.branch_promotion_ends_at && <p className="text-[11px] text-muted-foreground">Promoción de sucursales válida hasta {new Date(membershipPaymentQuote.branch_promotion_ends_at).toLocaleDateString('es-NI',{dateStyle:'long',timeZone:'America/Managua'})}.</p>}</div>}
            {platformPlans && store.ownerUid === profile.uid && (
              <StoreCatalogAddons
                store={store}
                profile={profile}
                productAddons={platformPlans.productCapacityAddons || []}
                toolAddons={(platformPlans.toolAddons || []).filter((addon) => storeModuleTools?.[addon.id] !== true)}
                paymentMethods={platformPlans.paymentMethods || []}
                maxStorageMb={planLimits.maxStorageMb}
                onSubmitted={(request) => setPaymentRequests((current) => [request, ...current])}
                onStorageAdded={handleStorageAdded}
              />
            )}
            {subscriptionMessage && <p role="status" className="rounded-lg bg-[#F4F6F2] p-3 text-sm">{subscriptionMessage}</p>}
            <div className="border-t pt-3"><h3 className="text-sm font-semibold">Historial de solicitudes</h3>{paymentRequests.filter((request) => ['subscription','catalog_addon','tool_addon'].includes(request.requestType || '')).slice(0,8).map((request) => <p key={request.id} className="mt-2 text-xs">{request.requestType === 'catalog_addon' ? 'Productos adicionales' : request.requestType === 'tool_addon' ? 'Herramienta adicional' : request.plan.toUpperCase()} · {request.amountUsd} USD · {request.status === 'approved' ? 'Aprobado' : request.status === 'rejected' ? 'Rechazado' : 'Pendiente'}</p>)}</div>
          </section>
        )}

        {section === 'checkout' && store && (
          <StoreCheckoutSettings
            key={store.id}
            store={store}
            settings={settings}
            onSaved={() => { void loadStoreData(store.slug); }}
          />
        )}

        {section === 'agents' && store && (store.ownerUid === profile.uid || isAdmin) && (
          <section className="rounded-2xl border border-black/10 bg-white p-5 sm:p-7 space-y-6">
            <div>
              <h2 className="text-xl font-semibold">Agentes de WhatsApp</h2>
              <p className="mt-1 text-sm text-[#5C5B57]">
                Cada agente tiene su propia tienda y número de contacto. Todos comparten el inventario de {store.storeName}; no se duplican productos.
              </p>
              <p className="mt-2 text-xs text-[#5C5B57]">
                Tu plan {PLAN_CATALOG[store.plan].name}: hasta {planLimits.maxAgents} agentes.
              </p>
            </div>
            {planLimits.maxAgents > 0 && agents.length < planLimits.maxAgents ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium">Nombre del agente
                  <input value={agentName} onChange={e=>setAgentName(e.target.value)} className="mt-1 w-full min-h-11 rounded-lg border border-black/15 px-3 text-sm" placeholder="Ej. María López" />
                </label>
                <label className="text-xs font-medium">WhatsApp del agente
                  <input value={agentWhatsapp} onChange={e=>setAgentWhatsapp(e.target.value)} inputMode="tel" className="mt-1 w-full min-h-11 rounded-lg border border-black/15 px-3 text-sm" placeholder="+50588887777" />
                </label>
                <label className="text-xs font-medium sm:col-span-2">Enlace de su tienda
                  <input value={agentSlug} onChange={e=>setAgentSlug(e.target.value)} className="mt-1 w-full min-h-11 rounded-lg border border-black/15 px-3 text-sm" placeholder="tienda-maria" />
                </label>
                <button type="button" disabled={agentSaving} onClick={handleCreateAgent} className="min-h-11 rounded-lg bg-[#1B5E3A] px-4 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-2">
                  {agentSaving ? 'Creando agente...' : 'Crear tienda del agente'}
                </button>
              </div>
            ) : (
              <p className="rounded-lg bg-neutral-50 p-3 text-sm text-[#5C5B57]">
                {planLimits.maxAgents === 0 ? 'Tu plan actual no incluye agentes. Cambia al plan Pro para agregar hasta 2.' : 'Alcanzaste el límite de agentes de tu plan.'}
              </p>
            )}
            {agentMessage && <p role="status" className="text-sm text-[#1B5E3A]">{agentMessage}</p>}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Tiendas vinculadas</h3>
              {agents.length === 0 ? <p className="text-sm text-[#777]">Todavía no has creado agentes.</p> : agents.map(agent => (
                <div key={agent.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/10 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{agent.displayName}</p>
                    <p className="text-xs text-[#5C5B57]">{agent.whatsappNumber} · {agent.active ? 'Activo' : 'Inactivo'}</p>
                    <a className="text-xs text-[#1B5E3A] underline" href={`/tienda/${agent.agentStoreId}`} target="_blank" rel="noreferrer">Abrir tienda /tienda/{agent.agentStoreId}</a>
                  </div>
                  <a className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-black/15 px-3 text-xs" href={`https://wa.me/${agent.whatsappNumber.replace(/[^0-9]/g,'')}`} target="_blank" rel="noreferrer">
                    <MessageCircle className="h-4 w-4" /> Contactar agente
                  </a>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#777]">
              Los pedidos se registran en la tienda principal y quedan vinculados al agente de la tienda de origen. La notificación automática por WhatsApp requiere conectar WhatsApp Business API; este panel no simula envíos automáticos.
            </p>
          </section>
        )}

        {/* SECTION: OVERVIEW */}
        {section === 'overview' && (
          <div className="space-y-6">
            <CategoryWorkspace
              categoryId={store.storeCategory || 'tienda'}
              storeName={store.storeName}
              productCount={productRecords.length}
              activeOrders={activeOrderCount}
              onOpenProducts={() => { setEditorInitialTab('products'); setSection('editor'); }}
              onOpenOrders={() => setSection('orders')}
            />
            {/* 4 KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1.5">
                <p className="text-xs text-[#5C5B57]">Productos publicados</p>
                <p className="text-2xl font-semibold tabular-nums">
                  {productRecords.filter((product) => product.isPublic).length} · Ilimitados
                </p>
                <p className="text-[11px] text-[#5C5B57]">Inventario interno: {productRecords.length} · Plan {store.plan.toUpperCase()}</p>
              </div>

              <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1.5">
                <p className="text-xs text-[#5C5B57]">Pedidos pendientes</p>
                <p className="text-2xl font-semibold tabular-nums">{activeOrderCount}</p>
                <p className="text-[11px] text-[#5C5B57]">Excluye entregados y cancelados</p>
              </div>

              <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1.5">
                <p className="text-xs text-[#5C5B57]">Consultas de clientes</p>
                <p className="text-2xl font-semibold tabular-nums">{consultations.length}</p>
                <p className="text-[11px] text-[#5C5B57]">Vistas y clics directos a WhatsApp</p>
              </div>

              <div className="p-5 rounded-xl bg-white border border-black/10 space-y-1.5">
                <p className="text-xs text-[#5C5B57]">Almacenamiento fotos</p>
                <p className="text-2xl font-semibold tabular-nums">
                  {storageUsedMb} MB
                </p>
                <p className="text-[11px] text-[#5C5B57] tabular-nums">
                  Límite: {planLimits.maxStorageMb} MB
                </p>
              </div>
            </div>

            {/* Publication & Public Link Card */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <section className="lg:col-span-7 p-6 rounded-xl bg-white border border-black/10 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold">
                      Enlace público y estado de publicación
                    </h2>
                    <p className="text-xs text-[#5C5B57] mt-0.5">
                      Los pedidos del carrito llegan directamente a {store.whatsappNumber}.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={store.status !== 'active'}
                    onClick={handleTogglePublish}
                    className={`min-h-[40px] px-4 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg border disabled:opacity-65 ${
                      store.status !== 'active'
                        ? 'bg-amber-50 text-amber-900 border-amber-200 cursor-not-allowed'
                        : store.published
                          ? 'bg-[#1B5E3A] text-white border-[#1B5E3A] cursor-pointer'
                          : 'bg-neutral-100 text-[#171716] border-black/15 cursor-pointer'
                    }`}
                  >
                    {store.status === 'pending_approval' ? (
                      <>
                        <Clock className="w-4 h-4" />
                        <span>Pendiente de aprobación</span>
                      </>
                    ) : store.status === 'suspended' ? (
                      <>
                        <EyeOff className="w-4 h-4" />
                        <span>Suspendido</span>
                      </>
                    ) : store.published ? (
                      <>
                        <Eye className="w-4 h-4" />
                        <span>Publicado</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-4 h-4" />
                        <span>Pausado (clic para publicar)</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-xs text-emerald-800" role="status" aria-live="polite">{storeGpsStatus}</p>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={publicUrl}
                    className="flex-1 min-w-0 px-3.5 py-2.5 text-xs font-mono-num rounded-lg border border-black/15 bg-[#FAF9F6]"
                  />
                  <button
                    type="button"
                    onClick={handleCopyPublicUrl}
                    className="min-h-[40px] px-4 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer shrink-0"
                  >
                    {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedUrl ? 'Copiado' : 'Copiar'}</span>
                  </button>
                </div>

                <div className="merchant-share-actions flex flex-wrap items-center gap-2.5 pt-1">
                  <a
                    href={shareWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Compartir en WhatsApp</span>
                  </a>
                  <a
                    href={facebookShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Facebook</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTab('whatsapp');
                      setSection('editor');
                    }}
                    className="merchant-qr-action hidden sm:inline-flex min-h-[38px] px-3.5 py-2 items-center gap-1.5 text-xs font-medium rounded-lg border border-black/15 hover:bg-neutral-50 cursor-pointer"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>Código QR y redes sociales</span>
                  </button>
                </div>
              </section>

              {/* Quick Logo Upload & Actions */}
              <section className="lg:col-span-5 p-6 rounded-xl bg-white border border-black/10 space-y-4">
                <div className="p-3.5 rounded-lg border border-black/10 bg-[#FAF9F6] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {config.logoUrl ? (
                      <ResilientImage
                        src={config.logoUrl}
                        alt={`Logo de ${store.storeName}`}
                        fallbackTitle={store.storeName}
                        className="w-12 h-12 rounded-lg object-contain p-1 border border-black/10 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg border border-dashed border-black/20 bg-white flex items-center justify-center text-[10px] text-[#5C5B57] shrink-0">
                        Sin logo
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Logo de la tienda</p>
                      <p className="text-[11px] text-[#5C5B57] truncate">
                        Visible para todos los clientes
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {config.logoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveDashboardLogo}
                        className="min-h-[34px] px-2.5 py-1 text-[11px] rounded-md border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                      >
                        Quitar
                      </button>
                    )}
                    <label className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-[#171716] text-white hover:bg-neutral-800 cursor-pointer whitespace-nowrap">
                      {uploadingLogo ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Subiendo...</span>
                        </>
                      ) : (
                        <>
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>{config.logoUrl ? 'Cambiar' : 'Subir logo'}</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadDashboardLogo}
                        disabled={uploadingLogo}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-black/10 bg-[#FAF9F6] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <ResilientImage
                      src={config.heroImageUrl}
                      alt={`Portada de ${store.storeName}`}
                      fallbackTitle={store.storeName}
                      className="w-16 h-12 rounded-lg object-cover border border-black/10 bg-white shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">Imagen de portada</p>
                      <p className="text-[11px] text-[#5C5B57] truncate">
                        Banner principal de tu vitrina
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {config.heroImageUrl !== DEFAULT_CATALOG_STATE.config.heroImageUrl && (
                      <button
                        type="button"
                        onClick={handleRestoreDashboardHero}
                        className="min-h-[34px] px-2.5 py-1 text-[11px] rounded-md border border-black/15 bg-white hover:bg-neutral-50 cursor-pointer"
                      >
                        Restaurar
                      </button>
                    )}
                    <label className="min-h-[34px] px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-[#171716] text-white hover:bg-neutral-800 cursor-pointer whitespace-nowrap">
                      {uploadingHero ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Subiendo...</span>
                        </>
                      ) : (
                        <>
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>Cambiar portada</span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleUploadDashboardHero}
                        disabled={uploadingHero}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <h2 className="text-base font-semibold">Accesos rápidos</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTab('products');
                      setSection('editor');
                    }}
                    className="min-h-[44px] px-4 py-2.5 text-left rounded-lg border border-black/10 hover:bg-[#FAF9F6] cursor-pointer"
                  >
                    <p className="text-xs font-semibold">Productos y fotos</p>
                    <p className="text-[11px] text-[#5C5B57]">Subir galería y precios</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTab('design');
                      setSection('editor');
                    }}
                    className="min-h-[44px] px-4 py-2.5 text-left rounded-lg border border-black/10 hover:bg-[#FAF9F6] cursor-pointer"
                  >
                    <p className="text-xs font-semibold">Colores y estilo</p>
                    <p className="text-[11px] text-[#5C5B57]">Paleta, portada y fuentes</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTab('brand');
                      setSection('editor');
                    }}
                    className="min-h-[44px] px-4 py-2.5 text-left rounded-lg border border-black/10 hover:bg-[#FAF9F6] cursor-pointer"
                  >
                    <p className="text-xs font-semibold">Logo y WhatsApp</p>
                    <p className="text-[11px] text-[#5C5B57]">Número, horario y envíos</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditorInitialTab('import');
                      setSection('editor');
                    }}
                    className="min-h-[44px] px-4 py-2.5 text-left rounded-lg border border-black/10 hover:bg-[#FAF9F6] cursor-pointer"
                  >
                    <p className="text-xs font-semibold">Respaldo e importador</p>
                    <p className="text-[11px] text-[#5C5B57]">Texto masivo y JSON</p>
                  </button>
                </div>
              </section>
            </div>

            {/* Most Consulted Products Table */}
            <section className="p-6 rounded-xl bg-white border border-black/10 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold">
                    Productos más consultados y pedidos
                  </h2>
                  <p className="text-xs text-[#5C5B57]">
                    Resumen de interés según aperturas en el catálogo, clics directos a WhatsApp y unidades pedidas.
                  </p>
                </div>
              </div>

              {mostConsultedProducts.length === 0 ? (
                <p className="text-xs text-[#5C5B57] py-4">
                  Aún no hay productos o consultas registradas en este catálogo.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-black/10 text-[#5C5B57]">
                        <th className="py-2.5 pr-4 font-medium">Producto</th>
                        <th className="py-2.5 px-4 font-medium text-right">Vistas</th>
                        <th className="py-2.5 px-4 font-medium text-right">Clics WhatsApp</th>
                        <th className="py-2.5 pl-4 font-medium text-right">Unidades pedidas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/10">
                      {mostConsultedProducts.map((row) => (
                        <tr key={row.productId}>
                          <td className="py-3 pr-4 font-medium text-[#171716]">
                            {row.name}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-[#5C5B57]">
                            {row.views}
                          </td>
                          <td className="py-3 px-4 text-right tabular-nums text-[#5C5B57]">
                            {row.whatsappClicks}
                          </td>
                          <td className="py-3 pl-4 text-right tabular-nums font-semibold">
                            {row.orderedQty}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* SECTION: ORDERS */}
        {section === 'orders' && (
          <section className="p-6 rounded-xl bg-white border border-black/10 space-y-4">
            <div>
              <h2 className="text-base font-semibold">Pedidos recibidos desde tu catálogo</h2>
              <p className="text-xs text-[#5C5B57]">
                Cada vez que un cliente presiona Realizar pedido por WhatsApp, queda registrado aquí para tu seguimiento.
              </p>
            </div>

            {quickOrderAction && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-3">
                <div>
                  <p className="text-sm font-semibold text-emerald-950">Acción rápida desde WhatsApp</p>
                  <p className="text-xs text-emerald-900">Pedido {quickOrderAction.orderId} · Nuevo estado: {getOrderStatusLabel(quickOrderAction.status)}.</p>
                  <p className="text-xs text-emerald-900">Confirma que eres el administrador de esta tienda para aplicar el cambio.</p>
                </div>
                <div className="relative z-30 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-order-action-control="true"
                    disabled={!orders.some((order) => order.id === quickOrderAction.orderId) || updatingOrderId === quickOrderAction.orderId}
                    onClick={async () => {
                      const target = orders.find((order) => order.id === quickOrderAction.orderId);
                      if (!target) return;
                      try {
                        await handleOrderStatusChange(target.id, quickOrderAction.status);
                        setQuickOrderAction(null);
                        const cleanUrl = new URL(window.location.href);
                        cleanUrl.searchParams.delete('accion');
                        cleanUrl.searchParams.delete('pedido');
                        window.history.replaceState({}, '', cleanUrl.toString());
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'No se pudo actualizar el estado del pedido.');
                      }
                    }}
                    className="relative z-30 min-h-12 flex-1 sm:flex-none rounded-lg bg-emerald-700 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50 disabled:cursor-wait cursor-pointer touch-manipulation pointer-events-auto"
                  >
                    {updatingOrderId === quickOrderAction.orderId ? 'Guardando…' : 'Confirmar cambio'}
                  </button>
                  <button
                    type="button"
                    data-order-action-control="true"
                    onClick={() => {
                      setQuickOrderAction(null);
                      const cleanUrl = new URL(window.location.href);
                      cleanUrl.searchParams.delete('accion');
                      cleanUrl.searchParams.delete('pedido');
                      window.history.replaceState({}, '', cleanUrl.toString());
                    }}
                    className="relative z-30 min-h-12 flex-1 sm:flex-none rounded-lg border border-emerald-700 px-5 py-3 text-sm font-medium text-emerald-900 cursor-pointer touch-manipulation pointer-events-auto"
                  >
                    Ahora no
                  </button>
                </div>
                {!orders.some((order) => order.id === quickOrderAction.orderId) && (
                  <p className="text-xs text-emerald-900" role="status">Cargando el pedido para habilitar la confirmación…</p>
                )}
              </div>
            )}

            {orders.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Package className="w-8 h-8 mx-auto text-[#5C5B57]" strokeWidth={1.5} />
                <p className="text-sm font-medium">Aún no has recibido pedidos</p>
                <p className="text-xs text-[#5C5B57]">
                  Comparte tu enlace <span className="font-mono-num">/tienda/{store.slug}</span> para recibir tu primer pedido.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {orders.map((order) => {
                  const items = orderItems.filter((oi) => oi.orderId === order.id);
                  const isTerminal = false; // Los pedidos pueden reabrirse y corregirse hasta el cierre operativo.
                  const currentShippingNote =
                    shippingNotes[order.id] ?? order.shippingNote ?? '';
                  const trackingUrl = buildOrderTrackingUrl(config, order.trackingCode || '', store.slug);
                  const customerStatusMessage = order.status === 'completed'
                    ? `¡Hola ${order.customerName}! Tu pedido en ${store.storeName} ha sido entregado. ¡Gracias por tu compra! Puedes calificar tu experiencia aquí: ${trackingUrl}`
                    : `Hola ${order.customerName}, tu pedido #${order.id.slice(-6).toUpperCase()} en ${store.storeName} ahora está: ${getOrderStatusLabel(order.status)}.${
                        currentShippingNote ? ` Detalle: ${currentShippingNote}.` : ''
                      } Puedes consultar el estado aquí: ${trackingUrl}`;
                  const customerPhoneDigits = sanitizeCustomerPhoneDigits(order.customerPhone);
                  const customerWa = customerPhoneDigits
                    ? `https://wa.me/${customerPhoneDigits}?text=${encodeURIComponent(customerStatusMessage)}`
                    : null;
                  const assignedAgent = order.agentId ? agents.find((agent) => agent.id === order.agentId) : null;
                  const agentOrderMessage = assignedAgent
                    ? [
                        `Hola ${assignedAgent.displayName}, recibiste un nuevo pedido de ${store.storeName}.`,
                        `Pedido: #${order.id.slice(-6).toUpperCase()}`,
                        `Cliente: ${order.customerName}`,
                        `WhatsApp del cliente: ${order.customerPhone}`,
                        `Productos:`,
                        ...items.map((item) => `- ${item.quantity} x ${item.productName}${item.variant ? ` (${item.variant})` : ''}${item.selectedExtras?.length ? ` | Extras: ${item.selectedExtras.map((extra) => extra.name + ' (+' + formatPrice(extra.unitPrice, order.currency) + ')').join(', ')}` : ''} — ${formatPrice(item.subtotal, order.currency)}`),
                        `Total: ${formatPrice(order.totalAmount, order.currency)}`,
                        `Pago: ${order.paymentMethod}`,
                        `Entrega: ${order.customerAddress || 'Por coordinar'}`,
                        `Notas: ${order.notes || 'Sin notas adicionales'}`,
                        `Seguimiento: ${trackingUrl}`,
                      ].join('\n')
                    : '';
                  const agentWa = assignedAgent
                    ? `https://wa.me/${assignedAgent.whatsappNumber.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(agentOrderMessage)}`
                    : null;
                  const ownerWhatsApp = store.whatsappNumber ? sanitizePhoneDigits(store.whatsappNumber) : '';

                  return (
                    <article
                      key={order.id}
                      className="p-4 sm:p-5 rounded-xl border border-black/10 bg-[#FAF9F6] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-mono-num font-semibold">
                              #{order.id.slice(-6).toUpperCase()}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#171716]">
                              {order.customerName}
                            </span>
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
                            {order.paymentMethod || 'Pago por coordinar'}
                            {order.customerAddress ? ` · Entrega: ${order.customerAddress}` : ''}
                            {order.shippingMethod ? ` · Envío: ${order.shippingMethod}` : ''}
                            {order.deliveryPreference === 'ober' ? ' · Delivery solicitado: OBER' : ''}
                            {order.deliveryPreference === 'ober' ? ` · Estado OBER: ${({
                              not_requested: 'Pendiente de solicitud', dispatch_pending: 'Preparando solicitud', searching: 'Buscando chofer', assigned: 'Chofer asignado', accepted: 'Recibido por el chofer', at_pickup: 'Chofer llegó al comercio', picked_up: 'Pedido recogido por el chofer', in_transit: 'Pedido en camino al cliente', delivered: 'Entregado', no_driver: 'No hay chofer disponible', failed: 'No se pudo completar la solicitud', cancelled: 'Servicio cancelado',
                            } as Record<string, string>)[String(order.externalDeliveryStatus || '')] || 'Pendiente de despacho'}` : ''}
                          </p>
                          {((order.paymentStatus && order.paymentStatus !== 'not_required') || order.deliveryPreference === 'ober') && (
                            <div className="mt-2 w-full min-w-0 space-y-2 text-[11px]">
                              {order.paymentStatus && order.paymentStatus !== 'not_required' && <span className={order.paymentStatus === 'submitted' || order.paymentStatus === 'verified' ? 'text-emerald-700' : 'text-amber-700'}>
                                {order.paymentStatus === 'submitted' ? 'Comprobante recibido' : order.paymentStatus === 'verified' ? 'Pago verificado' : order.paymentStatus === 'rejected' ? 'Comprobante rechazado' : 'Pendiente de comprobante'}
                              </span>}
                              {(order.paymentProofPath || order.deliveryPreference === 'ober') && (
                                <div className="block w-full min-w-0">
                                  <OrderPaymentProofCard
                                    path={order.paymentProofPath || undefined}
                                    paymentStatus={order.paymentStatus}
                                    deliveryPreference={order.deliveryPreference}
                                    orderStatus={order.status}
                                    externalDeliveryStatus={order.externalDeliveryStatus}
                                    externalDeliveryId={order.externalDeliveryId}
                                    busy={updatingOrderId === order.id}
                                    onConfirm={() => void handleConfirmPaymentAndDispatch(order)}
                                    onRequestOber={async () => {
                                      setUpdatingOrderId(order.id);
                                      try {
                                        const result = await requestOberDelivery(order.id);
                                        setOrders(previous => previous.map(item => item.id === order.id ? {
                                          ...item, externalDeliveryProvider: 'ober', externalDeliveryId: result.delivery_id,
                                          externalDeliveryStatus: result.status,
                                          externalDeliveryFeeMinor: result.fee_minor ?? item.externalDeliveryFeeMinor ?? null,
                                          externalDeliveryCurrency: result.currency ?? item.currency,
                                        } : item));
                                        window.alert('OBER: ' + (({ searching: 'Buscando chofer', accepted: 'Solicitud recibida por el chofer', no_driver: 'No hay chofer disponible' } as Record<string, string>)[result.status] || 'Solicitud procesada') + '.');
                                      } catch (error) {
                                        window.alert(error instanceof Error ? error.message : 'No se pudo llamar al chofer de OBER.');
                                      } finally { setUpdatingOrderId(null); }
                                    }}
                                    onReject={async () => {
                                      try {
                                        await updateOrderPaymentStatusRecord(order.id, 'rejected');
                                        setOrders(previous => previous.map(item => item.id === order.id ? { ...item, paymentStatus: 'rejected' } : item));
                                      } catch (error) {
                                        window.alert(error instanceof Error ? error.message : 'No se pudo rechazar el comprobante.');
                                      }
                                    }}
                                  />
                                </div>
                              )}
                              {order.deliveryPreference === 'ober' && order.paymentStatus === 'verified' && order.status !== 'completed' && order.externalDeliveryStatus !== 'delivered' && (!order.externalDeliveryId || order.externalDeliveryStatus === 'no_driver') && (
                                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                                  {order.externalDeliveryStatus === 'no_driver' ? 'OBER no encontró un chofer disponible. Puedes volver a llamar al chofer.' : 'La solicitud está pendiente de asignación. Puedes volver a intentar el llamado si no avanza.'}
                                </p>
                              )}
                            </div>
                          )}
                          {order.deliveryPreference === 'ober' && order.externalDeliveryStatus === 'accepted' && (
                            <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-950">
                              <p className="font-bold">OBER: el chofer recibió la solicitud y va hacia tu comercio.</p>
                              <p className="mt-1">Puedes notificar al cliente que su pedido está confirmado y que el chofer ya fue asignado.</p>
                              <button type="button" disabled={updatingOrderId === order.id} onClick={() => void handleOberCustomerStatusNotification(order, 'confirmed')} className="mt-2 min-h-[42px] rounded-lg bg-emerald-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-60">{updatingOrderId === order.id ? 'Enviando…' : 'NOTIFICAR AL CLIENTE · CONFIRMADO'}</button>
                            </div>
                          )}
                          {order.deliveryPreference === 'ober' && order.externalDeliveryStatus === 'picked_up' && (
                            <div className="mt-3 rounded-xl border border-indigo-300 bg-indigo-50 p-3 text-xs text-indigo-950">
                              <p className="font-bold">OBER: el chofer recogió el pedido.</p>
                              <p className="mt-1">El pedido está listo para salir hacia el cliente.</p>
                              <button type="button" disabled={updatingOrderId === order.id} onClick={() => void handleOberCustomerStatusNotification(order, 'shipped')} className="mt-2 min-h-[42px] rounded-lg bg-indigo-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-indigo-800 disabled:opacity-60">NOTIFICAR AL CLIENTE · PEDIDO RECOGIDO</button>
                            </div>
                          )}
                          {order.deliveryPreference === 'ober' && order.externalDeliveryStatus === 'at_pickup' && (
                            <div role="status" className="mt-3 rounded-xl border border-sky-300 bg-sky-50 p-3 text-xs text-sky-950">
                              <p className="font-bold">OBER: el chofer ya llegó al comercio.</p>
                              <p className="mt-1">Prepara el pedido y entrégaselo al chofer. Cuando lo recoja, OBER actualizará el siguiente estado.</p>
                              <button type="button" disabled={updatingOrderId === order.id} onClick={() => void handleOberCustomerStatusNotification(order, 'preparing')} className="mt-2 min-h-[42px] rounded-lg bg-sky-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-sky-800 disabled:opacity-60">NOTIFICAR AL CLIENTE · CHOFER EN EL COMERCIO</button>
                            </div>
                          )}
                          {order.deliveryPreference === 'ober' && order.externalDeliveryStatus === 'in_transit' && (
                            <div className="mt-3 rounded-xl border border-blue-300 bg-blue-50 p-3 text-xs text-blue-950">
                              <p className="font-bold">OBER: el pedido ya va en camino al cliente.</p>
                              <p className="mt-1">Notifica al cliente para que pueda ver el estado ENVIADO en el seguimiento.</p>
                              <button type="button" disabled={updatingOrderId === order.id}
                                onClick={() => void handleOberCustomerStatusNotification(order, 'shipped')}
                                className="mt-2 min-h-[42px] rounded-lg bg-blue-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-blue-800 disabled:opacity-60">
                                {updatingOrderId === order.id ? 'Enviando…' : 'NOTIFICAR AL CLIENTE · ENVIADO'}
                              </button>
                            </div>
                          )}
                          {order.deliveryPreference === 'ober' && order.externalDeliveryStatus === 'delivered' && (
                            <div className="mt-3 rounded-xl border border-violet-300 bg-violet-50 p-3 text-xs text-violet-950">
                              <p className="font-bold">OBER: el conductor confirmó la entrega.</p>
                              <p className="mt-1">Confirma ahora el estado ENTREGADO al cliente. Se incluirá el enlace para calificar su compra.</p>
                              <button type="button" disabled={updatingOrderId === order.id}
                                onClick={() => void handleOberCustomerStatusNotification(order, 'completed')}
                                className="mt-2 min-h-[42px] rounded-lg bg-violet-700 px-4 py-2 font-bold text-white shadow-sm hover:bg-violet-800 disabled:opacity-60">
                                {updatingOrderId === order.id ? 'Enviando…' : 'CONFIRMAR AL CLIENTE · ENTREGADO'}
                              </button>
                            </div>
                          )}
                          {assignedAgent && (
                            <p className="text-[11px] text-[#1B5E3A]">
                              Asignado a: {assignedAgent.displayName} · {assignedAgent.whatsappNumber}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="text-base font-semibold tabular-nums">
                            {formatPrice(order.totalAmount, order.currency)}
                          </span>

                          <select
                            value={order.status}
                            disabled={isTerminal || updatingOrderId === order.id}
                            onChange={(e) =>
                              handleOrderStatusChange(
                                order.id,
                                e.target.value as OrderStatus
                              )
                            }
                            aria-label="Estado del pedido"
                            data-order-status-control="true"
                            className="relative z-[101] min-h-[44px] min-w-[150px] max-w-full px-3 py-2 text-sm font-medium rounded-lg border border-black/15 bg-white disabled:opacity-70 cursor-pointer touch-manipulation pointer-events-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                          >
                            <option value="pending">Pendiente</option>
                            <option value="confirmed">Confirmado</option>
                            <option value="preparing">En preparación</option>
                            <option value="shipped">Enviado</option>
                            <option value="completed">Entregado</option>
                            <option value="cancelled">Cancelado</option>
                          </select>
                          {order.deliveryPreference === 'ober' && order.status === 'confirmed' && ['verified', 'not_required'].includes(String(order.paymentStatus)) && (!order.externalDeliveryId || order.externalDeliveryStatus === 'no_driver') && (
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={async () => {
                                setUpdatingOrderId(order.id);
                                try {
                                  const result = await requestOberDelivery(order.id);
                                  setOrders(previous => previous.map(item => item.id === order.id ? {
                                    ...item,
                                    externalDeliveryProvider: 'ober',
                                    externalDeliveryId: result.delivery_id,
                                    externalDeliveryStatus: result.status,
                                    externalDeliveryFeeMinor: result.fee_minor ?? null,
                                    externalDeliveryCurrency: result.currency ?? item.currency,
                                  } : item));
                                  const statusText = ({ searching: 'Buscando chofer', accepted: 'Recibido por el chofer', at_pickup: 'Chofer llegó al comercio', picked_up: 'Pedido recogido por el chofer', in_transit: 'Pedido en camino al cliente', delivered: 'Entregado', no_driver: 'No hay chofer disponible', cancelled: 'Servicio cancelado' } as Record<string, string>)[result.status] || 'Solicitud recibida';
                                  window.alert(statusText === 'No hay chofer disponible' ? 'OBER no encontró un chofer disponible. Puedes volver a llamar desde esta tarjeta.' : 'OBER: ' + statusText + '.');
                                } catch (error) {
                                  window.alert(error instanceof Error ? error.message : 'No se pudo enviar el pedido a OBER.');
                                } finally {
                                  setUpdatingOrderId(null);
                                }
                              }}
                              className="min-h-[40px] rounded-lg border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
                            >
                              {updatingOrderId === order.id ? 'Buscando chofer…' : order.externalDeliveryStatus === 'no_driver' ? 'Volver a llamar al chofer' : 'Solicitar chofer OBER'}
                            </button>
                          )}
                        </div>
                      </div>

                      {items.length > 0 && (
                        <ul className="divide-y divide-black/10 bg-white border border-black/10 rounded-lg px-3.5 py-1 text-xs">
                          {items.map((item) => {
                            const fallbackProduct = catalogProducts.find(
                              (p) => p.id === item.productId
                            );
                            const imgSrc =
                              item.productImageUrl || fallbackProduct?.imageUrl || '';
                            return (
                              <li
                                key={item.id}
                                className="py-2.5 flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-11 h-11 rounded-md overflow-hidden bg-neutral-100 border border-black/10 shrink-0">
                                    <ResilientImage
                                      src={imgSrc}
                                      alt={item.productName}
                                      fallbackTitle={item.productName}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <span className="truncate">
                                    <span className="font-semibold tabular-nums">
                                      {item.quantity}x
                                    </span>{' '}
                                    {item.productName}{' '}
                                    {item.variant ? `(${item.variant})` : ''}
                                  </span>
                                  {Array.isArray(item.selectedExtras) && item.selectedExtras.length > 0 && (
                                    <span className="block mt-1 text-[11px] leading-relaxed text-[#6B6A65]">
                                      Extras: {item.selectedExtras.map((extra) => extra.name + ' (+' + formatPrice(extra.unitPrice, order.currency) + ')').join(', ')}
                                      {typeof item.extrasAmount === 'number' && item.extrasAmount > 0 && (
                                        <span className="block font-medium text-[#4B4A45]">
                                          Adicionales: {formatPrice(item.extrasAmount, order.currency)}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                  <span className="mt-1 block text-[11px] font-semibold text-[#1B5E3A]">
                                    Estado del artículo: {getOrderStatusLabel(item.status || 'pending')}
                                  </span>
                                </div>
                                <div className="flex shrink-0 flex-col items-end gap-1.5">
                                  <span className="tabular-nums text-[#5C5B57]">
                                    {formatPrice(item.subtotal, order.currency)}
                                  </span>
                                  <select
                                    value={item.status || 'pending'}
                                    disabled={updatingOrderItemId === item.id || item.status === 'completed' || item.status === 'cancelled'}
                                    onChange={(event) => void handleOrderItemStatusChange(order, item, event.target.value as OrderStatus)}
                                    aria-label={`Estado de ${item.productName}`}
                                    className="min-h-9 max-w-[155px] rounded-md border border-black/15 bg-white px-2 text-[11px] font-semibold text-[#171716] disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    <option value="pending">Pendiente</option>
                                    <option value="confirmed">Confirmado</option>
                                    <option value="preparing">En preparación</option>
                                    <option value="shipped">Enviado</option>
                                    <option value="completed">Entregado</option>
                                    <option value="cancelled">Cancelado</option>
                                  </select>
                                  {updatingOrderItemId === item.id && <span className="text-[10px] text-[#5C5B57]">Guardando y notificando…</span>}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {!isTerminal && (
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white border border-black/10 rounded-lg p-2.5">
                          <input
                            type="text"
                            value={currentShippingNote}
                            onChange={(e) =>
                              setShippingNotes((prev) => ({
                                ...prev,
                                [order.id]: e.target.value,
                              }))
                            }
                            placeholder="Detalle de envío para el cliente (ej. Motorizado en camino, guía #...)"
                            aria-label={`Nota de envío para pedido ${order.id}`}
                            className="flex-1 min-h-[36px] px-3 py-1.5 text-xs rounded-md border border-black/15 bg-[#FAF9F6]"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            {order.status !== 'shipped' && (
                              <button
                                type="button"
                                disabled={updatingOrderId === order.id}
                                onClick={() =>
                                  handleOrderStatusChange(
                                    order.id,
                                    'shipped',
                                    currentShippingNote
                                  )
                                }
                                className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-md bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span>Marcar enviado</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={updatingOrderId === order.id}
                              onClick={() =>
                                handleOrderStatusChange(
                                  order.id,
                                  order.status,
                                  currentShippingNote
                                )
                              }
                              className="min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md border border-black/15 hover:bg-neutral-50 disabled:opacity-60 cursor-pointer"
                            >
                              Guardar nota
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-[#5C5B57]">
                          {order.notes ? `Nota del cliente: ${order.notes}` : 'Sin notas adicionales'}
                          {order.shippingNote ? ` · Envío: ${order.shippingNote}` : ''}
                        </span>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleCopyTrackingUrl(order.id)}
                            className="inline-flex items-center gap-1 font-medium text-[#171716] hover:underline cursor-pointer"
                          >
                            {copiedTrackingId === order.id ? (
                              <Check className="w-3.5 h-3.5 text-[#1B5E3A]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedTrackingId === order.id
                                ? 'Enlace copiado'
                                : 'Copiar seguimiento'}
                            </span>
                          </button>
                          {ownerWhatsApp && !isTerminal && (
                            <button
                              type="button"
                              onClick={async () => {
                                const popup = window.open('about:blank', '_blank');
                                try {
                                  const token = await issueOwnerOrderActionToken(order.id);
                                  const privateUrl = `${trackingUrl}&propietario=${encodeURIComponent(token)}`;
                                  const message = [
                                    `WhatsShop · Pedido #${order.id.slice(-6).toUpperCase()}`,
                                    `Cliente: ${order.customerName} · ${order.customerPhone || 'Sin teléfono'}`,
                                    `Total: ${formatPrice(order.totalAmount, order.currency)}`,
                                    `Estado actual: ${getOrderStatusLabel(order.status)}`,
                                    'Abre este enlace privado para cambiar el estado del pedido:',
                                    privateUrl,
                                  ].join('\\n');
                                  const destination = `https://wa.me/${ownerWhatsApp}?text=${encodeURIComponent(message)}`;
                                  if (popup) popup.location.href = destination;
                                  else window.location.href = destination;
                                } catch (error) {
                                  popup?.close();
                                  window.alert(error instanceof Error ? error.message : 'No se pudo crear el enlace privado del propietario.');
                                }
                              }}
                              className="inline-flex items-center gap-1.5 font-medium text-[#1B5E3A] hover:underline"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Controles privados en mi WhatsApp</span>
                            </button>
                          )}
                          {customerWa && statusReadyToSend[order.id] && (
                            <a
                              href={customerWa}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 font-medium text-[#1B5E3A] hover:underline"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>{order.status === 'completed' ? 'Enviar enlace de calificación por WhatsApp' : 'Enviar nuevo estado por WhatsApp'}</span>
                            </a>
                          )}
                          {agentWa && assignedAgent && (
                            <button
                              type="button"
                              onClick={async () => {
                                const popup = window.open('about:blank', '_blank');
                                try {
                                  const token = await issueAgentOrderActionToken(order.id);
                                  const privateTrackingUrl = `${window.location.origin}/tienda/${encodeURIComponent(store.slug)}?pedido=${encodeURIComponent(order.id)}&agente=${encodeURIComponent(token)}`;
                                  const privateMessage = agentOrderMessage.replace(trackingUrl, privateTrackingUrl);
                                  const destination = `https://wa.me/${assignedAgent.whatsappNumber.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(privateMessage)}`;
                                  if (popup) popup.location.href = destination;
                                  else window.location.href = destination;
                                } catch (error) {
                                  popup?.close();
                                  window.alert(error instanceof Error ? error.message : 'No se pudo preparar el enlace privado del agente.');
                                }
                              }}
                              className="inline-flex items-center gap-1.5 font-medium text-[#1B5E3A] hover:underline"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              <span>Enviar pedido y enlace privado al agente</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

function OrderPaymentProofCard({
  path, paymentStatus, deliveryPreference, orderStatus, externalDeliveryStatus, externalDeliveryId, busy, onConfirm, onRequestOber, onReject,
}: {
  path?: string; paymentStatus?: string; deliveryPreference?: string; orderStatus?: string; externalDeliveryStatus?: string; externalDeliveryId?: string | null; busy: boolean;
  onConfirm: () => void; onRequestOber: () => void; onReject: () => void;
}) {
  const [url, setUrl] = useState('');
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    let active = true;
    if (!path) { setUrl(''); setLoadError(''); return () => { active = false; }; }
    void getOrderPaymentProofUrl(path).then(value => { if (active) setUrl(value); })
      .catch(error => { if (active) setLoadError(error instanceof Error ? error.message : 'No se pudo cargar el comprobante.'); });
    return () => { active = false; };
  }, [path]);
  const deliveryStatus = externalDeliveryStatus || 'not_requested';
  const isFinalized = orderStatus === 'completed' || deliveryStatus === 'delivered';
  const awaitingReview = paymentStatus === 'submitted' && !isFinalized;
  const canRequestOber = deliveryPreference === 'ober' && paymentStatus === 'verified'
    && orderStatus === 'confirmed' && !isFinalized
    && (!externalDeliveryId || ['no_driver', 'failed', 'cancelled'].includes(deliveryStatus));
  const isPdf = /\\.pdf(?:$|\\?)/i.test(path || '');
  return (
    <div className={`mt-2 block w-full min-w-0 max-w-none overflow-hidden rounded-xl border sm:max-w-[360px] ${isFinalized ? 'border-red-300 bg-red-50' : 'border-emerald-200 bg-white'}`}>
      {path && <>
        <div className="relative min-h-28 bg-[#F1F0EC]">
          {url && (isPdf
            ? <a href={url} target="_blank" rel="noreferrer" className="flex min-h-28 items-center justify-center text-sm font-semibold text-[#1B5E3A] underline">Ver comprobante PDF</a>
            : <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Comprobante de pago enviado por el cliente" className="block max-h-64 w-full object-contain" /></a>)}
          {!url && <p className="p-5 text-center text-xs text-[#5C5B57]">{loadError || 'Cargando comprobante…'}</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-100 p-2.5 text-xs">
          <span className={`font-bold ${isFinalized ? 'text-red-700' : 'text-[#1B5E3A]'}`}>{isFinalized ? 'FINALIZADO · NO SE PUEDE VOLVER A SOLICITAR OBER' : paymentStatus === 'verified' ? 'Pago confirmado' : paymentStatus === 'rejected' ? 'Comprobante rechazado' : awaitingReview ? 'Comprobante pendiente de validar' : 'Revisar comprobante'}</span>
          {url && <a href={url} download target="_blank" rel="noreferrer" className="font-semibold text-[#1B5E3A] underline">Descargar archivo</a>}
        </div>
      </>}
      {deliveryPreference === 'ober' && (
        <div className={`border-t p-3 ${deliveryStatus === 'no_driver' || deliveryStatus === 'failed' ? 'border-amber-200 bg-amber-50' : deliveryStatus === 'delivered' ? 'border-red-200 bg-red-50' : deliveryStatus === 'in_transit' ? 'border-blue-200 bg-blue-50' : deliveryStatus === 'at_pickup' ? 'border-sky-200 bg-sky-50' : deliveryStatus === 'accepted' ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}>
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-600">Seguimiento del chofer · OBER</p>
          <div className="mt-1 flex flex-wrap gap-2">
            <span className={`inline-flex rounded-full px-3 py-1.5 text-xs font-extrabold ${deliveryStatus === 'no_driver' || deliveryStatus === 'failed' ? 'bg-amber-200 text-amber-950' : deliveryStatus === 'delivered' ? 'bg-red-200 text-red-900' : deliveryStatus === 'in_transit' ? 'bg-blue-200 text-blue-900' : deliveryStatus === 'at_pickup' ? 'bg-sky-200 text-sky-900' : deliveryStatus === 'accepted' ? 'bg-emerald-200 text-emerald-900' : 'bg-slate-200 text-slate-900'}`}>
              {({ not_requested: 'Pendiente de solicitud', dispatch_pending: 'Preparando solicitud', searching: 'Buscando chofer', assigned: 'Chofer asignado', accepted: 'Recibido por el chofer', at_pickup: 'Chofer llegó al comercio', picked_up: 'Pedido recogido por el chofer', in_transit: 'Chofer en camino · pedido en camino', delivered: 'Entregado', no_driver: 'No hay chofer disponible', failed: 'No se pudo completar la solicitud', cancelled: 'Servicio cancelado' } as Record<string, string>)[deliveryStatus] || 'Solicitud enviada'}
            </span>
            {deliveryStatus === 'accepted' && <span className="inline-flex rounded-full bg-blue-200 px-3 py-1.5 text-xs font-extrabold text-blue-900">Chofer en camino al comercio</span>}
          </div>
          <p className="mt-2 text-xs text-slate-700">
            {deliveryStatus === 'not_requested' ? 'El pago debe aprobarse para enviar la solicitud a OBER.' : deliveryStatus === 'no_driver' ? 'OBER no encontró un chofer disponible. Puedes volver a llamar desde aquí.' : deliveryStatus === 'delivered' ? 'El chofer confirmó que el pedido fue entregado.' : deliveryStatus === 'in_transit' ? 'El chofer lleva el pedido hacia el cliente.' : deliveryStatus === 'at_pickup' ? 'El chofer llegó al comercio para recoger el pedido.' : deliveryStatus === 'accepted' ? 'El chofer recibió y aceptó la solicitud.' : deliveryStatus === 'searching' ? 'OBER está buscando un chofer disponible.' : 'El estado se actualizará automáticamente cuando OBER informe el siguiente movimiento.'}
          </p>
          {canRequestOber && (
            <button type="button" disabled={busy} onClick={onRequestOber}
              className="mt-3 min-h-12 w-full rounded-lg bg-emerald-700 px-4 py-3 text-sm font-extrabold text-white shadow-md hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 disabled:opacity-60">
              {busy ? 'LLAMANDO AL CHOFER…' : deliveryStatus === 'no_driver' ? 'VOLVER A LLAMAR AL CHOFER' : 'LLAMAR AL CHOFER OBER'}
            </button>
          )}
        </div>
      )}
      {awaitingReview && (
        <div className="space-y-2 border-t border-emerald-100 bg-emerald-50 p-3">
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="min-h-14 w-full touch-manipulation rounded-lg bg-emerald-700 px-3 py-3 text-sm font-bold leading-snug text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-900 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Confirmando pago y solicitando chofer…' : deliveryPreference === 'ober' ? '✓ Confirmar pago y solicitar chofer OBER' : '✓ Confirmar comprobante y pedido'}
          </button>
          <button type="button" disabled={busy} onClick={onReject} className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 disabled:opacity-50">
            Rechazar comprobante
          </button>
        </div>
      )}
    </div>
  );
}