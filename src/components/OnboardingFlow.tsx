import { ArrowLeft, ArrowRight, Copy, ImagePlus, Loader2, MessageCircle, ShieldCheck, Store } from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { checkSlugAvailable, createAccountAndStore, slugifyStoreName, uploadValidatedImage, uploadStoreVerificationDocument, PLAN_CATALOG, getSubscriptionConfiguration } from '../lib/catalogService';
import { SUBSCRIPTION_OPTIONS, type SubscriptionChoice } from '../lib/subscriptionPlans';
import type { StoreRecord, UserProfile, PaymentMethodConfig, SubscriptionPlanConfig } from '../types/catalog';
import { compressImageFile } from '../utils/catalogHelpers';

const COUNTRY_CODES = [
  { code: '+505', label: 'Nicaragua (+505)' }, { code: '+506', label: 'Costa Rica (+506)' },
  { code: '+503', label: 'El Salvador (+503)' }, { code: '+504', label: 'Honduras (+504)' },
  { code: '+502', label: 'Guatemala (+502)' }, { code: '+507', label: 'Panamá (+507)' },
  { code: '+52', label: 'México (+52)' }, { code: '+1', label: 'EE. UU. / Canadá (+1)' },
  { code: '+57', label: 'Colombia (+57)' }, { code: '+51', label: 'Perú (+51)' },
  { code: '+56', label: 'Chile (+56)' }, { code: '+54', label: 'Argentina (+54)' },
  { code: '+34', label: 'España (+34)' },
];


interface OnboardingFlowProps {
  user: AppUser;
  existingProfile: UserProfile | null;
  onComplete: (store: StoreRecord) => Promise<void>;
  onCancel: () => void;
}

