import { ArrowLeft, ArrowRight, CheckCircle2, Copy, ImagePlus, Loader2, MessageCircle, ShieldCheck, Store } from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { checkSlugAvailable, createAccountAndStore, slugifyStoreName, uploadValidatedImage, uploadStoreVerificationDocument, PLAN_CATALOG, getSubscriptionConfiguration } from '../lib/catalogService';
import { SUBSCRIPTION_OPTIONS, type SubscriptionChoice } from '../lib/subscriptionPlans';
import type { StoreRecord, UserProfile, PaymentMethodConfig, SubscriptionPlanConfig, CurrencyCode } from '../types/catalog';
import { CURRENCY_OPTIONS } from '../data/currencies';
import { compressImageFile } from '../utils/catalogHelpers';
import { supabase } from '../lib/supabase';
import { trackPlatformEvent } from '../lib/platformAnalytics';
import { STORE_CATEGORIES } from '../data/storeCategories';

const COUNTRY_CODES = [
  { code: '+505', label: 'Nicaragua (+505)' }, { code: '+506', label: 'Costa Rica (+506)' },
  { code: '+503', label: 'El Salvador (+503)' }, { code: '+504', label: 'Honduras (+504)' },
  { code: '+502', label: 'Guatemala (+502)' }, { code: '+507', label: 'Panamá (+507)' },
  { code: '+52', label: 'México (+52)' }, { code: '+1', label: 'EE. UU. / Canadá (+1)' },
  { code: '+57', label: 'Colombia (+57)' }, { code: '+51', label: 'Perú (+51)' },
  { code: '+56', label: 'Chile (+56)' }, { code: '+54', label: 'Argentina (+54)' },
  { code: '+34', label: 'España (+34)' },
];


type PublicMembershipPrice = {
  plan_id: string;
  monthly_total_usd: number;
  annual_total_usd: number;
  monthly_promotion_discount_usd: number;
  annual_promotion_discount_usd: number;
  annual_discount_percent: number;
  promotion_names: string[];
};

interface OnboardingFlowProps {
  user: AppUser;
  existingProfile: UserProfile | null;
  onComplete: (store: StoreRecord) => Promise<void>;
  onCancel: () => void;
}

