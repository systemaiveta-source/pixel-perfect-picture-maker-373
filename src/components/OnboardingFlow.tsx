import { ArrowLeft, ArrowRight, ImagePlus, Loader2, MessageCircle, Store } from 'lucide-react';
import type { AppUser } from '../types/auth';
import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { checkSlugAvailable, createAccountAndStore, slugifyStoreName, uploadValidatedImage } from '../lib/catalogService';
import type { StoreRecord, UserPlanId, UserProfile } from '../types/catalog';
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

type SubscriptionChoice = 'trial' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';
const SUBSCRIPTION_OPTIONS: Record<SubscriptionChoice, {
  label: string; price: string; description: string; plan: UserPlanId; durationMonths: number; isTrial: boolean;
}> = {
  trial: { label: 'Prueba gratuita', price: '$0', description: '8 días para probar WhatsShop', plan: 'free', durationMonths: 0, isTrial: true },
  monthly: { label: 'Mensual', price: '$1', description: '1 mes de servicio', plan: 'free', durationMonths: 1, isTrial: false },
  quarterly: { label: 'Trimestral', price: '$5', description: '3 meses de servicio', plan: 'pro', durationMonths: 3, isTrial: false },
  semiannual: { label: 'Semestral', price: '$10', description: '6 meses de servicio', plan: 'business', durationMonths: 6, isTrial: false },
  annual: { label: 'Anual', price: '$20', description: '12 meses de servicio', plan: 'business', durationMonths: 12, isTrial: false },
};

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
  const [uploading, setUploading] = useState<'logo' | 'hero' | 'receipt' | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionChoice>('trial');
  const [receiptImageUrl, setReceiptImageUrl] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const selectedOption = SUBSCRIPTION_OPTIONS[selectedPlan];
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const phone = phoneDigits.replace(/\D/g, '');
    if (phone.length < 6) { setError('Ingresa un número de WhatsApp válido con código de país.'); return; }
    if (ownerName.trim().length < 2 || storeName.trim().length < 2) { setError('Completa el nombre del propietario y el nombre de la tienda.'); return; }
    const cleanSlug = slugifyStoreName(slug);
    if (cleanSlug.length < 3 || slugStatus === 'taken' || slugStatus === 'checking') { setError('Elige una dirección web disponible de al menos 3 caracteres.'); return; }
    if (!selectedOption.isTrial && !receiptImageUrl) { setError('Adjunta una imagen del comprobante de transferencia para continuar.'); return; }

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
        logoUrl,
        heroImageUrl,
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
                {(Object.entries(SUBSCRIPTION_OPTIONS) as [SubscriptionChoice, typeof SUBSCRIPTION_OPTIONS[SubscriptionChoice]][]).map(([key, option]) => (
                  <label key={key} className={`p-3 rounded-lg border bg-white flex items-start gap-3 cursor-pointer ${selectedPlan === key ? 'border-[#1B5E3A] ring-1 ring-[#1B5E3A]' : 'border-black/15'}`}>
                    <input type="radio" name="subscriptionPlan" value={key} checked={selectedPlan === key} onChange={() => setSelectedPlan(key)} className="mt-1 accent-[#1B5E3A]" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{option.label} · {option.price}</span>
                      <span className="block text-[11px] text-[#5C5B57]">{option.description}</span>
                    </span>
                  </label>
                ))}
              </div>
              {!selectedOption.isTrial && (
                <div className="space-y-3 rounded-lg bg-white border border-black/10 p-3">
                  <div>
                    <p className="text-xs font-semibold">Transferencia bancaria</p>
                    <p className="text-xs text-[#5C5B57] mt-1">Banco: <strong>LAFISE</strong></p>
                    <p className="text-xs text-[#5C5B57]">Cuenta: <strong className="font-mono">133223229</strong></p>
                    <p className="text-xs text-[#5C5B57]">Monto a transferir: <strong>{selectedOption.price} USD</strong></p>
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
              {selectedOption.isTrial && <p className="text-xs text-[#1B5E3A]">La prueba activa tu tienda durante 8 días, sin transferencia ni comprobante.</p>}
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