export function OnboardingFlow({ user, existingProfile, onComplete, onCancel }: OnboardingFlowProps) {
  const accountPhone = user.phone || existingProfile?.whatsappNumber || '';
  const initialCountryCode = COUNTRY_CODES.find((item) => accountPhone.startsWith(item.code))?.code || existingProfile?.countryCode || '+505';
  const initialPhoneDigits = accountPhone.startsWith(initialCountryCode)
    ? accountPhone.slice(initialCountryCode.length).replace(/\D/g, '')
    : accountPhone.replace(/\D/g, '');
  const isPhoneVerified = Boolean(user.phoneVerified) || Boolean(existingProfile?.whatsappVerified);
  const [countryCode, setCountryCode] = useState(initialCountryCode);
  const [phoneDigits, setPhoneDigits] = useState(initialPhoneDigits);
  const [ownerName, setOwnerName] = useState(existingProfile?.ownerName || user.displayName || '');
  const [storeName, setStoreName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugStatus, setSlugStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [tagline, setTagline] = useState('');
  const [currency, setCurrency] = useState<'NIO' | 'USD'>('NIO');
  const [logoUrl, setLogoUrl] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState('');
  const [seedStarterProducts, setSeedStarterProducts] = useState(false);
  const [uploading, setUploading] = useState<'logo' | 'hero' | 'receipt' | 'identity' | 'business' | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionChoice>('trial');
  const [receiptImageUrl, setReceiptImageUrl] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanConfig[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState('');
  const [paymentDetailsCopied, setPaymentDetailsCopied] = useState(false);
  const [addVerification, setAddVerification] = useState(false);
  const [verificationMonths, setVerificationMonths] = useState<1 | 12>(1);
  const [identityDocumentPath, setIdentityDocumentPath] = useState('');
  const [businessDocumentPath, setBusinessDocumentPath] = useState('');
  const selectedOption = SUBSCRIPTION_OPTIONS[selectedPlan];
  const selectedPaymentMethod = paymentMethods.find((method) => method.id === selectedPaymentMethodId && method.enabled && (selectedOption.isTrial ? (addVerification && method.verification) : (method.subscriptions && (!addVerification || method.verification))));

  const copyPaymentDetails = async () => {
    const accountDetails = selectedPaymentMethod?.details?.trim();
    if (!accountDetails) return;
    try {
      await navigator.clipboard.writeText(accountDetails);
      setPaymentDetailsCopied(true);
    } catch {
      setError('No se pudo copiar automáticamente. Mantén presionado el número de cuenta para copiarlo.');
    }
  };
  const configuredPlan = subscriptionPlans.find((plan) => plan.durationMonths === selectedOption.durationMonths && plan.enabled);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getSubscriptionConfiguration().then((config) => {
      if (!active) return;
      const available = config.paymentMethods.filter((method) => method.enabled && method.subscriptions);
      setPaymentMethods(config.paymentMethods);
      setSubscriptionPlans(config.subscriptionPlans);
      setSelectedPaymentMethodId(available[0]?.id || '');
    }).catch(() => {});
    return () => { active = false; };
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

  const handleImage = async (event: ChangeEvent<HTMLInputElement>, kind: 'logo' | 'hero' | 'receipt') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(kind);
    try {
      const dataUrl = await compressImageFile(file, kind === 'logo' ? 512 : 1400);
      const uploaded = await uploadValidatedImage(dataUrl, 0, kind === 'receipt' ? 5 : 20);
      if (kind === 'logo') setLogoUrl(uploaded.url);
      else if (kind === 'hero') setHeroImageUrl(uploaded.url);
      else setReceiptImageUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la imagen. Usa JPG, PNG o WebP.');
    } finally { setUploading(null); }
  };

  const handleVerificationDocument = async (event: ChangeEvent<HTMLInputElement>, kind: 'identity' | 'business') => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(kind);
    try {
      const path = await uploadStoreVerificationDocument(file);
      if (kind === 'identity') setIdentityDocumentPath(path);
      else setBusinessDocumentPath(path);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo subir el documento.');
    } finally {
      setUploading(null);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const phone = phoneDigits.replace(/\D/g, '');
    if (phone.length < 6) { setError('Ingresa un número de WhatsApp válido con código de país.'); return; }
    if (ownerName.trim().length < 2 || storeName.trim().length < 2) { setError('Completa el nombre del propietario y el nombre de la tienda.'); return; }
    const cleanSlug = slugifyStoreName(slug);
    if (cleanSlug.length < 3 || slugStatus === 'taken' || slugStatus === 'checking') { setError('Elige una dirección web disponible de al menos 3 caracteres.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !receiptImageUrl) { setError('Adjunta una imagen del comprobante de transferencia para continuar.'); return; }
    if ((!selectedOption.isTrial || addVerification) && !selectedPaymentMethod) { setError('No hay un método de pago disponible para este pago. Contacta al administrador.'); return; }
    if (addVerification && (!identityDocumentPath || !businessDocumentPath)) { setError('Para verificar la tienda debes adjuntar el documento de identidad y el registro comercial.'); return; }

    setSubmitting(true);
    try {
      const store = await createAccountAndStore({
        uid: user.uid,
        email: user.email || '',
        ownerName: ownerName.trim(),
        countryCode,
        whatsappNumber: `${countryCode}${phone}`,
        whatsappVerified: isPhoneVerified,
        storeName: storeName.trim(),
        slug: cleanSlug,
        tagline: tagline.trim(),
        currency,
        seedStarterProducts,
        plan: selectedOption.plan,
        durationMonths: selectedOption.durationMonths,
        isTrial: selectedOption.isTrial,
        receiptImageUrl,
        referenceNumber,
        paymentMethodId: selectedPaymentMethod?.id,
        paymentMethodName: selectedPaymentMethod?.name,
        paymentMethodDetails: selectedPaymentMethod?.details,
        paymentCheckoutUrl: selectedPaymentMethod?.checkoutUrl,
        logoUrl,
        heroImageUrl,
        verificationMonths: addVerification ? verificationMonths : undefined,
        verificationDocuments: addVerification ? [
          { documentType: 'identity' as const, storagePath: identityDocumentPath },
          { documentType: 'business_registration' as const, storagePath: businessDocumentPath },
        ] : undefined,
      });
      await onComplete(store);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear tu catálogo.');
    } finally { setSubmitting(false); }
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
            <p className="text-sm text-[#5C5B57]">Elige tu suscripción o comienza con 8 días de prueba gratuita. Los planes pagados se activan después de verificar el comprobante.</p>
          </div>
          {error && <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
          <form onSubmit={handleSubmit} className="space-y-5">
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
                {(Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).filter(([key, option]) => key === 'trial' || subscriptionPlans.some((plan) => plan.durationMonths === option.durationMonths && plan.enabled)).map(([key, option]) => (
                  <label key={key} className={`p-3 rounded-lg border bg-white flex items-start gap-3 cursor-pointer ${selectedPlan === key ? 'border-[#1B5E3A] ring-1 ring-[#1B5E3A]' : 'border-black/15'}`}>
                    <input type="radio" name="subscriptionPlan" value={key} checked={selectedPlan === key} onChange={() => setSelectedPlan(key)} className="mt-1 accent-[#1B5E3A]" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{PLAN_CATALOG[option.plan].name} · {(subscriptionPlans.find((plan) => plan.durationMonths === option.durationMonths && plan.enabled)?.label || option.label)} · {option.isTrial ? '$0' : `$${(subscriptionPlans.find((plan) => plan.durationMonths === option.durationMonths && plan.enabled)?.priceUsd ?? Number(option.price.replace(/[^0-9.]/g, ''))).toFixed(2)}`}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{option.description}</span>
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {PLAN_CATALOG[option.plan].features.map((feature) => (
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
                    <label className="block text-xs text-sky-900">
                      Documento de identidad del propietario o representante
                      <span className="mt-1 flex min-h-10 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                        <ImagePlus className="h-4 w-4" />{uploading === 'identity' ? 'Subiendo…' : identityDocumentPath ? 'Documento adjuntado · cambiar' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}
                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                      </span>
                    </label>
                    <label className="block text-xs text-sky-900">
                      Registro comercial, RUC o documento que acredite el negocio
                      <span className="mt-1 flex min-h-10 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                        <ImagePlus className="h-4 w-4" />{uploading === 'business' ? 'Subiendo…' : businessDocumentPath ? 'Documento adjuntado · cambiar' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}
                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                      </span>
                    </label>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold">Método de pago</p>
                    <select value={selectedPaymentMethodId} onChange={(e) => { setSelectedPaymentMethodId(e.target.value); setPaymentDetailsCopied(false); }} className="w-full min-h-[42px] rounded-lg border border-black/15 bg-white px-3 text-sm">
                      {paymentMethods.filter((method) => method.enabled && (method.subscriptions || (selectedOption.isTrial && addVerification && method.verification))).map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                    </select>
                    {selectedPaymentMethod ? <>
                      {selectedPaymentMethod.details && <div className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border border-black/10 bg-[#FAF9F6] p-3"><p className="min-w-0 flex-1 break-words text-sm font-semibold text-[#171716]">{selectedPaymentMethod.details}</p><button type="button" onClick={copyPaymentDetails} className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 rounded-lg border border-[#1B5E3A]/25 bg-white px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><Copy className="h-4 w-4" />{paymentDetailsCopied ? 'Copiado' : 'Copiar número de cuenta'}</button></div>}
                      {selectedPaymentMethod.instructions && <p className="text-xs text-[#5C5B57]">{selectedPaymentMethod.instructions}</p>}
                      {selectedPaymentMethod.checkoutUrl && <a href={selectedPaymentMethod.checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[36px] items-center rounded-lg bg-[#171716] px-3 py-2 text-xs font-medium text-white">Abrir pasarela de pago</a>}
                    </> : <p className="text-xs text-red-700">El administrador aún no ha configurado métodos de pago.</p>}
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(Number(configuredPlan?.priceUsd ?? selectedOption.price.replace(/[^0-9.]/g, '')) + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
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
              {selectedOption.isTrial && !addVerification && <p className="text-xs text-[#1B5E3A]">La prueba activa tu tienda durante 8 días, sin transferencia ni comprobante.</p>}
              {selectedOption.isTrial && addVerification && <p className="text-xs text-[#5C5B57]">La prueba gratuita sigue siendo de 8 días. El pago corresponde únicamente a la verificación.</p>}
            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Enlace personalizado</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="mi-negocio" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Elige un enlace fácil de recordar.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda<select value={currency} onChange={(e) => setCurrency(e.target.value as 'NIO' | 'USD')} className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm"><option value="NIO">Córdobas (C$)</option><option value="USD">Dólares (US$)</option></select></label><label className="flex items-center gap-2 text-xs text-[#5C5B57] self-end pb-3"><input type="checkbox" checked={seedStarterProducts} onChange={(e) => setSeedStarterProducts(e.target.checked)} className="accent-[#1B5E3A]" />Agregar productos de ejemplo editables</label></div>
            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Imágenes de tu tienda (opcionales)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'logo' ? 'Subiendo logo…' : logoUrl ? 'Logo cargado · cambiar' : 'Subir logotipo'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'logo')} disabled={Boolean(uploading)} className="sr-only" /></label>
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'hero' ? 'Subiendo portada…' : heroImageUrl ? 'Portada cargada · cambiar' : 'Subir portada'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'hero')} disabled={Boolean(uploading)} className="sr-only" /></label>
              </div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading) || slugStatus === 'checking' || slugStatus === 'taken'} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
 + (subscriptionPlans.find((plan) => plan.durationMonths === option.durationMonths && plan.enabled)?.priceUsd ?? Number(option.price.replace(/[^0-9.]/g, ''))).toFixed(2))}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{option.description}</span>
                      <ul className="mt-2 space-y-1 text-[11px] text-[#4F4E49]">
                        {PLAN_CATALOG[option.plan].features.map((feature) => (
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
                    <label className="block text-xs text-sky-900">
                      Documento de identidad del propietario o representante
                      <span className="mt-1 flex min-h-10 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                        <ImagePlus className="h-4 w-4" />{uploading === 'identity' ? 'Subiendo…' : identityDocumentPath ? 'Documento adjuntado · cambiar' : 'Adjuntar identificación (JPG, PNG, WebP o PDF)'}
                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => handleVerificationDocument(e, 'identity')} disabled={Boolean(uploading)} className="sr-only" />
                      </span>
                    </label>
                    <label className="block text-xs text-sky-900">
                      Registro comercial, RUC o documento que acredite el negocio
                      <span className="mt-1 flex min-h-10 items-center gap-2 rounded-lg border border-dashed border-sky-300 bg-white p-3 cursor-pointer">
                        <ImagePlus className="h-4 w-4" />{uploading === 'business' ? 'Subiendo…' : businessDocumentPath ? 'Documento adjuntado · cambiar' : 'Adjuntar registro comercial (JPG, PNG, WebP o PDF)'}
                        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => handleVerificationDocument(e, 'business')} disabled={Boolean(uploading)} className="sr-only" />
                      </span>
                    </label>
                    <p className="text-[11px] text-sky-800">Los documentos se guardan de forma privada y solo los revisa el equipo administrador.</p>
                  </div>
                )}
              </div>
              {(!selectedOption.isTrial || addVerification) && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div>
                    <p className="text-xs font-semibold">Transferencia bancaria</p>
                    <p className="text-xs text-[#5C5B57] mt-1">Banco: <strong>LAFISE</strong></p>
                    <p className="text-xs text-[#5C5B57]">Cuenta: <strong className="font-mono">133223229</strong></p>
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>${(Number(selectedOption.price.replace(/[^0-9.]/g, '')) + (addVerification ? (verificationMonths === 1 ? 8 : 84) : 0)).toFixed(2)} USD</strong></p>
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
              {selectedOption.isTrial && !addVerification && <p className="text-xs text-[#1B5E3A]">La prueba activa tu tienda durante 8 días, sin transferencia ni comprobante.</p>}
              {selectedOption.isTrial && addVerification && <p className="text-xs text-[#5C5B57]">La prueba gratuita sigue siendo de 8 días. El pago corresponde únicamente a la verificación.</p>}
            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Datos del negocio</h2>
              <input required minLength={2} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Nombre del propietario" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <input required minLength={2} value={storeName} onChange={(e) => setStoreName(e.target.value)} placeholder="Nombre de tu tienda o negocio" className="w-full min-h-[44px] px-3.5 rounded-lg border border-black/15 text-sm" />
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#5C5B57]">Enlace personalizado</label>
                <div className="flex items-center gap-2"><span className="text-xs text-[#5C5B57]">/tienda/</span><input required value={slug} onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} placeholder="mi-negocio" className="flex-1 min-w-0 min-h-[42px] px-3 rounded-lg border border-black/15 text-sm" /></div>
                <p className={`text-[11px] ${slugStatus === 'available' ? 'text-green-700' : slugStatus === 'taken' ? 'text-red-700' : 'text-[#5C5B57]'}`}>{slugStatus === 'available' ? 'Enlace disponible' : slugStatus === 'taken' ? 'Este enlace ya está ocupado' : slugStatus === 'checking' ? 'Verificando disponibilidad…' : 'Elige un enlace fácil de recordar.'}</p>
              </div>
              <textarea value={tagline} onChange={(e) => setTagline(e.target.value)} maxLength={240} rows={2} placeholder="Describe brevemente tu negocio (opcional)" className="w-full px-3.5 py-3 rounded-lg border border-black/15 text-sm resize-y" />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label className="text-xs text-[#5C5B57]">Moneda<select value={currency} onChange={(e) => setCurrency(e.target.value as 'NIO' | 'USD')} className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-black/15 bg-white text-sm"><option value="NIO">Córdobas (C$)</option><option value="USD">Dólares (US$)</option></select></label><label className="flex items-center gap-2 text-xs text-[#5C5B57] self-end pb-3"><input type="checkbox" checked={seedStarterProducts} onChange={(e) => setSeedStarterProducts(e.target.checked)} className="accent-[#1B5E3A]" />Agregar productos de ejemplo editables</label></div>
            </section>
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Imágenes de tu tienda (opcionales)</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'logo' ? 'Subiendo logo…' : logoUrl ? 'Logo cargado · cambiar' : 'Subir logotipo'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'logo')} disabled={Boolean(uploading)} className="sr-only" /></label>
                <label className="min-h-[88px] p-3 rounded-lg border border-dashed border-black/20 flex items-center gap-3 cursor-pointer"><ImagePlus className="w-5 h-5 text-[#1B5E3A]" /><span className="text-xs">{uploading === 'hero' ? 'Subiendo portada…' : heroImageUrl ? 'Portada cargada · cambiar' : 'Subir portada'}</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleImage(e, 'hero')} disabled={Boolean(uploading)} className="sr-only" /></label>
              </div>
            </section>
            <button type="submit" disabled={submitting || Boolean(uploading) || slugStatus === 'checking' || slugStatus === 'taken'} className="w-full min-h-[48px] px-6 py-3 inline-flex items-center justify-center gap-2 text-sm font-semibold rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50">{submitting ? <><Loader2 className="w-4 h-4 animate-spin" />Procesando…</> : <>{selectedOption.isTrial ? 'Activar prueba gratuita' : 'Enviar comprobante y crear tienda'} <ArrowRight className="w-4 h-4" /></>}</button>
          </form>
        </div>
      </div>
    </div>
  );
}
