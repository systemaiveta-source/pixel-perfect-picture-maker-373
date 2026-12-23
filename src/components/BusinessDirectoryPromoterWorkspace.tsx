import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LogOut, MapPin, Store } from 'lucide-react';
import { STORE_CATEGORIES } from '../data/storeCategories';
import { getSubscriptionConfiguration } from '../lib/catalogService';
import type { PaymentMethodConfig, SubscriptionPlanConfig } from '../types/catalog';
import { supabase } from '../lib/supabase';
import { PromoterLocationTracker } from './PromoterLocationTracker';

type Submission = {
  id: string;
  business_name: string;
  city: string;
  phone: string;
  whatsapp_number: string;
  owner_contact_name: string;
  membership_status: string;
  is_published: boolean;
  created_at: string;
};

const initialForm = {
  business_name: '',
  category: 'otros',
  description: '',
  logo_url: '',
  phone: '',
  whatsapp_number: '',
  owner_contact_name: '',
  address: '',
  city: '',
  region: '',
  country_code: '+505',
  google_maps_url: '',
  registration_source: 'manual_address' as const,
  membership_plan: 'monthly' as 'monthly' | 'annual',
  latitude: null as number | null,
  longitude: null as number | null,
};

export function BusinessDirectoryPromoterWorkspace({
  userId,
  onSignOut,
}: {
  userId: string;
  onSignOut: () => Promise<void>;
}) {
  const [form, setForm] = useState(initialForm);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [referralCode, setReferralCode] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [creatingStore, setCreatingStore] = useState(false);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanConfig[]>([]);
  const [bankTransferMethods, setBankTransferMethods] = useState<PaymentMethodConfig[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'transfer'>('cash');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [receiptPath, setReceiptPath] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [entriesResult, agentResult, configurationResult] = await Promise.all([
      supabase.from('business_directory_entries')
        .select('id,business_name,city,phone,whatsapp_number,owner_contact_name,membership_status,is_published,created_at')
        .eq('created_by', userId)
        .is('store_id', null)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('sales_agents').select('referral_code').eq('user_id', userId).eq('status', 'active').maybeSingle(),
      getSubscriptionConfiguration(),
    ]);
    if (entriesResult.error || agentResult.error) setFeedback(entriesResult.error?.message || agentResult.error?.message || 'No se pudo cargar la información del agente.');
    else {
      setSubmissions((entriesResult.data || []) as Submission[]);
      setReferralCode(agentResult.data?.referral_code || '');
    }
    const activePlans = (configurationResult.subscriptionPlans || []).filter((plan) =>
      plan.enabled && Number(plan.priceUsd) > 0 && [1, 3, 6, 12].includes(Number(plan.durationMonths))
    );
    const transferMethods = (configurationResult.paymentMethods || []).filter((method) =>
      method.enabled && method.subscriptions && method.type === 'bank_transfer'
    );
    setSubscriptionPlans(activePlans);
    setBankTransferMethods(transferMethods);
    setSelectedPlanId((current) => activePlans.some((plan) => plan.id === current) ? current : (activePlans[0]?.id || ''));
    setPaymentMethodId((current) => transferMethods.some((method) => method.id === current) ? current : (transferMethods[0]?.id || ''));
    if (!activePlans.length) setFeedback('No hay planes de membresía activos para nuevas tiendas.');
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  const setField = <K extends keyof typeof initialForm>(key: K, value: (typeof initialForm)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const uploadLogo = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback('La imagen debe ser JPG, PNG o WEBP y pesar máximo 5 MB.');
      return;
    }
    setUploading(true);
    setFeedback('');
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = userId + '/' + crypto.randomUUID() + '.' + extension;
      const { error } = await supabase.storage.from('business-directory-logos')
        .upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from('business-directory-logos').getPublicUrl(path);
      setField('logo_url', data.publicUrl);
      setFeedback('Imagen cargada correctamente.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar la imagen.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (form.business_name.trim().length < 2 || !form.address.trim() || !form.city.trim()) {
      setFeedback('Completa el nombre del comercio, la dirección y la ciudad.');
      return;
    }
    setSaving(true);
    setFeedback('');
    const slugBase = form.business_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72);
    const slug = (slugBase || 'comercio') + '-' + crypto.randomUUID().slice(0, 8);
    const { error } = await supabase.from('business_directory_entries').insert({
      store_id: null,
      business_name: form.business_name.trim(),
      slug,
      category: form.category,
      description: form.description.trim(),
      logo_url: form.logo_url,
      phone: form.phone.trim(),
      whatsapp_number: form.whatsapp_number.trim(),
      owner_contact_name: form.owner_contact_name.trim(),
      address: form.address.trim(),
      city: form.city.trim(),
      region: form.region.trim(),
      country_code: form.country_code,
      google_maps_url: form.google_maps_url.trim(),
      latitude: form.latitude,
      longitude: form.longitude,
      registration_source: form.registration_source,
      membership_plan: form.membership_plan,
      membership_status: 'pending',
      is_published: false,
      created_by: userId,
    });
    setSaving(false);
    if (error) {
      setFeedback(error.message);
      return;
    }
    setForm(initialForm);
    setFeedback('Comercio registrado. Quedó pendiente de revisión administrativa y activación.');
    await load();
  };


  const uploadPaymentReceipt = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback('El comprobante debe ser JPG, PNG o WEBP y pesar máximo 5 MB.');
      return;
    }
    setUploadingReceipt(true);
    setFeedback('');
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = userId + '/' + crypto.randomUUID() + '.' + extension;
      const { error } = await supabase.storage.from('promoter-store-payment-proofs')
        .upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw error;
      setReceiptPath(path);
      setFeedback('Comprobante privado cargado correctamente.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar el comprobante.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const createStoreForOwner = async () => {
    if (!ownerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
      setFeedback('Escribe el correo de una cuenta ya registrada en WhatsShop.');
      return;
    }
    if (form.business_name.trim().length < 2 || !form.address.trim() || !form.city.trim()) {
      setFeedback('Completa el nombre del comercio, la dirección y la ciudad antes de crear la tienda.');
      return;
    }
    if (!form.whatsapp_number.trim()) {
      setFeedback('Completa el WhatsApp del comercio.');
      return;
    }
    const selectedPlan = subscriptionPlans.find((plan) => plan.id === selectedPlanId && plan.enabled);
    if (!selectedPlan) {
      setFeedback('Selecciona uno de los planes activos de WhatsShop.');
      return;
    }
    const transferMethod = bankTransferMethods.find((method) => method.id === paymentMethodId && method.enabled);
    if (paymentMode === 'transfer' && (!transferMethod || !receiptPath)) {
      setFeedback('Para transferencia selecciona un método bancario activo y adjunta el comprobante obligatorio.');
      return;
    }
    if (paymentMode === 'cash' && receiptPath) {
      setFeedback('El pago en efectivo se registra directamente por el promotor; no adjuntes un comprobante de transferencia.');
      return;
    }
    setCreatingStore(true);
    setFeedback('');
    const slugBase = form.business_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    const slug = (slugBase || 'comercio') + '-' + crypto.randomUUID().slice(0, 8);
    try {
      const { data, error } = await supabase.rpc('sales_agent_create_store_for_owner', {
        p_owner_email: ownerEmail.trim().toLowerCase(),
        p_store_name: form.business_name.trim(),
        p_slug: slug,
        p_store_category: form.category,
        p_subscription_plan_id: selectedPlan.id,
        p_payment_method_id: paymentMode === 'cash' ? 'promoter-cash' : transferMethod!.id,
        p_receipt_image_path: paymentMode === 'transfer' ? receiptPath : '',
        p_reference_number: referenceNumber.trim(),
        p_logo_url: form.logo_url,
        p_store_address: form.address.trim(),
        p_city: form.city.trim(),
        p_region: form.region.trim(),
        p_country_code: form.country_code,
        p_store_whatsapp: form.whatsapp_number.trim(),
        p_latitude: form.latitude,
        p_longitude: form.longitude,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.store_id || !row?.store_slug || !row?.payment_request_id) {
        throw new Error('La base de datos no confirmó la creación de la tienda y su solicitud de pago.');
      }
      setFeedback('Tienda creada para el propietario con el plan ' + selectedPlan.label + '. Solicitud enviada a Administración para validar el pago. La tienda seguirá privada hasta su aprobación.');
      setOwnerEmail('');
      setReceiptPath('');
      setReferenceNumber('');
      await load();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo crear la tienda y enviar la solicitud de pago.');
    } finally {
      setCreatingStore(false);
    }
  };

  const inviteToCreateStore = (item: Submission) => {
    if (!referralCode) {
      setFeedback('No se encontró el enlace de referido de tu cuenta. Contacta al administrador.');
      return;
    }
    const signupUrl = window.location.origin + '/crear?ref=' + encodeURIComponent(referralCode);
    const greeting = item.owner_contact_name ? 'Hola ' + item.owner_contact_name + ', ' : 'Hola, ';
    const message = greeting + 'tu comercio ' + item.business_name + ' ya está registrado para el Directorio Nacional. Si deseas tener también tu propia tienda en WhatsShop, completa el registro desde este enlace: ' + signupUrl + '. Tu cuenta y tu tienda quedarán a tu nombre; este enlace identifica al agente comercial que te está atendiendo.';
    const phone = (item.whatsapp_number || item.phone || '').replace(/\\D/g, '');
    const url = phone ? 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message) : 'https://wa.me/?text=' + encodeURIComponent(message);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const captureGps = () => {
    if (!navigator.geolocation) {
      setFeedback('Este dispositivo no permite capturar ubicación GPS.');
      return;
    }
    setFeedback('Obteniendo ubicación del comercio…');
    navigator.geolocation.getCurrentPosition((position) => {
      setForm((current) => ({
        ...current,
        google_maps_url: 'https://www.google.com/maps/search/?api=1&query=' + position.coords.latitude + ',' + position.coords.longitude,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      }));
      setFeedback('Ubicación capturada. Confirma la dirección antes de registrar.');
    }, () => setFeedback('No se pudo obtener la ubicación. Puedes pegar el enlace de Google Maps.'), {
      enableHighAccuracy: true, timeout: 15000, maximumAge: 0,
    });
  };

  return (
    <main className="min-h-screen bg-[#F7F8F5] px-4 py-5 text-[#202820] sm:px-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E3EAE1] bg-white p-4">
          <div>
            <p className="text-xs font-semibold text-[#267A45]">WhatsShop · Acceso exclusivo</p>
            <h1 className="text-xl font-black">Registro de comercios del Directorio</h1>
            <p className="mt-1 text-xs text-[#697669]">Registra comercios en el Directorio o crea directamente una tienda WhatsShop para un propietario que ya tenga una cuenta activa.</p>
          </div>
          <button type="button" onClick={() => void onSignOut()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold">
            <LogOut className="h-4 w-4" />Salir
          </button>
        </header>

        <PromoterLocationTracker userId={userId} />
        {feedback && <p role="status" className="rounded-xl border border-[#DDE6DB] bg-white p-3 text-sm">{feedback}</p>}

        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-[#E3EAE1] bg-white p-4 sm:p-6">
          <div className="flex items-center gap-2"><Store className="h-5 w-5 text-[#267A45]" /><h2 className="text-base font-bold">Datos del comercio</h2></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold sm:col-span-2">Nombre del comercio *
              <input required minLength={2} maxLength={120} value={form.business_name} onChange={e => setField('business_name', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">Categoría
              <select value={form.category} onChange={e => setField('category', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal">
                {STORE_CATEGORIES.map(item => <option key={item.id} value={item.id}>{item.emoji} {item.label}</option>)}
              </select>
            </label>
            <label className="text-xs font-semibold">Persona de contacto
              <input maxLength={100} value={form.owner_contact_name} onChange={e => setField('owner_contact_name', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Descripción breve
              <textarea maxLength={500} rows={3} value={form.description} onChange={e => setField('description', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Fotografía o logotipo (opcional)
              <span className="mt-1 flex flex-wrap items-center gap-3">
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={e => void uploadLogo(e.target.files?.[0])} className="max-w-full text-xs font-normal" />
                {uploading && <span className="text-xs text-[#697669]">Subiendo…</span>}
              </span>
              {form.logo_url && <span className="mt-2 block text-[11px] font-normal text-emerald-700">Imagen cargada.</span>}
            </label>
            <label className="text-xs font-semibold">Teléfono
              <input maxLength={25} value={form.phone} onChange={e => setField('phone', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">WhatsApp
              <input maxLength={25} value={form.whatsapp_number} onChange={e => setField('whatsapp_number', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Dirección del comercio *
              <input required maxLength={240} value={form.address} onChange={e => setField('address', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">Ciudad *
              <input required maxLength={100} value={form.city} onChange={e => setField('city', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">Departamento / Región
              <input maxLength={100} value={form.region} onChange={e => setField('region', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Enlace de Google Maps (opcional)
              <input type="url" value={form.google_maps_url} onChange={e => setField('google_maps_url', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" placeholder="https://maps.google.com/…" />
            </label>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F5F8F3] p-3">
              <p className="text-xs text-[#526452]">Puedes capturar la ubicación desde el establecimiento.{form.latitude != null && form.longitude != null ? ' GPS: ' + form.latitude.toFixed(6) + ', ' + form.longitude.toFixed(6) : ''}</p>
              <button type="button" onClick={captureGps} className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 text-xs font-semibold"><MapPin className="h-4 w-4" />Capturar GPS</button>
            </div>
            <label className="text-xs font-semibold">Membresía solicitada
              <select value={form.membership_plan} onChange={e => setField('membership_plan', e.target.value as typeof initialForm.membership_plan)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal">
                <option value="monthly">Mensual</option><option value="annual">Anual</option>
              </select>
            </label>
            <label className="text-xs font-semibold">País / código telefónico
              <input maxLength={5} value={form.country_code} onChange={e => setField('country_code', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
          </div>

          <div className="sm:col-span-2 rounded-xl border border-[#DDE6DB] bg-[#F5F8F3] p-3 space-y-3">
            <h3 className="text-sm font-bold">Plan y pago de la nueva tienda</h3>
            <label className="block text-xs font-semibold">Plan activo elegido por el propietario *
              <select value={selectedPlanId} onChange={e => setSelectedPlanId(e.target.value)} disabled={!subscriptionPlans.length || creatingStore} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                {subscriptionPlans.map(plan => <option key={plan.id} value={plan.id}>{plan.label} · US${Number(plan.priceUsd).toFixed(2)} · {plan.durationMonths} {plan.durationMonths === 1 ? 'mes' : 'meses'}</option>)}
              </select>
            </label>
            {subscriptionPlans.find(plan => plan.id === selectedPlanId)?.description && <p className="text-[11px] text-[#697669]">{subscriptionPlans.find(plan => plan.id === selectedPlanId)?.description}</p>}
            <label className="block text-xs font-semibold">Forma de pago *
              <select value={paymentMode} onChange={e => { setPaymentMode(e.target.value as 'cash' | 'transfer'); setReceiptPath(''); setReferenceNumber(''); }} disabled={creatingStore} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                <option value="cash">Efectivo recibido por el promotor</option>
                <option value="transfer" disabled={!bankTransferMethods.length}>Transferencia bancaria</option>
              </select>
            </label>
            {paymentMode === 'cash' ? (
              <p className="rounded-lg border border-[#DDE6DB] bg-white p-3 text-xs leading-5 text-[#526452]">El efectivo se registra exclusivamente desde este panel del promotor. Administración deberá confirmar que recibió el pago antes de activar y publicar la tienda.</p>
            ) : (
              <div className="space-y-2 rounded-lg border border-[#DDE6DB] bg-white p-3">
                <label className="block text-xs font-semibold">Cuenta bancaria configurada *
                  <select value={paymentMethodId} onChange={e => setPaymentMethodId(e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal">
                    {bankTransferMethods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
                  </select>
                </label>
                {bankTransferMethods.find(method => method.id === paymentMethodId)?.details && <p className="text-[11px] text-[#697669]">{bankTransferMethods.find(method => method.id === paymentMethodId)?.details}</p>}
                <label className="block text-xs font-semibold">Comprobante de transferencia obligatorio *
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingReceipt || creatingStore} onChange={e => { void uploadPaymentReceipt(e.target.files?.[0]); e.target.value = ''; }} className="mt-1 block w-full text-xs font-normal" />
                </label>
                {uploadingReceipt ? <p className="text-[11px] text-[#697669]">Subiendo comprobante privado…</p> : receiptPath ? <p className="text-[11px] font-semibold text-emerald-700">Comprobante adjunto y guardado de forma privada.</p> : <p className="text-[11px] text-amber-700">Debes adjuntar el comprobante antes de enviar la solicitud.</p>}
                <label className="block text-xs font-semibold">Número de referencia (opcional)
                  <input value={referenceNumber} onChange={e => setReferenceNumber(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
                </label>
              </div>
            )}
            <label className="block text-xs font-semibold">Correo de la cuenta propietaria de WhatsShop *
              <input type="email" value={ownerEmail} onChange={e => setOwnerEmail(e.target.value)} placeholder="propietario@correo.com" className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal" />
            </label>
            <p className="text-[11px] leading-5 text-[#697669]">La tienda se creará a nombre de esta cuenta existente. El propietario debe tener su perfil activo y WhatsApp registrado. No se crearán cuentas nuevas ni se asignará la tienda al promotor. La membresía se activa únicamente después de la validación administrativa.</p>
            <button type="button" onClick={() => void createStoreForOwner()} disabled={creatingStore || uploading || uploadingReceipt || !subscriptionPlans.length || (paymentMode === 'transfer' && (!bankTransferMethods.length || !receiptPath))} className="min-h-11 w-full rounded-lg bg-[#174B32] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
              {creatingStore ? 'Enviando solicitud…' : 'Crear tienda y enviar pago a aprobación'}
            </button>
          </div>
          <button type="submit" disabled={saving || uploading || creatingStore} className="min-h-11 w-full rounded-lg bg-[#1B5E3A] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            {saving ? 'Registrando comercio…' : 'Registrar únicamente en el Directorio'}
          </button>
          <p className="text-[11px] leading-5 text-[#788578]">El registro no publica el comercio automáticamente. La administración revisa los datos, pagos y membresía antes de activar su ficha pública.</p>
        </form>

        <section className="space-y-3 rounded-2xl border border-[#E3EAE1] bg-white p-4 sm:p-6">
          <h2 className="text-base font-bold">Mis comercios registrados</h2>
          {loading ? <p className="text-sm text-[#697669]">Cargando registros…</p>
            : !submissions.length ? <p className="text-sm text-[#697669]">Todavía no has registrado comercios.</p>
            : submissions.map(item => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-0">
              <div><p className="text-sm font-semibold">{item.business_name}</p><p className="text-xs text-[#697669]">{item.city} · {new Date(item.created_at).toLocaleDateString()}</p></div>
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#F5F8F3] px-3 py-1 text-xs font-semibold">{item.is_published ? 'Publicado' : item.membership_status === 'pending' ? 'Pendiente de revisión' : item.membership_status}</span><button type="button" onClick={() => inviteToCreateStore(item)} className="rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-semibold text-white">Invitar a crear tienda WhatsShop</button></div>
            </article>)}
        </section>
        <p className="text-center text-[11px] text-[#899389]">Área privada para promotores autorizados por WhatsShop.</p>
      </div>
    </main>
  );
}