export function OnboardingFlow({ user, existingProfile, onComplete, onCancel }: OnboardingFlowProps) {
  const referralCode = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase() || '';
  const [promoterReferral, setPromoterReferral] = useState<{ name: string; code: string } | null>(null);
  const [referralStatus, setReferralStatus] = useState<'none' | 'loading' | 'valid' | 'invalid'>('none');
  // Preserve the new-store checkout when mobile browsers suspend/remount the page
  // while the native document picker is open. Only paths and form values are saved.
  const onboardingDraftKey = `whatsshop:onboarding-draft:${user.uid}`;
  type OnboardingDraft = {
    countryCode?: string; storeCountryCode?: string; phoneDigits?: string; ownerName?: string; storeName?: string;
    slug?: string; slugTouched?: boolean; tagline?: string; storeCategory?: string; currency?: CurrencyCode;
    logoUrl?: string; heroImageUrl?: string; seedStarterProducts?: boolean;
    selectedPlan?: SubscriptionChoice; billingCycle?: 'monthly' | 'annual'; storeAddress?: string; city?: string; region?: string; latitude?: number | null; longitude?: number | null; receiptImageUrl?: string; referenceNumber?: string;
    selectedPaymentMethodId?: string; addVerification?: boolean; verificationMonths?: 1 | 12;
    identityDocumentPath?: string; businessDocumentPath?: string;
  };
  const [savedOnboardingDraft] = useState<OnboardingDraft>(() => {
    try {
      const raw = window.localStorage.getItem(onboardingDraftKey);
      return raw ? JSON.parse(raw) as OnboardingDraft : {};
    } catch { return {}; }
  });
  const persistOnboardingDraft = (overrides: Partial<OnboardingDraft> = {}) => {
    try {
      window.localStorage.setItem(onboardingDraftKey, JSON.stringify({
        countryCode, storeCountryCode, phoneDigits, ownerName, storeName, slug, slugTouched, tagline, storeCategory, currency,
        logoUrl, heroImageUrl, seedStarterProducts, selectedPlan, billingCycle, storeAddress, city, region, latitude, longitude, receiptImageUrl, referenceNumber,
        ...overrides,
        selectedPaymentMethodId, addVerification, verificationMonths,
        identityDocumentPath: overrides.identityDocumentPath ?? identityDocumentPath,
        businessDocumentPath: overrides.businessDocumentPath ?? businessDocumentPath,
      }));
    } catch { /* Keep the form usable when browser storage is unavailable. */ }
  };
  const accountPhone = user.phone || existingProfile?.whatsappNumber || '';
  const initialCountryCode = COUNTRY_CODES.find((item) => accountPhone.startsWith(item.code))?.code || existingProfile?.countryCode || '+505';
  const initialPhoneDigits = accountPhone.startsWith(initialCountryCode)
    ? accountPhone.slice(initialCountryCode.length).replace(/\D/g, '')
    : accountPhone.replace(/\D/g, '');
  const isPhoneVerified = Boolean(user.phoneVerified) || Boolean(existingProfile?.whatsappVerified);
  const [countryCode, setCountryCode] = useState(savedOnboardingDraft.countryCode || initialCountryCode);
  const [storeCountryCode, setStoreCountryCode] = useState(savedOnboardingDraft.storeCountryCode || initialCountryCode);
  const [phoneDigits, setPhoneDigits] = useState(savedOnboardingDraft.phoneDigits || initialPhoneDigits);
  const [ownerName, setOwnerName] = useState(savedOnboardingDraft.ownerName ?? existingProfile?.ownerName ?? user.displayName ?? '');
  const [storeName, setStoreName] = useState(savedOnboardingDraft.storeName || '');
  const [slug, setSlug] = useState(savedOnboardingDraft.slug || '');
  const [slugTouched, setSlugTouched] = useState(Boolean(savedOnboardingDraft.slugTouched));
  const [slugStatus, setSlugStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [tagline, setTagline] = useState(savedOnboardingDraft.tagline || '');
  const [storeCategory, setStoreCategory] = useState(savedOnboardingDraft.storeCategory || 'tienda');
  const [currency, setCurrency] = useState<CurrencyCode>(savedOnboardingDraft.currency || 'NIO');
  const [currencySearch, setCurrencySearch] = useState('');
  const [logoUrl, setLogoUrl] = useState(savedOnboardingDraft.logoUrl || '');
  const [heroImageUrl, setHeroImageUrl] = useState(savedOnboardingDraft.heroImageUrl || '');
  const seedStarterProducts = true;
  const [uploading, setUploading] = useState<'logo' | 'hero' | 'receipt' | 'identity' | 'business' | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionChoice>(savedOnboardingDraft.selectedPlan || 'trial');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(savedOnboardingDraft.billingCycle || 'monthly');
  const [storeAddress, setStoreAddress] = useState(savedOnboardingDraft.storeAddress || '');
  const [city, setCity] = useState(savedOnboardingDraft.city || '');
  const [region, setRegion] = useState(savedOnboardingDraft.region || '');
  const [latitude, setLatitude] = useState<number | null>(savedOnboardingDraft.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(savedOnboardingDraft.longitude ?? null);
  const [locationMessage, setLocationMessage] = useState('');
  const [receiptImageUrl, setReceiptImageUrl] = useState(savedOnboardingDraft.receiptImageUrl || '');
  const [referenceNumber, setReferenceNumber] = useState(savedOnboardingDraft.referenceNumber || '');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanConfig[]>([]);
  const [publicMembershipPricing, setPublicMembershipPricing] = useState<PublicMembershipPrice[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState(savedOnboardingDraft.selectedPaymentMethodId || '');
  const [paymentDetailsCopied, setPaymentDetailsCopied] = useState(false);
  const [addVerification, setAddVerification] = useState(Boolean(savedOnboardingDraft.addVerification));
  const [verificationMonths, setVerificationMonths] = useState<1 | 12>(savedOnboardingDraft.verificationMonths || 1);
  const [identityDocumentPath, setIdentityDocumentPath] = useState(savedOnboardingDraft.identityDocumentPath || '');
  const [businessDocumentPath, setBusinessDocumentPath] = useState(savedOnboardingDraft.businessDocumentPath || '');
  const selectedOption = SUBSCRIPTION_OPTIONS[selectedPlan];
  const annualCheckBonus = billingCycle === 'annual' && !selectedOption.introductory;
  const selectedPaymentMethod = paymentMethods.find((method) => method.id === selectedPaymentMethodId && method.enabled && (selectedOption.isTrial ? (addVerification && method.verification) : (method.subscriptions && (!addVerification || annualCheckBonus || method.verification))));

  const copyPaymentDetails = async () => {
    const accountDetails = (selectedPaymentMethod?.walletAddress || selectedPaymentMethod?.details || '').trim();
    if (!accountDetails) return;
    try {
      await navigator.clipboard.writeText(accountDetails);
      setPaymentDetailsCopied(true);
    } catch {
      setError('No se pudo copiar automáticamente. Mantén presionado el número de cuenta para copiarlo.');
    }
  };
  const configuredPlan = subscriptionPlans.find((plan) => plan.id === selectedOption.configId && plan.enabled);
  const effectiveDurationMonths = billingCycle === 'annual' && !selectedOption.introductory ? 12 : 1;
  const liveSelectedPrice = publicMembershipPricing.find((price) => price.plan_id === configuredPlan?.id);
  const effectivePriceUsd = liveSelectedPrice
    ? (billingCycle === 'annual' && !selectedOption.introductory ? liveSelectedPrice.annual_total_usd : liveSelectedPrice.monthly_total_usd)
    : configuredPlan ? (billingCycle === 'annual' && !selectedOption.introductory ? configuredPlan.priceUsd * 12 * (1 - (configuredPlan.annualDiscountPercent ?? 20) / 100) : configuredPlan.priceUsd) : Number(selectedOption.price.replace(/[^0-9.]/g, ''));
  const getDisplayedPlanPrice = (option: typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]) => {
    const live = publicMembershipPricing.find((price) => price.plan_id === option.configId);
    const fallback = subscriptionPlans.find((plan) => plan.id === option.configId);
    const amount = live
      ? (billingCycle === 'annual' && !option.introductory ? live.annual_total_usd : live.monthly_total_usd)
      : (billingCycle === 'annual' && !option.introductory
        ? (fallback?.priceUsd ?? Number(option.price.replace(/[^0-9.]/g, ''))) * 12 * (1 - ((fallback?.annualDiscountPercent ?? 20) / 100))
        : (fallback?.priceUsd ?? Number(option.price.replace(/[^0-9.]/g, ''))));
    return String.fromCharCode(36) + Number(amount).toFixed(2) + ' USD / ' + (billingCycle === 'annual' && !option.introductory ? 'año' : 'mes');
  };
  const getPromotionSavings = (option: typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]) => {
    const live = publicMembershipPricing.find((price) => price.plan_id === option.configId);
    return billingCycle === 'annual' && !option.introductory
      ? Number(live?.annual_promotion_discount_usd || 0)
      : Number(live?.monthly_promotion_discount_usd || 0);
  };
  const [submitting, setSubmitting] = useState(false);
  const completedStore = useRef<StoreRecord | null>(null);
  const pendingImage = useRef<{ file: File; kind: 'logo' | 'hero' | 'receipt' } | null>(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [imageProgress, setImageProgress] = useState(0);
  const [imageError, setImageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!referralCode) {
      setPromoterReferral(null);
      setReferralStatus('none');
      return () => { active = false; };
    }
    setReferralStatus('loading');
    Promise.resolve(supabase.rpc('get_public_sales_agent_referral', { p_referral_code: referralCode }))
      .then(({ data, error: lookupError }) => {
        if (!active) return;
        const row = Array.isArray(data) ? data[0] : data;
        if (lookupError || !row?.is_valid || !row?.promoter_name) {
          setPromoterReferral(null);
          setReferralStatus('invalid');
          return;
        }
        setPromoterReferral({ name: String(row.promoter_name), code: String(row.referral_code || referralCode) });
        setReferralStatus('valid');
      })
      .catch(() => {
        if (!active) return;
        setPromoterReferral(null);
        setReferralStatus('invalid');
      });
    return () => { active = false; };
  }, [referralCode]);

  useEffect(() => {
    persistOnboardingDraft();
  }, [onboardingDraftKey, countryCode, storeCountryCode, phoneDigits, ownerName, storeName, slug, slugTouched, tagline, storeCategory, currency, logoUrl, heroImageUrl, seedStarterProducts, selectedPlan, billingCycle, storeAddress, city, region, latitude, longitude, receiptImageUrl, referenceNumber, selectedPaymentMethodId, addVerification, verificationMonths, identityDocumentPath, businessDocumentPath]);

  useEffect(() => {
    let active = true;
    const loadConfiguration = () => {
      getSubscriptionConfiguration().then((config) => {
        if (!active) return;
        const available = config.paymentMethods.filter((method) => method.enabled && method.subscriptions);
        setPaymentMethods(config.paymentMethods);
        setSubscriptionPlans(config.subscriptionPlans);
        void supabase.rpc('get_public_membership_pricing').then(({ data, error: pricingError }) => {
          if (!active || pricingError || !Array.isArray(data)) return;
          setPublicMembershipPricing(data as PublicMembershipPrice[]);
        });
        setSelectedPlan((current) => {
          if (config.subscriptionPlans.some((plan) => plan.id === SUBSCRIPTION_OPTIONS[current].configId && plan.enabled)) return current;
          const firstAvailable = (Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).find(([, option]) => config.subscriptionPlans.some((plan) => plan.id === option.configId && plan.enabled));
          return firstAvailable?.[0] || 'monthly';
        });
        setSelectedPaymentMethodId((current) => available.some((method) => method.id === current) ? current : (available[0]?.id || ''));
      }).catch(() => {});
    };
    loadConfiguration();
    const channel = supabase.channel('onboarding-live-platform-plans')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings', filter: 'id=eq.plans' }, loadConfiguration)
      .subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!slugTouched) setSlug(slugifyStoreName(storeName));
  }, [storeName, slugTouched]);

  useEffect(() => {
    const clean = slugifyStoreName(slug);
    if (clean.length < 3) { setSlugStatus('idle'); return; }
    setSlugStatus('checking');
    const timer = window.setTimeout(() => {
      checkSlugAvailable(clean).then((available) => setSlugStatus(available ? 'available' : 'taken')).catch(() => setSlugStatus('idle'));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [slug]);

  useEffect(() => () => { if (logoPreview) URL.revokeObjectURL(logoPreview); }, [logoPreview]);

  const uploadImage = async (file: File, kind: 'logo' | 'hero' | 'receipt') => {
    if (uploading || submitting) return;
    pendingImage.current = { file, kind };
    setError(null);
    setImageError(null);
    setImageProgress(0);
    setUploading(kind);
    if (kind === 'logo') setLogoPreview(URL.createObjectURL(file));
    try {
      const dataUrl = await compressImageFile(file, kind === 'logo' ? 512 : 1400);
      setImageProgress(40);
      const uploaded = await uploadValidatedImage(dataUrl, existingProfile?.storageUsedBytes ?? 0, kind === 'receipt' ? 5 : 20);
      if (kind === 'logo') { setLogoUrl(uploaded.url); persistOnboardingDraft({ logoUrl: uploaded.url }); setLogoPreview(''); }
      else if (kind === 'hero') { setHeroImageUrl(uploaded.url); persistOnboardingDraft({ heroImageUrl: uploaded.url }); }
      else { setReceiptImageUrl(uploaded.url); persistOnboardingDraft({ receiptImageUrl: uploaded.url }); }
      pendingImage.current = null;
      setImageProgress(100);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo subir la imagen. Usa JPG, PNG o WebP.';
      setError(message);
      setImageError(message);
    } finally { setUploading(null); }
  };

  const handleImage = (event: ChangeEvent<HTMLInputElement>, kind: 'logo' | 'hero' | 'receipt') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void uploadImage(file, kind);
  };

  const handleVerificationDocument = async (event: ChangeEvent<HTMLInputElement>, kind: 'identity' | 'business') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(kind);
    try {
      const path = await uploadStoreVerificationDocument(file);
      if (kind === 'identity') {
        setIdentityDocumentPath(path);
        persistOnboardingDraft({ identityDocumentPath: path });
      } else {
        setBusinessDocumentPath(path);
        persistOnboardingDraft({ businessDocumentPath: path });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el documento.');
    } finally {
      setUploading(null);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLock.current || uploading) return;
    if (completedStore.current) {
      try { await onComplete(completedStore.current); } catch { setError('Tu tienda ya está creada. No necesitas registrarla otra vez; vuelve al panel para abrirla.'); }
      return;
    }
    setError(null);
    const phone = phoneDigits.replace(/\D/g, '');
    if (phone.length < 6) { setError('Ingresa un número de WhatsApp válido con código de país.'); return; }
    if (ownerName.trim().length < 2 || storeName.trim().length < 2) { setError('Completa el nombre del propietario y el nombre de la tienda.'); return; }
    if (storeAddress.trim().length < 6 || city.trim().length < 2) { setError('Ingresa la dirección exacta y la ciudad de tu comercio.'); return; }
    const cleanSlug = slugifyStoreName(slug);
    if (cleanSlug.length < 3) { setError('El enlace de tu tienda debe tener al menos 3 caracteres válidos.'); return; }
    if (!storeCategory) { setError('Selecciona la categoría de tu comercio.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !receiptImageUrl) { setError('Adjunta una imagen del comprobante de transferencia para continuar.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !selectedPaymentMethod) { setError('No hay un método de pago disponible para este pago. Contacta al administrador.'); return; }
    if (addVerification && (!identityDocumentPath || !businessDocumentPath)) { setError('Para verificar la tienda debes adjuntar el documento de identidad y el registro comercial.'); return; }

    if (referralCode && referralStatus !== 'valid') {
      setError(referralStatus === 'loading' ? 'Estamos verificando el enlace del promotor. Espera un momento.' : 'El enlace de referido no es válido o el promotor está inactivo. Verifica la URL antes de registrar la tienda.');
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    try {
      // Recheck the slug at submit time; the debounced preview may still be pending on mobile.
      setSlugStatus('checking');
      const slugAvailable = await checkSlugAvailable(cleanSlug);
      if (!slugAvailable) {
        setSlugStatus('taken');
        throw new Error('Este enlace ya está ocupado. Cambia el nombre de la tienda para continuar.');
      }
      setSlugStatus('available');
      const store = await createAccountAndStore({
        uid: user.uid,
        email: user.email || '',
        ownerName: ownerName.trim(),
        countryCode,
        storeCountryCode,
        whatsappNumber: `${countryCode}${phone}`,
        whatsappVerified: isPhoneVerified,
        storeName: storeName.trim(),
        slug: cleanSlug,
        tagline: tagline.trim(),
        storeCategory,
        currency,
        seedStarterProducts,
        plan: selectedOption.plan,
        durationMonths: selectedOption.isTrial ? 0 : effectiveDurationMonths,
        isTrial: selectedOption.isTrial,
        subscriptionPlanId: selectedOption.configId,
        annualBilling: annualCheckBonus,
        storeAddress: storeAddress.trim(), city: city.trim(), region: region.trim(), latitude, longitude,
        receiptImageUrl,
        referenceNumber,
        paymentMethodId: selectedPaymentMethod?.id,
        paymentMethodName: selectedPaymentMethod?.name,
        paymentMethodDetails: selectedPaymentMethod?.details,
        paymentCheckoutUrl: selectedPaymentMethod?.checkoutUrl,
        referralCode,
        logoUrl,
        heroImageUrl,
        verificationMonths: addVerification && !annualCheckBonus ? verificationMonths : undefined,
        verificationDocuments: addVerification && !annualCheckBonus ? [
          { documentType: 'identity' as const, storagePath: identityDocumentPath },
          { documentType: 'business_registration' as const, storagePath: businessDocumentPath },
        ] : undefined,
      });
      completedStore.current = store;
      try { window.localStorage.removeItem(onboardingDraftKey); } catch { /* ignore unavailable storage */ }
      await onComplete(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear tu catálogo.');
    } finally { submitLock.current = false; setSubmitting(false); }
  };

  return (
    <div className="onboarding-shell min-h-screen bg-[#FAF9F6] text-[#171716] py-8 px-4">
      <div className="onboarding-container max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <button type="button" onClick={onCancel} className="min-h-[40px] px-3 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg border border-black/10 bg-white"><ArrowLeft className="w-4 h-4" />Volver</button>
          <span className="text-xs text-[#5C5B57] truncate max-w-[220px]">{user.phone || user.email || ''}</span>
        </div>
        <div className="onboarding-card bg-white border border-black/10 rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><Store className="w-5 h-5 text-[#1B5E3A]" /></div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">Crea tu tienda en WhatsShop</h1>
            <p className="text-sm text-[#5C5B57]">Elige el plan que mejor se adapte a tu comercio. El primer mes de prueba cuesta $1. El descuento anual se muestra en cada plan y puede ser actualizado por el administrador general.</p>
          </div>
          {error && <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
          {referralCode && (
            <section aria-live="polite" className={`rounded-xl border p-4 space-y-1 ${referralStatus === 'valid' ? 'border-emerald-300 bg-emerald-50' : referralStatus === 'invalid' ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
              <div className="flex items-center gap-2">
                <ShieldCheck className={`h-5 w-5 shrink-0 ${referralStatus === 'valid' ? 'text-emerald-700' : referralStatus === 'invalid' ? 'text-red-700' : 'text-amber-700'}`} />
                <p className="text-sm font-semibold">{referralStatus === 'valid' ? 'Promotor que te invitó' : referralStatus === 'loading' ? 'Verificando enlace de promotor…' : 'No se pudo verificar el promotor'}</p>
              </div>
              {referralStatus === 'valid' && promoterReferral && <><p className="text-sm font-semibold text-emerald-900">{promoterReferral.name}</p><p className="text-xs text-emerald-800">Código de referido: {promoterReferral.code}</p><p className="text-xs text-emerald-800">Este es el enlace de referido asociado a tu registro.</p></>}
              {referralStatus === 'invalid' && <p className="text-xs text-red-800">El enlace puede estar incorrecto o el promotor no está activo. No continúes con este enlace; solicita el URL correcto.</p>}
              {referralStatus === 'loading' && <p className="text-xs text-amber-800">Estamos confirmando que el enlace pertenece a un promotor activo.</p>}
            </section>
          )}
          <form noValidate onSubmit={handleSubmit} className="space-y-5">
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Logo e imagen de tu tienda</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'logo' ? 'Subiendo logo…' : logoUrl ? 'Imagen cargada · cambiar logo' : 'Subir logotipo'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'logo')} disabled={Boolean(uploading) || submitting} className="sr-only" /></label>
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'hero' ? 'Subiendo portada…' : heroImageUrl ? 'Portada cargada · cambiar' : 'Subir portada'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'hero')} disabled={Boolean(uploading) || submitting} className="sr-only" /></label>
              </div>
              {(logoPreview || logoUrl) && <img src={logoPreview || logoUrl} alt="Vista previa del logo" className="h-24 w-24 rounded-lg object-contain border border-border" />}
              {uploading && <progress aria-label="Carga de imagen" value={imageProgress} max={100} className="w-full" />}
              {imageError && <div role="alert" className="text-xs text-destructive">{imageError}<button type="button" onClick={() => { const pending = pendingImage.current; if (pending) void uploadImage(pending.file, pending.kind); }} className="ml-2 underline">Reintentar carga</button></div>}
            </section>

            <section className="p-4 rounded-xl bg-[#FAF9F6] border border-black/10 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2"><MessageCircle className="w-4 h-4 text-[#1B5E3A]" />Tu número de WhatsApp</h2>
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
                <select value={countryCode} disabled={isPhoneVerified} onChange={(e) => setCountryCode(e.target.value)} className="min-h-[44px] px-3 rounded-lg border border-black/15 bg-white text-sm">{COUNTRY_CODES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>
                <input type="tel" required disabled={isPhoneVerified} value={phoneDigits} onChange={(e) => setPhoneDigits(e.target.value.replace(/[^\d\s-]/g, ''))} placeholder="Número de WhatsApp" className="min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm" />
              </div>
              <p className="text-[11px] text-[#5C5B57]">{isPhoneVerified ? 'Número verificado con tu código de WhatsApp.' : 'Este número recibirá los pedidos de tu tienda.'}</p>
            </section>
            <section className="p-4 rounded-xl bg-[#FAF9F6] border border-black/10 space-y-3">
              <h2 className="text-sm font-semibold">Selecciona tu plan</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).filter(([, option]) => subscriptionPlans.some((plan) => plan.id === option.configId && plan.enabled)).map(([key, option]) => (
                  <label key={key} className={`p-3 rounded-lg border bg-white flex items-start gap-3 cursor-pointer ${selectedPlan === key ? 'border-[#1B5E3A] ring-1 ring-[#1B5E3A]' : 'border-black/15'}`}>
                    <input type="radio" name="subscriptionPlan" value={key} checked={selectedPlan === key} onChange={() => { setSelectedPlan(key); void trackPlatformEvent('membership_plan_selected', '/crear', countryCode); void trackPlatformEvent('membership_checkout_started', '/crear', countryCode); if (option.introductory) setBillingCycle('monthly'); }} className="mt-1 accent-[#1B5E3A]" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{(subscriptionPlans.find((plan) => plan.id === option.configId && plan.enabled)?.label || option.label)} · {getDisplayedPlanPrice(option)}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{subscriptionPlans.find((plan) => plan.id === option.configId)?.description || option.description}</span>
                      {getPromotionSavings(option) > 0 && <span className="mt-1 block text-[11px] font-semibold text-emerald-700">Promoción activa: ahorras ${getPromotionSavings(option).toFixed(2)} USD {billingCycle === 'annual' ? 'en el pago anual' : 'este mes'}.</span>}
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {(subscriptionPlans.find((plan) => plan.id === option.configId)?.features?.length ? subscriptionPlans.find((plan) => plan.id === option.configId)!.features! : PLAN_CATALOG[option.plan].features).map((feature) => (
                          <li key={feature} className="flex gap-1.5">
                            <span className="text-[#1B5E3A]">✓</span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </span>
                  </label>
                ))}
              </div>
              {selectedPlan !== 'trial' && <div className="rounded-xl border border-[#1B5E3A]/20 bg-[#F2F8F2] p-4 space-y-2"><p className="text-xs font-semibold text-[#1B5E3A]">Forma de pago</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setBillingCycle('monthly')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'monthly' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Mensual · ${configuredPlan?.priceUsd.toFixed(2) || '—'}</button><button type="button" onClick={() => setBillingCycle('annual')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'annual' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Anual · {configuredPlan?.annualDiscountPercent ?? 20}% menos</button></div><p className="text-[11px] text-[#5C5B57]">{billingCycle === 'annual' ? `Total anual: ${effectivePriceUsd.toFixed(2)} USD. Descuento aplicado: ${configuredPlan?.annualDiscountPercent ?? 20}%.` : `Puedes cambiar a facturación anual y ahorrar un ${configuredPlan?.annualDiscountPercent ?? 20}%.`}</p></div>}
              {annualCheckBonus ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 space-y-1" role="status">
                  <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-sky-600" />¡Check azul gratis por 1 año!</div>
                  <p className="text-xs">Este plan anual incluye la insignia azul de tienda verificada durante 12 meses, sin costo adicional. Se activará automáticamente cuando el administrador confirme tu pago. No necesitas contratar el complemento ni enviar documentos para esta promoción.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={addVerification} onChange={(e) => setAddVerification(e.target.checked)} className="mt-1 accent-sky-600" />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-semibold text-sky-900"><ShieldCheck className="w-4 h-4" />Agregar insignia azul de tienda verificada</span>
                    <span className="block mt-1 text-xs text-sky-800">Complemento opcional para tu membresía. También podrás solicitarlo después.</span>
                  </span>
                </label>
                {addVerification && (
                  <div className="space-y-3 border-t border-sky-200 pt-3">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 1} onChange={() => setVerificationMonths(1)} className="mr-2 accent-sky-600" />
                        <strong>$8 · mensual</strong>
                      </label>
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 12} onChange={() => setVerificationMonths(12)} className="mr-2 accent-sky-600" />
                        <strong>$84 · anual</strong>
                      </label>
                    </div>
                    <p className="text-xs font-semibold text-sky-900">Documentación obligatoria</p>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Documento de identidad del propietario o representante
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'identity' ? 'Subiendo identificación…' : identityDocumentPath ? 'Cambiar imagen de identificación' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {identityDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> Identificación cargada correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Registro comercial, RUC o documento que acredite el negocio
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'business' ? 'Subiendo RUC…' : businessDocumentPath ? 'Cambiar imagen del RUC' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {businessDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> RUC cargado correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              )}
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Método de pago</p>
                    <select value={selectedPaymentMethodId} onChange={(e) => { setSelectedPaymentMethodId(e.target.value); setPaymentDetailsCopied(false); }} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 text-sm">
                      {paymentMethods.filter((method) => method.enabled && (method.subscriptions || (selectedOption.isTrial && addVerification && method.verification))).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                    </select>
                    {selectedPaymentMethod ? <>
                      {selectedPaymentMethod.type === 'cryptocurrency' ? <>
                        <div className="space-y-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3">
                          <p className="text-xs font-semibold text-[#171716]">Datos para pagar con criptomoneda</p>
                          {selectedPaymentMethod.cryptoCurrency && <p className="text-xs text-[#5C5B57]">Moneda: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoCurrency}</strong></p>}
                          {selectedPaymentMethod.cryptoNetwork && <p className="text-xs text-[#5C5B57]">Red: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoNetwork}</strong></p>}
                          {selectedPaymentMethod.walletAddress && <div className="space-y-2"><p className="break-all text-xs font-semibold text-[#171716]">{selectedPaymentMethod.walletAddress}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar dirección wallet'}</button></div>}
                        </div>
                      </> : selectedPaymentMethod.details && <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3"><p className="min-w-0 flex-1 break-words text-sm font-semibold text-[#171716]">{selectedPaymentMethod.details}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar número de cuenta'}</button></div>}
                      {selectedPaymentMethod.instructions && <p className="text-xs text-[#5C5B57]">{selectedPaymentMethod.instructions}</p>}
                      {selectedPaymentMethod.checkoutUrl && <a href={selectedPaymentMethod.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">Abrir pasarela de pago</a>}
                    </> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos de pago.</p>}
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(effectivePriceUsd + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
                  </div>
                  <label className="block text-xs font-medium text-[#5C5B57]">
                    Comprobante de transferencia (obligatorio)
                    <span className="mt-1 min-h-[42px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-2 bg-[#FAF9F6] cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#1B5E3A]" />
                      {uploading === 'receipt' ? 'Subiendo comprobante…' : receiptImageUrl ? 'Comprobante cargado · cambiar imagen' : 'Seleccionar imagen del comprobante'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'receipt')} disabled={Boolean(uploading)} className="sr-only" />
                    </span>
                  </label>
                  <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} maxLength={120} placeholder="Número de referencia (opcional)" className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" />
                  <p className="text-[11px] text-[#5C5B57]">Tu tienda permanecerá privada hasta que el administrador confirme el depósito.</p>
                </div>
              )}

            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-2 rounded-xl border border-[#1B5E3A]/15 bg-[#F7FAF6] p-3"><h3 className="text-xs font-semibold text-[#1B5E3A]">Ubicación exacta del comercio</h3><input required minLength={6} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} placeholder="Dirección exacta: calle, avenida, número, referencia" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><input required minLength={2} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ciudad o municipio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Departamento / estado (opcional)" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/></div><button type="button" onClick={() => { if (!navigator.geolocation) { setLocationMessage('Este dispositivo no permite obtener coordenadas. Puedes registrar la dirección manualmente.'); return; } setLocationMessage('Obteniendo ubicación del comercio…'); navigator.geolocation.getCurrentPosition((position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setLocationMessage('Ubicación capturada. Confirma que estás en el local del comercio.'); }, () => setLocationMessage('No se concedió acceso a la ubicación. Puedes continuar ingresando la dirección manualmente.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }} className="min-h-10 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 text-xs font-semibold text-[#1B5E3A]">Capturar coordenadas del local</button><p className="text-[11px] text-[#5C5B57]">{locationMessage || (latitude != null && longitude != null ? `Coordenadas guardadas: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'Para aparecer en resultados cercanos, captura las coordenadas estando en el local. La dirección se puede escribir manualmente.')}</p></div>
              <div className="space-y-1"><label className="text-xs font-medium text-[#5C5B57]">Categoría principal del comercio</label><select required value={storeCategory} onChange={(e) => setStoreCategory(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"><option value="" disabled>Selecciona el tipo de negocio</option>{STORE_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>)}</select><p className="text-[11px] text-[#777F78]">Esta categoría determinará en qué sección de WhatsShop aparecerá tu comercio.</p></div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Nombre de tu tienda</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="Ej. Mi Tienda de Ropa" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Escribe el nombre de tu negocio. WhatsShop creará automáticamente la dirección de tu tienda.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda de tu tienda<input type="search" value={currencySearch} onChange={(e) => setCurrencySearch(e.target.value)} placeholder="Buscar moneda o código (ej. euro, EUR)" className="mt-1 mb-2 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm" /><select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm">{CURRENCY_OPTIONS.filter((item) => !currencySearch.trim() || item.code.toLowerCase().includes(currencySearch.trim().toLowerCase()) || item.name.toLowerCase().includes(currencySearch.trim().toLowerCase())).map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select><span className="block mt-1 text-[11px]">Los precios y pedidos de tu tienda usarán esta moneda.</span></label></div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading)} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
 + Number(amount).toFixed(2) + ' USD / ' + (billingCycle === 'annual' && !option.introductory ? 'año' : 'mes'); })()}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{subscriptionPlans.find((plan) => plan.id === option.configId)?.description || option.description}</span>
                      {(() => { const live = publicMembershipPricing.find((price) => price.plan_id === option.configId); const discount = billingCycle === 'annual' && !option.introductory ? live?.annual_promotion_discount_usd : live?.monthly_promotion_discount_usd; return discount && discount > 0 ? <span className="mt-1 block text-[11px] font-semibold text-emerald-700">Promoción activa: ahorras ${discount.toFixed(2)} USD {billingCycle === 'annual' ? 'en el pago anual' : 'este mes'}.</span> : null; })()}
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {(subscriptionPlans.find((plan) => plan.id === option.configId)?.features?.length ? subscriptionPlans.find((plan) => plan.id === option.configId)!.features! : PLAN_CATALOG[option.plan].features).map((feature) => (
                          <li key={feature} className="flex gap-1.5">
                            <span className="text-[#1B5E3A]">✓</span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </span>
                  </label>
                ))}
              </div>
              {selectedPlan !== 'trial' && <div className="rounded-xl border border-[#1B5E3A]/20 bg-[#F2F8F2] p-4 space-y-2"><p className="text-xs font-semibold text-[#1B5E3A]">Forma de pago</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setBillingCycle('monthly')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'monthly' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Mensual · ${configuredPlan?.priceUsd.toFixed(2) || '—'}</button><button type="button" onClick={() => setBillingCycle('annual')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'annual' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Anual · {configuredPlan?.annualDiscountPercent ?? 20}% menos</button></div><p className="text-[11px] text-[#5C5B57]">{billingCycle === 'annual' ? `Total anual: ${effectivePriceUsd.toFixed(2)} USD. Descuento aplicado: ${configuredPlan?.annualDiscountPercent ?? 20}%.` : `Puedes cambiar a facturación anual y ahorrar un ${configuredPlan?.annualDiscountPercent ?? 20}%.`}</p></div>}
              {annualCheckBonus ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 space-y-1" role="status">
                  <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-sky-600" />¡Check azul gratis por 1 año!</div>
                  <p className="text-xs">Este plan anual incluye la insignia azul de tienda verificada durante 12 meses, sin costo adicional. Se activará automáticamente cuando el administrador confirme tu pago. No necesitas contratar el complemento ni enviar documentos para esta promoción.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={addVerification} onChange={(e) => setAddVerification(e.target.checked)} className="mt-1 accent-sky-600" />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-semibold text-sky-900"><ShieldCheck className="w-4 h-4" />Agregar insignia azul de tienda verificada</span>
                    <span className="block mt-1 text-xs text-sky-800">Complemento opcional para tu membresía. También podrás solicitarlo después.</span>
                  </span>
                </label>
                {addVerification && (
                  <div className="space-y-3 border-t border-sky-200 pt-3">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 1} onChange={() => setVerificationMonths(1)} className="mr-2 accent-sky-600" />
                        <strong>$8 · mensual</strong>
                      </label>
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 12} onChange={() => setVerificationMonths(12)} className="mr-2 accent-sky-600" />
                        <strong>$84 · anual</strong>
                      </label>
                    </div>
                    <p className="text-xs font-semibold text-sky-900">Documentación obligatoria</p>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Documento de identidad del propietario o representante
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'identity' ? 'Subiendo identificación…' : identityDocumentPath ? 'Cambiar imagen de identificación' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {identityDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> Identificación cargada correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Registro comercial, RUC o documento que acredite el negocio
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'business' ? 'Subiendo RUC…' : businessDocumentPath ? 'Cambiar imagen del RUC' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {businessDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> RUC cargado correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              )}
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Método de pago</p>
                    <select value={selectedPaymentMethodId} onChange={(e) => { setSelectedPaymentMethodId(e.target.value); setPaymentDetailsCopied(false); }} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 text-sm">
                      {paymentMethods.filter((method) => method.enabled && (method.subscriptions || (selectedOption.isTrial && addVerification && method.verification))).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                    </select>
                    {selectedPaymentMethod ? <>
                      {selectedPaymentMethod.type === 'cryptocurrency' ? <>
                        <div className="space-y-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3">
                          <p className="text-xs font-semibold text-[#171716]">Datos para pagar con criptomoneda</p>
                          {selectedPaymentMethod.cryptoCurrency && <p className="text-xs text-[#5C5B57]">Moneda: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoCurrency}</strong></p>}
                          {selectedPaymentMethod.cryptoNetwork && <p className="text-xs text-[#5C5B57]">Red: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoNetwork}</strong></p>}
                          {selectedPaymentMethod.walletAddress && <div className="space-y-2"><p className="break-all text-xs font-semibold text-[#171716]">{selectedPaymentMethod.walletAddress}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar dirección wallet'}</button></div>}
                        </div>
                      </> : selectedPaymentMethod.details && <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3"><p className="min-w-0 flex-1 break-words text-sm font-semibold text-[#171716]">{selectedPaymentMethod.details}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar número de cuenta'}</button></div>}
                      {selectedPaymentMethod.instructions && <p className="text-xs text-[#5C5B57]">{selectedPaymentMethod.instructions}</p>}
                      {selectedPaymentMethod.checkoutUrl && <a href={selectedPaymentMethod.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">Abrir pasarela de pago</a>}
                    </> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos de pago.</p>}
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(effectivePriceUsd + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
                  </div>
                  <label className="block text-xs font-medium text-[#5C5B57]">
                    Comprobante de transferencia (obligatorio)
                    <span className="mt-1 min-h-[42px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-2 bg-[#FAF9F6] cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#1B5E3A]" />
                      {uploading === 'receipt' ? 'Subiendo comprobante…' : receiptImageUrl ? 'Comprobante cargado · cambiar imagen' : 'Seleccionar imagen del comprobante'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'receipt')} disabled={Boolean(uploading)} className="sr-only" />
                    </span>
                  </label>
                  <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} maxLength={120} placeholder="Número de referencia (opcional)" className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" />
                  <p className="text-[11px] text-[#5C5B57]">Tu tienda permanecerá privada hasta que el administrador confirme el depósito.</p>
                </div>
              )}

            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-2 rounded-xl border border-[#1B5E3A]/15 bg-[#F7FAF6] p-3"><h3 className="text-xs font-semibold text-[#1B5E3A]">Ubicación exacta del comercio</h3><input required minLength={6} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} placeholder="Dirección exacta: calle, avenida, número, referencia" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><input required minLength={2} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ciudad o municipio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Departamento / estado (opcional)" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/></div><button type="button" onClick={() => { if (!navigator.geolocation) { setLocationMessage('Este dispositivo no permite obtener coordenadas. Puedes registrar la dirección manualmente.'); return; } setLocationMessage('Obteniendo ubicación del comercio…'); navigator.geolocation.getCurrentPosition((position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setLocationMessage('Ubicación capturada. Confirma que estás en el local del comercio.'); }, () => setLocationMessage('No se concedió acceso a la ubicación. Puedes continuar ingresando la dirección manualmente.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }} className="min-h-10 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 text-xs font-semibold text-[#1B5E3A]">Capturar coordenadas del local</button><p className="text-[11px] text-[#5C5B57]">{locationMessage || (latitude != null && longitude != null ? `Coordenadas guardadas: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'Para aparecer en resultados cercanos, captura las coordenadas estando en el local. La dirección se puede escribir manualmente.')}</p></div>
              <div className="space-y-1"><label className="text-xs font-medium text-[#5C5B57]">Categoría principal del comercio</label><select required value={storeCategory} onChange={(e) => setStoreCategory(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"><option value="" disabled>Selecciona el tipo de negocio</option>{STORE_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>)}</select><p className="text-[11px] text-[#777F78]">Esta categoría determinará en qué sección de WhatsShop aparecerá tu comercio.</p></div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Nombre de tu tienda</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="Ej. Mi Tienda de Ropa" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Escribe el nombre de tu negocio. WhatsShop creará automáticamente la dirección de tu tienda.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda de tu tienda<input type="search" value={currencySearch} onChange={(e) => setCurrencySearch(e.target.value)} placeholder="Buscar moneda o código (ej. euro, EUR)" className="mt-1 mb-2 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm" /><select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm">{CURRENCY_OPTIONS.filter((item) => !currencySearch.trim() || item.code.toLowerCase().includes(currencySearch.trim().toLowerCase()) || item.name.toLowerCase().includes(currencySearch.trim().toLowerCase())).map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select><span className="block mt-1 text-[11px]">Los precios y pedidos de tu tienda usarán esta moneda.</span></label></div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading)} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
 + Number(amount).toFixed(2) + ' USD / ' + (billingCycle === 'annual' && !option.introductory ? 'año' : 'mes');
  };
  const getPromotionSavings = (option: typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]) => {
    const live = publicMembershipPricing.find((price) => price.plan_id === option.configId);
    return billingCycle === 'annual' && !option.introductory
      ? Number(live?.annual_promotion_discount_usd || 0)
      : Number(live?.monthly_promotion_discount_usd || 0);
  };
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const completedStore = useRef<StoreRecord | null>(null);
  const pendingImage = useRef<{ file: File; kind: 'logo' | 'hero' | 'receipt' } | null>(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [imageProgress, setImageProgress] = useState(0);
  const [imageError, setImageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!referralCode) {
      setPromoterReferral(null);
      setReferralStatus('none');
      return () => { active = false; };
    }
    setReferralStatus('loading');
    Promise.resolve(supabase.rpc('get_public_sales_agent_referral', { p_referral_code: referralCode }))
      .then(({ data, error: lookupError }) => {
        if (!active) return;
        const row = Array.isArray(data) ? data[0] : data;
        if (lookupError || !row?.is_valid || !row?.promoter_name) {
          setPromoterReferral(null);
          setReferralStatus('invalid');
          return;
        }
        setPromoterReferral({ name: String(row.promoter_name), code: String(row.referral_code || referralCode) });
        setReferralStatus('valid');
      })
      .catch(() => {
        if (!active) return;
        setPromoterReferral(null);
        setReferralStatus('invalid');
      });
    return () => { active = false; };
  }, [referralCode]);

  useEffect(() => {
    persistOnboardingDraft();
  }, [onboardingDraftKey, countryCode, storeCountryCode, phoneDigits, ownerName, storeName, slug, slugTouched, tagline, storeCategory, currency, logoUrl, heroImageUrl, seedStarterProducts, selectedPlan, billingCycle, storeAddress, city, region, latitude, longitude, receiptImageUrl, referenceNumber, selectedPaymentMethodId, addVerification, verificationMonths, identityDocumentPath, businessDocumentPath]);

  useEffect(() => {
    let active = true;
    const loadConfiguration = () => {
      getSubscriptionConfiguration().then((config) => {
        if (!active) return;
        const available = config.paymentMethods.filter((method) => method.enabled && method.subscriptions);
        setPaymentMethods(config.paymentMethods);
        setSubscriptionPlans(config.subscriptionPlans);
        void supabase.rpc('get_public_membership_pricing').then(({ data, error: pricingError }) => {
          if (!active || pricingError || !Array.isArray(data)) return;
          setPublicMembershipPricing(data as PublicMembershipPrice[]);
        });
        setSelectedPlan((current) => {
          if (config.subscriptionPlans.some((plan) => plan.id === SUBSCRIPTION_OPTIONS[current].configId && plan.enabled)) return current;
          const firstAvailable = (Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).find(([, option]) => config.subscriptionPlans.some((plan) => plan.id === option.configId && plan.enabled));
          return firstAvailable?.[0] || 'monthly';
        });
        setSelectedPaymentMethodId((current) => available.some((method) => method.id === current) ? current : (available[0]?.id || ''));
      }).catch(() => {});
    };
    loadConfiguration();
    const channel = supabase.channel('onboarding-live-platform-plans')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings', filter: 'id=eq.plans' }, loadConfiguration)
      .subscribe();
    return () => { active = false; void supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
    if (!slugTouched) setSlug(slugifyStoreName(storeName));
  }, [storeName, slugTouched]);

  useEffect(() => {
    const clean = slugifyStoreName(slug);
    if (clean.length < 3) { setSlugStatus('idle'); return; }
    setSlugStatus('checking');
    const timer = window.setTimeout(() => {
      checkSlugAvailable(clean).then((available) => setSlugStatus(available ? 'available' : 'taken')).catch(() => setSlugStatus('idle'));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [slug]);

  useEffect(() => () => { if (logoPreview) URL.revokeObjectURL(logoPreview); }, [logoPreview]);

  const uploadImage = async (file: File, kind: 'logo' | 'hero' | 'receipt') => {
    if (uploading || submitting) return;
    pendingImage.current = { file, kind };
    setError(null);
    setImageError(null);
    setImageProgress(0);
    setUploading(kind);
    if (kind === 'logo') setLogoPreview(URL.createObjectURL(file));
    try {
      const dataUrl = await compressImageFile(file, kind === 'logo' ? 512 : 1400);
      setImageProgress(40);
      const uploaded = await uploadValidatedImage(dataUrl, existingProfile?.storageUsedBytes ?? 0, kind === 'receipt' ? 5 : 20);
      if (kind === 'logo') { setLogoUrl(uploaded.url); persistOnboardingDraft({ logoUrl: uploaded.url }); setLogoPreview(''); }
      else if (kind === 'hero') { setHeroImageUrl(uploaded.url); persistOnboardingDraft({ heroImageUrl: uploaded.url }); }
      else { setReceiptImageUrl(uploaded.url); persistOnboardingDraft({ receiptImageUrl: uploaded.url }); }
      pendingImage.current = null;
      setImageProgress(100);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo subir la imagen. Usa JPG, PNG o WebP.';
      setError(message);
      setImageError(message);
    } finally { setUploading(null); }
  };

  const handleImage = (event: ChangeEvent<HTMLInputElement>, kind: 'logo' | 'hero' | 'receipt') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void uploadImage(file, kind);
  };

  const handleVerificationDocument = async (event: ChangeEvent<HTMLInputElement>, kind: 'identity' | 'business') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(kind);
    try {
      const path = await uploadStoreVerificationDocument(file);
      if (kind === 'identity') {
        setIdentityDocumentPath(path);
        persistOnboardingDraft({ identityDocumentPath: path });
      } else {
        setBusinessDocumentPath(path);
        persistOnboardingDraft({ businessDocumentPath: path });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el documento.');
    } finally {
      setUploading(null);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitLock.current || uploading) return;
    if (completedStore.current) {
      try { await onComplete(completedStore.current); } catch { setError('Tu tienda ya está creada. No necesitas registrarla otra vez; vuelve al panel para abrirla.'); }
      return;
    }
    setError(null);
    const phone = phoneDigits.replace(/\D/g, '');
    if (phone.length < 6) { setError('Ingresa un número de WhatsApp válido con código de país.'); return; }
    if (ownerName.trim().length < 2 || storeName.trim().length < 2) { setError('Completa el nombre del propietario y el nombre de la tienda.'); return; }
    if (storeAddress.trim().length < 6 || city.trim().length < 2) { setError('Ingresa la dirección exacta y la ciudad de tu comercio.'); return; }
    const cleanSlug = slugifyStoreName(slug);
    if (cleanSlug.length < 3) { setError('El enlace de tu tienda debe tener al menos 3 caracteres válidos.'); return; }
    if (!storeCategory) { setError('Selecciona la categoría de tu comercio.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !receiptImageUrl) { setError('Adjunta una imagen del comprobante de transferencia para continuar.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !selectedPaymentMethod) { setError('No hay un método de pago disponible para este pago. Contacta al administrador.'); return; }
    if (addVerification && (!identityDocumentPath || !businessDocumentPath)) { setError('Para verificar la tienda debes adjuntar el documento de identidad y el registro comercial.'); return; }

    if (referralCode && referralStatus !== 'valid') {
      setError(referralStatus === 'loading' ? 'Estamos verificando el enlace del promotor. Espera un momento.' : 'El enlace de referido no es válido o el promotor está inactivo. Verifica la URL antes de registrar la tienda.');
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    try {
      // Recheck the slug at submit time; the debounced preview may still be pending on mobile.
      setSlugStatus('checking');
      const slugAvailable = await checkSlugAvailable(cleanSlug);
      if (!slugAvailable) {
        setSlugStatus('taken');
        throw new Error('Este enlace ya está ocupado. Cambia el nombre de la tienda para continuar.');
      }
      setSlugStatus('available');
      const store = await createAccountAndStore({
        uid: user.uid,
        email: user.email || '',
        ownerName: ownerName.trim(),
        countryCode,
        storeCountryCode,
        whatsappNumber: `${countryCode}${phone}`,
        whatsappVerified: isPhoneVerified,
        storeName: storeName.trim(),
        slug: cleanSlug,
        tagline: tagline.trim(),
        storeCategory,
        currency,
        seedStarterProducts,
        plan: selectedOption.plan,
        durationMonths: selectedOption.isTrial ? 0 : effectiveDurationMonths,
        isTrial: selectedOption.isTrial,
        subscriptionPlanId: selectedOption.configId,
        annualBilling: annualCheckBonus,
        storeAddress: storeAddress.trim(), city: city.trim(), region: region.trim(), latitude, longitude,
        receiptImageUrl,
        referenceNumber,
        paymentMethodId: selectedPaymentMethod?.id,
        paymentMethodName: selectedPaymentMethod?.name,
        paymentMethodDetails: selectedPaymentMethod?.details,
        paymentCheckoutUrl: selectedPaymentMethod?.checkoutUrl,
        referralCode,
        logoUrl,
        heroImageUrl,
        verificationMonths: addVerification && !annualCheckBonus ? verificationMonths : undefined,
        verificationDocuments: addVerification && !annualCheckBonus ? [
          { documentType: 'identity' as const, storagePath: identityDocumentPath },
          { documentType: 'business_registration' as const, storagePath: businessDocumentPath },
        ] : undefined,
      });
      completedStore.current = store;
      try { window.localStorage.removeItem(onboardingDraftKey); } catch { /* ignore unavailable storage */ }
      await onComplete(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear tu catálogo.');
    } finally { submitLock.current = false; setSubmitting(false); }
  };

  return (
    <div className="onboarding-shell min-h-screen bg-[#FAF9F6] text-[#171716] py-8 px-4">
      <div className="onboarding-container max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between">
          <button type="button" onClick={onCancel} className="min-h-[40px] px-3 py-2 inline-flex items-center gap-2 text-xs font-medium rounded-lg border border-black/10 bg-white"><ArrowLeft className="w-4 h-4" />Volver</button>
          <span className="text-xs text-[#5C5B57] truncate max-w-[220px]">{user.phone || user.email || ''}</span>
        </div>
        <div className="onboarding-card bg-white border border-black/10 rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><Store className="w-5 h-5 text-[#1B5E3A]" /></div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">Crea tu tienda en WhatsShop</h1>
            <p className="text-sm text-[#5C5B57]">Elige el plan que mejor se adapte a tu comercio. El primer mes de prueba cuesta $1. El descuento anual se muestra en cada plan y puede ser actualizado por el administrador general.</p>
          </div>
          {error && <div role="alert" className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
          {referralCode && (
            <section aria-live="polite" className={`rounded-xl border p-4 space-y-1 ${referralStatus === 'valid' ? 'border-emerald-300 bg-emerald-50' : referralStatus === 'invalid' ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50'}`}>
              <div className="flex items-center gap-2">
                <ShieldCheck className={`h-5 w-5 shrink-0 ${referralStatus === 'valid' ? 'text-emerald-700' : referralStatus === 'invalid' ? 'text-red-700' : 'text-amber-700'}`} />
                <p className="text-sm font-semibold">{referralStatus === 'valid' ? 'Promotor que te invitó' : referralStatus === 'loading' ? 'Verificando enlace de promotor…' : 'No se pudo verificar el promotor'}</p>
              </div>
              {referralStatus === 'valid' && promoterReferral && <><p className="text-sm font-semibold text-emerald-900">{promoterReferral.name}</p><p className="text-xs text-emerald-800">Código de referido: {promoterReferral.code}</p><p className="text-xs text-emerald-800">Este es el enlace de referido asociado a tu registro.</p></>}
              {referralStatus === 'invalid' && <p className="text-xs text-red-800">El enlace puede estar incorrecto o el promotor no está activo. No continúes con este enlace; solicita el URL correcto.</p>}
              {referralStatus === 'loading' && <p className="text-xs text-amber-800">Estamos confirmando que el enlace pertenece a un promotor activo.</p>}
            </section>
          )}
          <form noValidate onSubmit={handleSubmit} className="space-y-5">
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Logo e imagen de tu tienda</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'logo' ? 'Subiendo logo…' : logoUrl ? 'Imagen cargada · cambiar logo' : 'Subir logotipo'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'logo')} disabled={Boolean(uploading) || submitting} className="sr-only" /></label>
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'hero' ? 'Subiendo portada…' : heroImageUrl ? 'Portada cargada · cambiar' : 'Subir portada'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'hero')} disabled={Boolean(uploading) || submitting} className="sr-only" /></label>
              </div>
              {(logoPreview || logoUrl) && <img src={logoPreview || logoUrl} alt="Vista previa del logo" className="h-24 w-24 rounded-lg object-contain border border-border" />}
              {uploading && <progress aria-label="Carga de imagen" value={imageProgress} max={100} className="w-full" />}
              {imageError && <div role="alert" className="text-xs text-destructive">{imageError}<button type="button" onClick={() => { const pending = pendingImage.current; if (pending) void uploadImage(pending.file, pending.kind); }} className="ml-2 underline">Reintentar carga</button></div>}
            </section>

            <section className="p-4 rounded-xl bg-[#FAF9F6] border border-black/10 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2"><MessageCircle className="w-4 h-4 text-[#1B5E3A]" />Tu número de WhatsApp</h2>
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-3">
                <select value={countryCode} disabled={isPhoneVerified} onChange={(e) => setCountryCode(e.target.value)} className="min-h-[44px] px-3 rounded-lg border border-black/15 bg-white text-sm">{COUNTRY_CODES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}</select>
                <input type="tel" required disabled={isPhoneVerified} value={phoneDigits} onChange={(e) => setPhoneDigits(e.target.value.replace(/[^\d\s-]/g, ''))} placeholder="Número de WhatsApp" className="min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm" />
              </div>
              <p className="text-[11px] text-[#5C5B57]">{isPhoneVerified ? 'Número verificado con tu código de WhatsApp.' : 'Este número recibirá los pedidos de tu tienda.'}</p>
            </section>
            <section className="p-4 rounded-xl bg-[#FAF9F6] border border-black/10 space-y-3">
              <h2 className="text-sm font-semibold">Selecciona tu plan</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).filter(([, option]) => subscriptionPlans.some((plan) => plan.id === option.configId && plan.enabled)).map(([key, option]) => (
                  <label key={key} className={`p-3 rounded-lg border bg-white flex items-start gap-3 cursor-pointer ${selectedPlan === key ? 'border-[#1B5E3A] ring-1 ring-[#1B5E3A]' : 'border-black/15'}`}>
                    <input type="radio" name="subscriptionPlan" value={key} checked={selectedPlan === key} onChange={() => { setSelectedPlan(key); void trackPlatformEvent('membership_plan_selected', '/crear', countryCode); void trackPlatformEvent('membership_checkout_started', '/crear', countryCode); if (option.introductory) setBillingCycle('monthly'); }} className="mt-1 accent-[#1B5E3A]" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{(subscriptionPlans.find((plan) => plan.id === option.configId && plan.enabled)?.label || option.label)} · {getDisplayedPlanPrice(option)}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{subscriptionPlans.find((plan) => plan.id === option.configId)?.description || option.description}</span>
                      {getPromotionSavings(option) > 0 && <span className="mt-1 block text-[11px] font-semibold text-emerald-700">Promoción activa: ahorras ${getPromotionSavings(option).toFixed(2)} USD {billingCycle === 'annual' ? 'en el pago anual' : 'este mes'}.</span>}
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {(subscriptionPlans.find((plan) => plan.id === option.configId)?.features?.length ? subscriptionPlans.find((plan) => plan.id === option.configId)!.features! : PLAN_CATALOG[option.plan].features).map((feature) => (
                          <li key={feature} className="flex gap-1.5">
                            <span className="text-[#1B5E3A]">✓</span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </span>
                  </label>
                ))}
              </div>
              {selectedPlan !== 'trial' && <div className="rounded-xl border border-[#1B5E3A]/20 bg-[#F2F8F2] p-4 space-y-2"><p className="text-xs font-semibold text-[#1B5E3A]">Forma de pago</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setBillingCycle('monthly')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'monthly' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Mensual · ${configuredPlan?.priceUsd.toFixed(2) || '—'}</button><button type="button" onClick={() => setBillingCycle('annual')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'annual' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Anual · {configuredPlan?.annualDiscountPercent ?? 20}% menos</button></div><p className="text-[11px] text-[#5C5B57]">{billingCycle === 'annual' ? `Total anual: ${effectivePriceUsd.toFixed(2)} USD. Descuento aplicado: ${configuredPlan?.annualDiscountPercent ?? 20}%.` : `Puedes cambiar a facturación anual y ahorrar un ${configuredPlan?.annualDiscountPercent ?? 20}%.`}</p></div>}
              {annualCheckBonus ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 space-y-1" role="status">
                  <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-sky-600" />¡Check azul gratis por 1 año!</div>
                  <p className="text-xs">Este plan anual incluye la insignia azul de tienda verificada durante 12 meses, sin costo adicional. Se activará automáticamente cuando el administrador confirme tu pago. No necesitas contratar el complemento ni enviar documentos para esta promoción.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={addVerification} onChange={(e) => setAddVerification(e.target.checked)} className="mt-1 accent-sky-600" />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-semibold text-sky-900"><ShieldCheck className="w-4 h-4" />Agregar insignia azul de tienda verificada</span>
                    <span className="block mt-1 text-xs text-sky-800">Complemento opcional para tu membresía. También podrás solicitarlo después.</span>
                  </span>
                </label>
                {addVerification && (
                  <div className="space-y-3 border-t border-sky-200 pt-3">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 1} onChange={() => setVerificationMonths(1)} className="mr-2 accent-sky-600" />
                        <strong>$8 · mensual</strong>
                      </label>
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 12} onChange={() => setVerificationMonths(12)} className="mr-2 accent-sky-600" />
                        <strong>$84 · anual</strong>
                      </label>
                    </div>
                    <p className="text-xs font-semibold text-sky-900">Documentación obligatoria</p>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Documento de identidad del propietario o representante
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'identity' ? 'Subiendo identificación…' : identityDocumentPath ? 'Cambiar imagen de identificación' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {identityDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> Identificación cargada correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Registro comercial, RUC o documento que acredite el negocio
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'business' ? 'Subiendo RUC…' : businessDocumentPath ? 'Cambiar imagen del RUC' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {businessDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> RUC cargado correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              )}
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Método de pago</p>
                    <select value={selectedPaymentMethodId} onChange={(e) => { setSelectedPaymentMethodId(e.target.value); setPaymentDetailsCopied(false); }} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 text-sm">
                      {paymentMethods.filter((method) => method.enabled && (method.subscriptions || (selectedOption.isTrial && addVerification && method.verification))).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                    </select>
                    {selectedPaymentMethod ? <>
                      {selectedPaymentMethod.type === 'cryptocurrency' ? <>
                        <div className="space-y-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3">
                          <p className="text-xs font-semibold text-[#171716]">Datos para pagar con criptomoneda</p>
                          {selectedPaymentMethod.cryptoCurrency && <p className="text-xs text-[#5C5B57]">Moneda: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoCurrency}</strong></p>}
                          {selectedPaymentMethod.cryptoNetwork && <p className="text-xs text-[#5C5B57]">Red: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoNetwork}</strong></p>}
                          {selectedPaymentMethod.walletAddress && <div className="space-y-2"><p className="break-all text-xs font-semibold text-[#171716]">{selectedPaymentMethod.walletAddress}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar dirección wallet'}</button></div>}
                        </div>
                      </> : selectedPaymentMethod.details && <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3"><p className="min-w-0 flex-1 break-words text-sm font-semibold text-[#171716]">{selectedPaymentMethod.details}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar número de cuenta'}</button></div>}
                      {selectedPaymentMethod.instructions && <p className="text-xs text-[#5C5B57]">{selectedPaymentMethod.instructions}</p>}
                      {selectedPaymentMethod.checkoutUrl && <a href={selectedPaymentMethod.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">Abrir pasarela de pago</a>}
                    </> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos de pago.</p>}
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(effectivePriceUsd + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
                  </div>
                  <label className="block text-xs font-medium text-[#5C5B57]">
                    Comprobante de transferencia (obligatorio)
                    <span className="mt-1 min-h-[42px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-2 bg-[#FAF9F6] cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#1B5E3A]" />
                      {uploading === 'receipt' ? 'Subiendo comprobante…' : receiptImageUrl ? 'Comprobante cargado · cambiar imagen' : 'Seleccionar imagen del comprobante'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'receipt')} disabled={Boolean(uploading)} className="sr-only" />
                    </span>
                  </label>
                  <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} maxLength={120} placeholder="Número de referencia (opcional)" className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" />
                  <p className="text-[11px] text-[#5C5B57]">Tu tienda permanecerá privada hasta que el administrador confirme el depósito.</p>
                </div>
              )}

            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-2 rounded-xl border border-[#1B5E3A]/15 bg-[#F7FAF6] p-3"><h3 className="text-xs font-semibold text-[#1B5E3A]">Ubicación exacta del comercio</h3><input required minLength={6} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} placeholder="Dirección exacta: calle, avenida, número, referencia" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><input required minLength={2} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ciudad o municipio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Departamento / estado (opcional)" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/></div><button type="button" onClick={() => { if (!navigator.geolocation) { setLocationMessage('Este dispositivo no permite obtener coordenadas. Puedes registrar la dirección manualmente.'); return; } setLocationMessage('Obteniendo ubicación del comercio…'); navigator.geolocation.getCurrentPosition((position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setLocationMessage('Ubicación capturada. Confirma que estás en el local del comercio.'); }, () => setLocationMessage('No se concedió acceso a la ubicación. Puedes continuar ingresando la dirección manualmente.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }} className="min-h-10 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 text-xs font-semibold text-[#1B5E3A]">Capturar coordenadas del local</button><p className="text-[11px] text-[#5C5B57]">{locationMessage || (latitude != null && longitude != null ? `Coordenadas guardadas: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'Para aparecer en resultados cercanos, captura las coordenadas estando en el local. La dirección se puede escribir manualmente.')}</p></div>
              <div className="space-y-1"><label className="text-xs font-medium text-[#5C5B57]">Categoría principal del comercio</label><select required value={storeCategory} onChange={(e) => setStoreCategory(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"><option value="" disabled>Selecciona el tipo de negocio</option>{STORE_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>)}</select><p className="text-[11px] text-[#777F78]">Esta categoría determinará en qué sección de WhatsShop aparecerá tu comercio.</p></div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Nombre de tu tienda</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="Ej. Mi Tienda de Ropa" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Escribe el nombre de tu negocio. WhatsShop creará automáticamente la dirección de tu tienda.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda de tu tienda<input type="search" value={currencySearch} onChange={(e) => setCurrencySearch(e.target.value)} placeholder="Buscar moneda o código (ej. euro, EUR)" className="mt-1 mb-2 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm" /><select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm">{CURRENCY_OPTIONS.filter((item) => !currencySearch.trim() || item.code.toLowerCase().includes(currencySearch.trim().toLowerCase()) || item.name.toLowerCase().includes(currencySearch.trim().toLowerCase())).map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select><span className="block mt-1 text-[11px]">Los precios y pedidos de tu tienda usarán esta moneda.</span></label></div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading)} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
 + Number(amount).toFixed(2) + ' USD / ' + (billingCycle === 'annual' && !option.introductory ? 'año' : 'mes'); })()}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{subscriptionPlans.find((plan) => plan.id === option.configId)?.description || option.description}</span>
                      {(() => { const live = publicMembershipPricing.find((price) => price.plan_id === option.configId); const discount = billingCycle === 'annual' && !option.introductory ? live?.annual_promotion_discount_usd : live?.monthly_promotion_discount_usd; return discount && discount > 0 ? <span className="mt-1 block text-[11px] font-semibold text-emerald-700">Promoción activa: ahorras ${discount.toFixed(2)} USD {billingCycle === 'annual' ? 'en el pago anual' : 'este mes'}.</span> : null; })()}
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {(subscriptionPlans.find((plan) => plan.id === option.configId)?.features?.length ? subscriptionPlans.find((plan) => plan.id === option.configId)!.features! : PLAN_CATALOG[option.plan].features).map((feature) => (
                          <li key={feature} className="flex gap-1.5">
                            <span className="text-[#1B5E3A]">✓</span>
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </span>
                  </label>
                ))}
              </div>
              {selectedPlan !== 'trial' && <div className="rounded-xl border border-[#1B5E3A]/20 bg-[#F2F8F2] p-4 space-y-2"><p className="text-xs font-semibold text-[#1B5E3A]">Forma de pago</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setBillingCycle('monthly')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'monthly' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Mensual · ${configuredPlan?.priceUsd.toFixed(2) || '—'}</button><button type="button" onClick={() => setBillingCycle('annual')} className={`min-h-10 rounded-lg border px-3 text-xs font-semibold ${billingCycle === 'annual' ? 'border-[#1B5E3A] bg-white text-[#1B5E3A]' : 'border-black/10 bg-transparent text-[#5C5B57]'}`}>Anual · {configuredPlan?.annualDiscountPercent ?? 20}% menos</button></div><p className="text-[11px] text-[#5C5B57]">{billingCycle === 'annual' ? `Total anual: ${effectivePriceUsd.toFixed(2)} USD. Descuento aplicado: ${configuredPlan?.annualDiscountPercent ?? 20}%.` : `Puedes cambiar a facturación anual y ahorrar un ${configuredPlan?.annualDiscountPercent ?? 20}%.`}</p></div>}
              {annualCheckBonus ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 space-y-1" role="status">
                  <div className="flex items-center gap-2 text-sm font-bold"><ShieldCheck className="h-5 w-5 text-sky-600" />¡Check azul gratis por 1 año!</div>
                  <p className="text-xs">Este plan anual incluye la insignia azul de tienda verificada durante 12 meses, sin costo adicional. Se activará automáticamente cuando el administrador confirme tu pago. No necesitas contratar el complemento ni enviar documentos para esta promoción.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={addVerification} onChange={(e) => setAddVerification(e.target.checked)} className="mt-1 accent-sky-600" />
                  <span>
                    <span className="flex items-center gap-2 text-sm font-semibold text-sky-900"><ShieldCheck className="w-4 h-4" />Agregar insignia azul de tienda verificada</span>
                    <span className="block mt-1 text-xs text-sky-800">Complemento opcional para tu membresía. También podrás solicitarlo después.</span>
                  </span>
                </label>
                {addVerification && (
                  <div className="space-y-3 border-t border-sky-200 pt-3">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 1} onChange={() => setVerificationMonths(1)} className="mr-2 accent-sky-600" />
                        <strong>$8 · mensual</strong>
                      </label>
                      <label className="rounded-lg border bg-white p-3 text-xs cursor-pointer">
                        <input type="radio" name="onboarding-verification-term" checked={verificationMonths === 12} onChange={() => setVerificationMonths(12)} className="mr-2 accent-sky-600" />
                        <strong>$84 · anual</strong>
                      </label>
                    </div>
                    <p className="text-xs font-semibold text-sky-900">Documentación obligatoria</p>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Documento de identidad del propietario o representante
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'identity' ? 'Subiendo identificación…' : identityDocumentPath ? 'Cambiar imagen de identificación' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {identityDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> Identificación cargada correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <div className="space-y-2">
                      <label className="block text-xs text-sky-900">
                        Registro comercial, RUC o documento que acredite el negocio
                        <span className="mt-1 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                          <ImagePlus className="h-4 w-4 shrink-0" />
                          <span>{uploading === 'business' ? 'Subiendo RUC…' : businessDocumentPath ? 'Cambiar imagen del RUC' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}</span>
                          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onClick={() => persistOnboardingDraft()} onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                        </span>
                      </label>
                      {businessDocumentPath && (
                        <div role="status" aria-live="polite" className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800">
                          <CheckCircle2 className="h-5 w-5 shrink-0" /> RUC cargado correctamente. Si deseas, puedes cambiar la imagen.
                        </div>
                      )}
                    </div>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              )}
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Método de pago</p>
                    <select value={selectedPaymentMethodId} onChange={(e) => { setSelectedPaymentMethodId(e.target.value); setPaymentDetailsCopied(false); }} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 text-sm">
                      {paymentMethods.filter((method) => method.enabled && (method.subscriptions || (selectedOption.isTrial && addVerification && method.verification))).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                    </select>
                    {selectedPaymentMethod ? <>
                      {selectedPaymentMethod.type === 'cryptocurrency' ? <>
                        <div className="space-y-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3">
                          <p className="text-xs font-semibold text-[#171716]">Datos para pagar con criptomoneda</p>
                          {selectedPaymentMethod.cryptoCurrency && <p className="text-xs text-[#5C5B57]">Moneda: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoCurrency}</strong></p>}
                          {selectedPaymentMethod.cryptoNetwork && <p className="text-xs text-[#5C5B57]">Red: <strong className="text-[#171716]">{selectedPaymentMethod.cryptoNetwork}</strong></p>}
                          {selectedPaymentMethod.walletAddress && <div className="space-y-2"><p className="break-all text-xs font-semibold text-[#171716]">{selectedPaymentMethod.walletAddress}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar dirección wallet'}</button></div>}
                        </div>
                      </> : selectedPaymentMethod.details && <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3"><p className="min-w-0 flex-1 break-words text-sm font-semibold text-[#171716]">{selectedPaymentMethod.details}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar número de cuenta'}</button></div>}
                      {selectedPaymentMethod.instructions && <p className="text-xs text-[#5C5B57]">{selectedPaymentMethod.instructions}</p>}
                      {selectedPaymentMethod.checkoutUrl && <a href={selectedPaymentMethod.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">Abrir pasarela de pago</a>}
                    </> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos de pago.</p>}
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(effectivePriceUsd + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
                  </div>
                  <label className="block text-xs font-medium text-[#5C5B57]">
                    Comprobante de transferencia (obligatorio)
                    <span className="mt-1 min-h-[42px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-2 bg-[#FAF9F6] cursor-pointer">
                      <ImagePlus className="w-4 h-4 text-[#1B5E3A]" />
                      {uploading === 'receipt' ? 'Subiendo comprobante…' : receiptImageUrl ? 'Comprobante cargado · cambiar imagen' : 'Seleccionar imagen del comprobante'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'receipt')} disabled={Boolean(uploading)} className="sr-only" />
                    </span>
                  </label>
                  <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} maxLength={120} placeholder="Número de referencia (opcional)" className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" />
                  <p className="text-[11px] text-[#5C5B57]">Tu tienda permanecerá privada hasta que el administrador confirme el depósito.</p>
                </div>
              )}

            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-2 rounded-xl border border-[#1B5E3A]/15 bg-[#F7FAF6] p-3"><h3 className="text-xs font-semibold text-[#1B5E3A]">Ubicación exacta del comercio</h3><input required minLength={6} value={storeAddress} onChange={(e) => setStoreAddress(e.target.value)} placeholder="Dirección exacta: calle, avenida, número, referencia" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><input required minLength={2} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ciudad o municipio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/><input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Departamento / estado (opcional)" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"/></div><button type="button" onClick={() => { if (!navigator.geolocation) { setLocationMessage('Este dispositivo no permite obtener coordenadas. Puedes registrar la dirección manualmente.'); return; } setLocationMessage('Obteniendo ubicación del comercio…'); navigator.geolocation.getCurrentPosition((position) => { setLatitude(position.coords.latitude); setLongitude(position.coords.longitude); setLocationMessage('Ubicación capturada. Confirma que estás en el local del comercio.'); }, () => setLocationMessage('No se concedió acceso a la ubicación. Puedes continuar ingresando la dirección manualmente.'), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); }} className="min-h-10 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 text-xs font-semibold text-[#1B5E3A]">Capturar coordenadas del local</button><p className="text-[11px] text-[#5C5B57]">{locationMessage || (latitude != null && longitude != null ? `Coordenadas guardadas: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'Para aparecer en resultados cercanos, captura las coordenadas estando en el local. La dirección se puede escribir manualmente.')}</p></div>
              <div className="space-y-1"><label className="text-xs font-medium text-[#5C5B57]">Categoría principal del comercio</label><select required value={storeCategory} onChange={(e) => setStoreCategory(e.target.value)} className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 bg-white text-sm"><option value="" disabled>Selecciona el tipo de negocio</option>{STORE_CATEGORIES.map((category) => <option key={category.id} value={category.id}>{category.emoji} {category.label}</option>)}</select><p className="text-[11px] text-[#777F78]">Esta categoría determinará en qué sección de WhatsShop aparecerá tu comercio.</p></div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Nombre de tu tienda</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="Ej. Mi Tienda de Ropa" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Escribe el nombre de tu negocio. WhatsShop creará automáticamente la dirección de tu tienda.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda de tu tienda<input type="search" value={currencySearch} onChange={(e) => setCurrencySearch(e.target.value)} placeholder="Buscar moneda o código (ej. euro, EUR)" className="mt-1 mb-2 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm" /><select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm">{CURRENCY_OPTIONS.filter((item) => !currencySearch.trim() || item.code.toLowerCase().includes(currencySearch.trim().toLowerCase()) || item.name.toLowerCase().includes(currencySearch.trim().toLowerCase())).map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select><span className="block mt-1 text-[11px]">Los precios y pedidos de tu tienda usarán esta moneda.</span></label></div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading)} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
