import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, LogOut, MapPin, MessageCircle, Store } from 'lucide-react';
import { STORE_CATEGORIES } from '../data/storeCategories';
import { getSubscriptionConfiguration } from '../lib/catalogService';
import type { PaymentMethodConfig, SubscriptionPlanConfig } from '../types/catalog';
import { supabase } from '../lib/supabase';
import { PromoterLocationTracker } from './PromoterLocationTracker';

type Submission = {
  id: string;
  owner_email: string;
  business_name: string;
  city: string;
  phone: string;
  whatsapp_number: string;
  owner_contact_name: string;
  membership_status: string;
  is_published: boolean;
  created_at: string;
};

type DirectoryMatch = {
  id: string;
  store_id: string | null;
  business_name: string;
  category: string;
  description: string;
  logo_url: string;
  phone: string;
  whatsapp_number: string;
  owner_contact_name: string;
  address: string;
  city: string;
  region: string;
  country_code: string;
  google_maps_url: string;
  latitude: number | null;
  longitude: number | null;
  membership_status: string;
  membership_expires_at: string | null;
};

// Store phone values in international E.164 form using the selected country calling code.
// Promoters enter only the national number; already-international values are preserved.
const getActionErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const value = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
    const message = typeof value.message === 'string' ? value.message : '';
    const details = typeof value.details === 'string' ? value.details : '';
    const hint = typeof value.hint === 'string' ? value.hint : '';
    const code = typeof value.code === 'string' ? value.code : '';
    const diagnostic = [message, details, hint].filter(Boolean).join(' ');
    return diagnostic ? (code ? diagnostic + ' (código ' + code + ')' : diagnostic) : fallback;
  }
  return fallback;
};

const normalizeDirectoryPhone = (value: string, countryCode: string) => {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  if (trimmed.startsWith('+')) return '+' + digits;
  if (digits.startsWith('00')) return '+' + digits.slice(2);
  const callingCode = countryCode.replace(/\D/g, '');
  if (!callingCode) return '+' + digits;
  if (digits.startsWith(callingCode) && digits.length > callingCode.length + 5) return '+' + digits;
  return '+' + callingCode + digits;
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
  membership_plan: 'monthly' as const,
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
  const [directoryMatch, setDirectoryMatch] = useState<DirectoryMatch | null>(null);
  const [storeMatch, setStoreMatch] = useState<DirectoryMatch | null>(null);
  const [bannerUrl, setBannerUrl] = useState('');
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [directoryLookupStatus, setDirectoryLookupStatus] = useState<'idle' | 'searching' | 'found' | 'store_found' | 'not_found' | 'multiple' | 'linked'>('idle');
  const [creatingStore, setCreatingStore] = useState(false);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanConfig[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [storePaymentMethodId, setStorePaymentMethodId] = useState('');
  const [storeReceiptPath, setStoreReceiptPath] = useState('');
  const [storeReferenceNumber, setStoreReferenceNumber] = useState('');
  const [directoryPaymentMethodId, setDirectoryPaymentMethodId] = useState('promoter-cash');
  const [directoryReceiptPath, setDirectoryReceiptPath] = useState('');
  const [directoryReferenceNumber, setDirectoryReferenceNumber] = useState('');
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const [entriesResult, agentResult, configurationResult] = await Promise.all([
      supabase.from('business_directory_entries')
        .select('id,owner_email,business_name,city,phone,whatsapp_number,owner_contact_name,membership_status,is_published,created_at')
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
    const activePlans = (configurationResult.subscriptionPlans || []).filter(plan => plan.enabled && Number(plan.priceUsd) > 0 && Number(plan.durationMonths) === 1);
    const activeMethods = (configurationResult.paymentMethods || []).filter(method => method.enabled && method.subscriptions);
    setSubscriptionPlans(activePlans);
    setPaymentMethods(activeMethods);
    setSelectedPlanId(current => activePlans.some(plan => plan.id === current) ? current : (activePlans[0]?.id || ''));
    setStorePaymentMethodId(current => activeMethods.some(method => method.id === current) ? current : (activeMethods[0]?.id || ''));
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (window.location.hash !== '#crear-tienda-whatsapp') return;
    const timer = window.setTimeout(() => {
      document.getElementById('crear-tienda-whatsapp')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    try {
      const message = window.sessionStorage.getItem('whatsshop-promoter-success');
      if (message) {
        window.sessionStorage.removeItem('whatsshop-promoter-success');
        setFeedback(message);
      }
    } catch {
      // The registration flow still works when browser storage is unavailable.
    }
  }, []);

  const refreshAfterSuccessfulCreation = (message: string) => {
    setFeedback(message);
    try {
      window.sessionStorage.setItem('whatsshop-promoter-success', message);
      window.setTimeout(() => window.location.reload(), 1000);
    } catch {
      // Keep the success message visible and refresh the list when storage is blocked.
      void load();
    }
  };

  useEffect(() => {
    const email = ownerEmail.trim().toLowerCase();
    setDirectoryMatch(null);
    setStoreMatch(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setDirectoryLookupStatus('idle');
      return;
    }
    let active = true;
    setDirectoryLookupStatus('searching');
    const timer = window.setTimeout(async () => {
      const { data: directoryRows, error: directoryError } = await supabase.rpc('sales_agent_lookup_directory_business_by_email', {
        p_owner_email: email,
      });
      if (!active) return;
      if (directoryError) {
        setDirectoryLookupStatus('idle');
        setFeedback('No se pudo consultar el Directorio para ese correo: ' + directoryError.message);
        return;
      }
      if ((directoryRows || []).length > 1) {
        setDirectoryLookupStatus('multiple');
        return;
      }
      const directory = (directoryRows || [])[0] as DirectoryMatch | undefined;
      if (directory) {
        setDirectoryMatch(directory);
        setDirectoryLookupStatus(directory.store_id ? 'linked' : 'found');
        if (!directory.store_id) {
          setForm(current => ({
            ...current,
            business_name: directory.business_name || '',
            category: directory.category || 'otros',
            description: directory.description || '',
            logo_url: directory.logo_url || '',
            phone: directory.phone || '',
            whatsapp_number: directory.whatsapp_number || '',
            owner_contact_name: directory.owner_contact_name || '',
            address: directory.address || '',
            city: directory.city || '',
            region: directory.region || '',
            country_code: directory.country_code || '+505',
            google_maps_url: directory.google_maps_url || '',
            latitude: directory.latitude ?? null,
            longitude: directory.longitude ?? null,
          }));
        }
        return;
      }
      const { data: storeRows, error: storeError } = await supabase.rpc('sales_agent_lookup_store_for_directory_by_email', {
        p_owner_email: email,
      });
      if (!active) return;
      if (storeError) {
        setDirectoryLookupStatus('idle');
        setFeedback('No se pudo consultar la tienda WhatsShop para ese correo: ' + storeError.message);
        return;
      }
      if ((storeRows || []).length > 1) {
        setDirectoryLookupStatus('multiple');
        return;
      }
      const store = (storeRows || [])[0] as (DirectoryMatch & { store_id: string; already_in_directory: boolean }) | undefined;
      if (!store) {
        setDirectoryLookupStatus('not_found');
        return;
      }
      if (store.already_in_directory) {
        setDirectoryLookupStatus('linked');
        setFeedback('Esta tienda ya tiene una ficha vinculada al Directorio. No se creará una ficha duplicada.');
        return;
      }
      setStoreMatch(store);
      setDirectoryLookupStatus('store_found');
      setForm(current => ({
        ...current,
        business_name: store.business_name || '',
        category: store.category || 'otros',
        description: store.description || '',
        logo_url: store.logo_url || '',
        phone: store.phone || '',
        whatsapp_number: store.whatsapp_number || '',
        owner_contact_name: store.owner_contact_name || '',
        address: store.address || '',
        city: store.city || '',
        region: store.region || '',
        country_code: store.country_code || '+505',
        google_maps_url: store.google_maps_url || '',
        latitude: store.latitude ?? null,
        longitude: store.longitude ?? null,
      }));
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [ownerEmail, userId]);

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
      if (!data.publicUrl) throw new Error('El almacenamiento no devolvió la dirección pública de la imagen.');
      // Confirm the uploaded object is actually readable before marking it as ready.
      await new Promise<void>((resolve, reject) => {
        const preview = new window.Image();
        preview.onload = () => resolve();
        preview.onerror = () => reject(new Error('La imagen se subió, pero no se pudo leer desde el Directorio. Vuelve a intentarlo.'));
        preview.src = data.publicUrl;
      });
      setField('logo_url', data.publicUrl);
      setFeedback('Imagen subida y verificada. Esta vista previa es la que se guardará en el comercio.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar la imagen.');
    } finally {
      setUploading(false);
    }
  };


  const uploadBanner = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback('El banner debe ser JPG, PNG o WEBP y pesar máximo 5 MB.');
      return;
    }
    setUploadingBanner(true);
    setFeedback('');
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = userId + '/banner-' + crypto.randomUUID() + '.' + extension;
      const { error } = await supabase.storage.from('business-directory-logos').upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from('business-directory-logos').getPublicUrl(path);
      if (!data.publicUrl) throw new Error('El almacenamiento no devolvió la dirección pública del banner.');
      await new Promise<void>((resolve, reject) => {
        const preview = new window.Image();
        preview.onload = () => resolve();
        preview.onerror = () => reject(new Error('El banner se subió, pero no se pudo leer. Vuelve a intentarlo.'));
        preview.src = data.publicUrl;
      });
      setBannerUrl(data.publicUrl);
      setFeedback('Banner subido y verificado correctamente.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar el banner.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const uploadPaymentReceipt = async (file: File | undefined, target: 'directory' | 'store') => {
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
      const { error } = await supabase.storage.from('promoter-store-payment-proofs').upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw error;
      if (target === 'directory') setDirectoryReceiptPath(path);
      else setStoreReceiptPath(path);
      setFeedback('Comprobante privado cargado correctamente.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar el comprobante.');
    } finally {
      setUploadingReceipt(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (directoryLookupStatus === 'searching' || directoryLookupStatus === 'multiple' || directoryMatch) {
      setFeedback('Ya existe una coincidencia de este correo en el Directorio o la búsqueda aún no termina. Usa el registro existente para crear la tienda y evita duplicar el comercio.');
      return;
    }
    if (form.business_name.trim().length < 2 || !form.address.trim() || !form.city.trim()) {
      setFeedback('Completa el nombre del comercio, la dirección y la ciudad.');
      return;
    }
    // The form intentionally uses noValidate so optional browser-native fields
    // cannot silently prevent this handler from running on mobile browsers.
    const mapsUrl = form.google_maps_url.trim();
    if (mapsUrl) {
      try {
        const parsedMapsUrl = new URL(mapsUrl);
        if (parsedMapsUrl.protocol !== 'https:' && parsedMapsUrl.protocol !== 'http:') {
          throw new Error('invalid protocol');
        }
      } catch {
        setFeedback('El enlace de Google Maps debe ser una dirección válida que comience con https:// o http://.');
        return;
      }
    }
    const isCash = directoryPaymentMethodId === 'promoter-cash';
    if (!isCash && !directoryReceiptPath) {
      setFeedback('Adjunta el comprobante para el pago del Directorio.');
      return;
    }
    setSaving(true);
    setFeedback('');
    const slugBase = form.business_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72);
    const slug = (slugBase || 'comercio') + '-' + crypto.randomUUID().slice(0, 8);
    try {
      const { data, error } = storeMatch
        ? await supabase.rpc('sales_agent_register_directory_business_from_store_email', {
            p_owner_email: ownerEmail.trim().toLowerCase(),
            p_payment_method_id: directoryPaymentMethodId,
            p_receipt_path: isCash ? '' : directoryReceiptPath,
            p_reference_number: directoryReferenceNumber.trim(),
            p_category: form.category,
            p_description: form.description.trim(),
            p_logo_url: form.logo_url,
            p_phone: normalizeDirectoryPhone(form.phone, form.country_code),
            p_whatsapp_number: normalizeDirectoryPhone(form.whatsapp_number, form.country_code),
            p_owner_contact_name: form.owner_contact_name.trim(),
            p_address: form.address.trim(),
            p_city: form.city.trim(),
            p_region: form.region.trim(),
            p_country_code: form.country_code,
            p_google_maps_url: form.google_maps_url.trim(),
            p_latitude: form.latitude,
            p_longitude: form.longitude,
          })
        : await supabase.rpc('sales_agent_register_directory_business_with_email', {
        p_business_name: form.business_name.trim(),
        p_slug: slug,
        p_category: form.category,
        p_description: form.description.trim(),
        p_logo_url: form.logo_url,
        p_phone: normalizeDirectoryPhone(form.phone, form.country_code),
        p_whatsapp_number: normalizeDirectoryPhone(form.whatsapp_number, form.country_code),
        p_owner_contact_name: form.owner_contact_name.trim(),
        p_address: form.address.trim(),
        p_city: form.city.trim(),
        p_region: form.region.trim(),
        p_country_code: form.country_code,
        p_google_maps_url: form.google_maps_url.trim(),
        p_registration_source: form.registration_source,
        p_latitude: form.latitude,
        p_longitude: form.longitude,
        p_payment_method_id: directoryPaymentMethodId,
        p_receipt_path: isCash ? '' : directoryReceiptPath,
        p_reference_number: directoryReferenceNumber.trim(),
        p_owner_email: ownerEmail.trim().toLowerCase(),
      });
      if (error) throw error;
      const registration = data as { entry_id?: string; payment_request_id?: string } | null;
      if (!registration?.entry_id || !registration?.payment_request_id) {
        throw new Error('WhatsShop no confirmó la creación del registro del Directorio. No se limpiaron los datos para que puedas revisar e intentarlo de nuevo.');
      }
      setForm(initialForm);
      setOwnerEmail('');
      setDirectoryMatch(null);
      setStoreMatch(null);
      setDirectoryLookupStatus('idle');
      setDirectoryReceiptPath('');
      setDirectoryReferenceNumber('');
      setStoreReceiptPath('');
      setStoreReferenceNumber('');
      refreshAfterSuccessfulCreation(isCash
        ? '¡Directorio creado con éxito! Efectivo C$100 recibido por el promotor; membresía del Directorio activada.'
        : '¡Directorio creado con éxito! El comprobante fue enviado y el pago está pendiente de aprobación administrativa.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo registrar el comercio.');
    } finally {
      setSaving(false);
    }
  };


  const createStoreForOwner = async () => {
    if (directoryLookupStatus === 'searching') {
      setFeedback('Estamos verificando el correo del propietario. Espera un momento y vuelve a pulsar Crear tienda.');
      return;
    }
    if (directoryLookupStatus === 'multiple') {
      setFeedback('Este correo tiene más de un comercio registrado en el Directorio. Debes resolver esa coincidencia antes de crear la tienda.');
      return;
    }
    if (directoryMatch?.store_id) {
      setFeedback('Este comercio ya tiene una tienda WhatsShop vinculada. No se creará una segunda tienda.');
      return;
    }
    if (!ownerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail.trim())) {
      setFeedback('Escribe el correo de una cuenta ya registrada en WhatsShop.');
      return;
    }
    if (form.business_name.trim().length < 2 || !form.address.trim() || !form.city.trim()) {
      setFeedback('Completa el nombre del comercio, la dirección y la ciudad antes de crear la tienda.');
      return;
    }
    if (!form.whatsapp_number.trim() && !directoryMatch) {
      setFeedback('Completa el WhatsApp del comercio.');
      return;
    }
    const selectedPlan = subscriptionPlans.find(plan => plan.id === selectedPlanId && plan.enabled);
    const selectedMethod = paymentMethods.find(method => method.id === storePaymentMethodId && method.enabled && method.subscriptions);
    if (!selectedPlan) { setFeedback('Selecciona un plan activo de WhatsShop.'); return; }
    if (!selectedMethod) { setFeedback('Selecciona un método de pago habilitado.'); return; }
    if (!storeReceiptPath) { setFeedback('Adjunta el comprobante de pago de la tienda.'); return; }
    if (!bannerUrl) { setFeedback('Adjunta la imagen del banner del comercio antes de crear la tienda.'); return; }
    const directoryMembershipActive = !!directoryMatch && directoryMatch.membership_status === 'active' && (!directoryMatch.membership_expires_at || new Date(directoryMatch.membership_expires_at).getTime() > Date.now());
    if (directoryMatch && !directoryMembershipActive && directoryPaymentMethodId !== 'promoter-cash' && !directoryReceiptPath) {
      setFeedback('La membresía del Directorio no está activa. Adjunta el comprobante del pago del Directorio para continuar.'); return;
    }
    setCreatingStore(true);
    setFeedback('');
    const slugBase = form.business_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
    const slug = (slugBase || 'comercio') + '-' + crypto.randomUUID().slice(0, 8);
    try {
      if (directoryMatch && !directoryMembershipActive) {
        const { error: directoryPaymentError } = await supabase.rpc('sales_agent_submit_existing_directory_membership_payment', {
          p_entry_id: directoryMatch.id,
          p_payment_method_id: directoryPaymentMethodId,
          p_receipt_path: directoryPaymentMethodId === 'promoter-cash' ? '' : directoryReceiptPath,
          p_reference_number: directoryReferenceNumber.trim(),
        });
        if (directoryPaymentError) throw directoryPaymentError;
      }
      const { data, error } = await supabase.rpc('sales_agent_create_store_for_owner_from_directory', {
        p_owner_email: ownerEmail.trim().toLowerCase(),
        p_store_name: form.business_name.trim(),
        p_slug: slug,
        p_store_category: form.category,
        p_logo_url: form.logo_url,
        p_store_address: form.address.trim(),
        p_city: form.city.trim(),
        p_region: form.region.trim(),
        p_country_code: form.country_code,
        p_store_whatsapp: normalizeDirectoryPhone(form.whatsapp_number, form.country_code),
        p_latitude: form.latitude,
        p_longitude: form.longitude,
        p_subscription_plan_id: selectedPlan.id,
        p_payment_method_id: selectedMethod.id,
        p_receipt_image_path: storeReceiptPath,
        p_reference_number: storeReferenceNumber.trim(),
        p_banner_url: bannerUrl,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.store_id || !row?.store_slug || !row?.payment_request_id) throw new Error('La base de datos no confirmó la tienda y su solicitud de pago.');
      setForm(initialForm);
      setOwnerEmail('');
      setDirectoryMatch(null);
      setStoreMatch(null);
      setDirectoryLookupStatus('idle');
      setDirectoryReceiptPath('');
      setDirectoryReferenceNumber('');
      setStoreReceiptPath('');
      setStoreReferenceNumber('');
      setBannerUrl('');
      refreshAfterSuccessfulCreation('¡Tienda creada con éxito! Se envió la solicitud del plan ' + selectedPlan.label + ' a Administración. La tienda permanecerá privada hasta la aprobación. Enlace: /tienda/' + row.store_slug);
    } catch (error) {
      setFeedback(getActionErrorMessage(error, 'No se pudo crear la tienda.'));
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
    const phone = (item.whatsapp_number || item.phone || '').replace(/\D/g, '');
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
          <div className="flex min-w-0 items-center gap-3"><button type="button" onClick={() => window.location.assign('/agente')} aria-label="Volver al panel de promotores" title="Volver atrás" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"><ArrowLeft className="h-5 w-5" /></button><div>
            <p className="text-xs font-semibold text-[#267A45]">WhatsShop · Acceso exclusivo</p>
            <h1 className="text-xl font-black">Registro de comercios del Directorio</h1>
            <p className="mt-1 text-xs text-[#697669]">Registra comercios en el Directorio o crea directamente una tienda WhatsShop para un propietario que ya tenga una cuenta activa.</p>
          </div></div>
          <button type="button" onClick={() => void onSignOut()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold">
            <LogOut className="h-4 w-4" />Salir
          </button>
        </header>

        <PromoterLocationTracker userId={userId} />
        {feedback && <p role="status" aria-live="polite" className="rounded-xl border border-[#DDE6DB] bg-white p-3 text-sm">{feedback}</p>}

        <form noValidate onSubmit={submit} className="space-y-4 rounded-2xl border border-[#E3EAE1] bg-white p-4 sm:p-6">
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
            <label className="text-xs font-semibold sm:col-span-2">Correo electrónico del propietario (para vincular la tienda WhatsShop)
              <input type="email" value={ownerEmail} onChange={e => { if (directoryMatch || storeMatch) setForm(initialForm); setDirectoryMatch(null); setStoreMatch(null); setDirectoryLookupStatus('idle'); setBannerUrl(''); setOwnerEmail(e.target.value); }} placeholder="propietario@correo.com" className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
              <span className="mt-1 block text-[11px] font-normal text-[#697669]">Usa el correo de la cuenta propietaria. WhatsShop buscará primero en el Directorio y después entre las tiendas registradas para completar automáticamente los datos.</span>
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Descripción breve
              <textarea maxLength={500} rows={3} value={form.description} onChange={e => setField('description', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold sm:col-span-2">Logo del comercio (opcional)
              <span className="mt-1 block text-[11px] font-normal text-[#697669]">Selecciona una imagen directamente desde la galería o los archivos de tu teléfono. No necesitas pegar ningún enlace. Formatos: JPG, PNG o WEBP; máximo 5 MB.</span>
              <span className="mt-2 flex flex-wrap items-center gap-3">
                <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={e => { void uploadLogo(e.target.files?.[0]); e.target.value = ''; }} className="block w-full cursor-pointer rounded-xl border border-[#1B5E3A]/30 bg-white px-3 py-2 text-sm font-semibold text-[#1B5E3A] shadow-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[#1B5E3A] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#164B30] disabled:cursor-not-allowed disabled:opacity-60" />
                {uploading && <span className="text-xs text-[#697669]">Subiendo logo…</span>}
              </span>
              {form.logo_url && <span className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-normal text-emerald-800"><img src={form.logo_url} alt="Vista previa del logo que se guardará en el Directorio" className="h-24 w-24 shrink-0 rounded-lg border border-emerald-200 bg-white p-1 object-contain" /><span className="min-w-0"><strong className="block">Imagen lista para guardar</strong><span className="mt-1 block">Esta es la imagen que se asociará al comercio. Si no aparece, no continúes hasta volver a cargarla.</span></span></span>}
            </label>
            <label className="text-xs font-semibold">Teléfono
              <input type="tel" inputMode="tel" autoComplete="tel-national" maxLength={25} placeholder="Número sin código de país" value={form.phone} onChange={e => setField('phone', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">WhatsApp
              <input type="tel" inputMode="tel" autoComplete="tel-national" maxLength={25} placeholder="Número sin código de país" value={form.whatsapp_number} onChange={e => setField('whatsapp_number', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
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
            <div className="rounded-lg bg-[#F5F8F3] px-3 py-2 text-xs">Membresía del Directorio: <b>Mensual · C$100 (US$2.70)</b><span className="block text-[11px] font-normal text-[#697669]">Tasa aplicada: C$37 por US$1.</span></div>
            {!directoryMatch && <div className="sm:col-span-2 rounded-lg border border-[#DDE6DB] p-3 space-y-2">
              <label className="block text-xs font-semibold">Método de pago del Directorio
                <select value={directoryPaymentMethodId} onChange={e => { setDirectoryPaymentMethodId(e.target.value); setDirectoryReceiptPath(''); }} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                  <option value="promoter-cash">Efectivo recibido por el promotor · C$100</option>
                  {paymentMethods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
                </select>
              </label>
              {directoryPaymentMethodId === 'promoter-cash' ? <p className="text-[11px] text-emerald-700">El promotor confirma el cobro en efectivo. No requiere comprobante y la membresía se activa al registrar.</p> : <>
                <p className="text-[11px] text-[#697669]">{paymentMethods.find(method => method.id === directoryPaymentMethodId)?.details} · {paymentMethods.find(method => method.id === directoryPaymentMethodId)?.instructions} {paymentMethods.find(method => method.id === directoryPaymentMethodId)?.walletAddress && <span className="block break-all">Billetera: {paymentMethods.find(method => method.id === directoryPaymentMethodId)?.walletAddress} · {paymentMethods.find(method => method.id === directoryPaymentMethodId)?.cryptoNetwork}</span>}</p>
                <label className="block text-xs font-semibold">Comprobante del Directorio obligatorio *
                  <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingReceipt} onChange={e => { void uploadPaymentReceipt(e.target.files?.[0], 'directory'); e.target.value = ''; }} className="mt-2 block w-full cursor-pointer rounded-xl border border-[#1B5E3A]/30 bg-white px-3 py-2 text-sm font-semibold text-[#1B5E3A] shadow-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[#1B5E3A] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#164B30] disabled:cursor-not-allowed disabled:opacity-60" />
                </label>
                {directoryReceiptPath && <p className="text-[11px] font-semibold text-emerald-700">Comprobante adjunto.</p>}
                <label className="block text-xs font-semibold">Referencia (opcional)
                  <input value={directoryReferenceNumber} onChange={e => setDirectoryReferenceNumber(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" />
                </label>
              </>}
            </div>}
            <label className="text-xs font-semibold">País / código telefónico
              <input maxLength={5} value={form.country_code} onChange={e => setField('country_code', e.target.value)} className="mt-1 w-full rounded-lg border px-3 py-2.5 text-sm font-normal" />
              <span className="mt-1 block text-[11px] font-normal text-[#697669]">El código seleccionado se agrega automáticamente. Ingresa Teléfono y WhatsApp sin repetir el prefijo internacional.</span>
            </label>
          </div>

          <div id="crear-tienda-whatsapp" className="sm:col-span-2 scroll-mt-4 rounded-xl border border-[#DDE6DB] bg-[#F5F8F3] p-3 space-y-3">
            <h3 className="text-sm font-bold">Crear tienda WhatsShop para este propietario</h3>
            <p className="text-[11px] leading-5 text-[#697669]">El correo del propietario se captura en los datos del comercio. Si existe un registro del Directorio con ese correo, sus datos se cargan automáticamente. El plan de tienda se cobra por separado de la membresía del Directorio.</p>
            {directoryLookupStatus === 'searching' && <p role="status" className="text-xs text-[#697669]">Buscando el correo en el Directorio y en las tiendas WhatsShop…</p>}
            {directoryLookupStatus === 'store_found' && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Tienda WhatsShop encontrada. Se cargaron automáticamente sus datos; al crear el Directorio, la ficha quedará vinculada a esta tienda sin duplicarla.</p>}
            {directoryLookupStatus === 'found' && <p role="status" className="text-xs font-semibold text-emerald-700">Datos cargados desde el Directorio. Al crear la tienda quedará vinculada a esa afiliación. Si necesitas corregirlos, edita primero el registro del Directorio.</p>}
            {directoryMatch && directoryMatch.membership_status === 'active' && (!directoryMatch.membership_expires_at || new Date(directoryMatch.membership_expires_at).getTime() > Date.now()) && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">Directorio activo. No necesitas volver a pagar ni adjuntar otro comprobante del Directorio; solo se solicitará el pago del plan de la tienda.</p>}
            {directoryMatch && (directoryMatch.membership_status !== 'active' || (directoryMatch.membership_expires_at && new Date(directoryMatch.membership_expires_at).getTime() <= Date.now())) && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">Directorio no activo ({directoryMatch.membership_status}). Selecciona el método de pago del Directorio y adjunta su comprobante; este pago se registrará por separado del plan de la tienda.</p>}
            {directoryLookupStatus === 'linked' && <p role="status" className="text-xs font-semibold text-emerald-700">Este comercio ya tiene una tienda WhatsShop vinculada. No se creará otra.</p>}
            {directoryLookupStatus === 'not_found' && <p role="status" className="text-xs text-amber-700">No encontramos una ficha del Directorio ni una tienda WhatsShop para ese correo. Puedes registrar el comercio manualmente.</p>}
            {directoryLookupStatus === 'multiple' && <p role="alert" className="text-xs font-semibold text-red-700">Hay varios comercios del Directorio con ese correo. No se creará una tienda para evitar vincular el comercio equivocado.</p>}
            <label className="block text-xs font-semibold">Plan de WhatsShop
              <select value={selectedPlanId} onChange={e => setSelectedPlanId(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                {subscriptionPlans.map(plan => <option key={plan.id} value={plan.id}>{plan.label} · {Number(plan.priceUsd).toFixed(2)} USD / mes</option>)}
              </select>
            </label>
            <p className="rounded-lg bg-white p-3 text-xs">Precio mensual: <b>{Number(subscriptionPlans.find(plan => plan.id === selectedPlanId)?.priceUsd || 0).toFixed(2)} USD</b></p>
            {directoryMatch && (directoryMatch.membership_status !== 'active' || (directoryMatch.membership_expires_at && new Date(directoryMatch.membership_expires_at).getTime() <= Date.now())) && <div className="space-y-2 rounded-lg border border-amber-200 bg-white p-3">
              <label className="block text-xs font-semibold">Método de pago del Directorio · C$100
                <select value={directoryPaymentMethodId} onChange={e => { setDirectoryPaymentMethodId(e.target.value); setDirectoryReceiptPath(''); }} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                  <option value="promoter-cash">Efectivo recibido por el promotor · C$100</option>
                  {paymentMethods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
                </select>
              </label>
              {directoryPaymentMethodId !== 'promoter-cash' && <><p className="text-[11px] text-[#697669]">{paymentMethods.find(method => method.id === directoryPaymentMethodId)?.details} · {paymentMethods.find(method => method.id === directoryPaymentMethodId)?.instructions}</p><label className="block text-xs font-semibold">Comprobante del Directorio *<input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingReceipt || creatingStore} onChange={e => { void uploadPaymentReceipt(e.target.files?.[0], 'directory'); e.target.value = ''; }} className="mt-2 block w-full rounded-xl border px-3 py-2 text-sm" /></label>{directoryReceiptPath && <p className="text-[11px] font-semibold text-emerald-700">Comprobante del Directorio adjunto.</p>}</>}
              <label className="block text-xs font-semibold">Referencia del Directorio (opcional)<input value={directoryReferenceNumber} onChange={e => setDirectoryReferenceNumber(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal" /></label>
            </div>}
            <label className="block text-xs font-semibold">Método de pago de la tienda
              <select value={storePaymentMethodId} onChange={e => setStorePaymentMethodId(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal">
                {paymentMethods.map(method => <option key={method.id} value={method.id}>{method.name}</option>)}
              </select>
            </label>
            <p className="text-[11px] text-[#697669]">{paymentMethods.find(method => method.id === storePaymentMethodId)?.details} · {paymentMethods.find(method => method.id === storePaymentMethodId)?.instructions} {paymentMethods.find(method => method.id === storePaymentMethodId)?.walletAddress && <span className="block break-all">Billetera: {paymentMethods.find(method => method.id === storePaymentMethodId)?.walletAddress} · {paymentMethods.find(method => method.id === storePaymentMethodId)?.cryptoNetwork} · {paymentMethods.find(method => method.id === storePaymentMethodId)?.cryptoCurrency}</span>}</p>
            <label className="block text-xs font-semibold">Banner de la tienda obligatorio *
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingBanner || creatingStore} onChange={e => { void uploadBanner(e.target.files?.[0]); e.target.value = ''; }} className="mt-2 block w-full cursor-pointer rounded-xl border border-[#1B5E3A]/30 bg-white px-3 py-2 text-sm font-semibold text-[#1B5E3A]" />
            </label>
            {uploadingBanner ? <p className="text-[11px] text-[#697669]">Subiendo banner…</p> : bannerUrl ? <img src={bannerUrl} alt="Vista previa del banner de la tienda" className="h-28 w-full rounded-lg border object-cover" /> : <p className="text-[11px] text-amber-700">Falta adjuntar el banner de la tienda.</p>}
            <label className="block text-xs font-semibold">Comprobante de pago de la tienda obligatorio *
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingReceipt || creatingStore} onChange={e => { void uploadPaymentReceipt(e.target.files?.[0], 'store'); e.target.value = ''; }} className="mt-2 block w-full cursor-pointer rounded-xl border border-[#1B5E3A]/30 bg-white px-3 py-2 text-sm font-semibold text-[#1B5E3A] shadow-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-[#1B5E3A] file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white hover:file:bg-[#164B30] disabled:cursor-not-allowed disabled:opacity-60" />
            </label>
            {uploadingReceipt ? <p className="text-[11px] text-[#697669]">Subiendo comprobante privado…</p> : storeReceiptPath ? <p className="text-[11px] font-semibold text-emerald-700">Comprobante de tienda adjunto.</p> : <p className="text-[11px] text-amber-700">Adjunta el comprobante antes de enviar.</p>}
            <label className="block text-xs font-semibold">Número de referencia (opcional)
              <input value={storeReferenceNumber} onChange={e => setStoreReferenceNumber(e.target.value)} maxLength={120} className="mt-1 w-full rounded-lg border bg-white px-3 py-2.5 text-sm font-normal" />
            </label>
            <button type="button" onClick={() => void createStoreForOwner()} aria-busy={creatingStore} disabled={creatingStore || uploading || uploadingReceipt || uploadingBanner} className="min-h-11 w-full rounded-lg bg-[#174B32] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
              {creatingStore ? 'Creando tienda…' : 'Crear tienda'}
            </button>
          </div>
          <button type="submit" aria-busy={saving} disabled={saving || uploading || uploadingReceipt || creatingStore} className="min-h-11 w-full rounded-lg bg-[#1B5E3A] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            {saving ? 'Creando directorio…' : storeMatch ? 'Crear Directorio y vincular tienda' : 'Crear directorio'}
          </button>
          <p className="text-[11px] leading-5 text-[#788578]">El registro no publica el comercio automáticamente. La administración revisa los datos, pagos y membresía antes de activar su ficha pública.</p>
        </form>

        <section className="space-y-3 rounded-2xl border border-[#E3EAE1] bg-white p-4 sm:p-6">
          <h2 className="text-base font-bold">Mis comercios registrados</h2>
          {loading ? <p className="text-sm text-[#697669]">Cargando registros…</p>
            : !submissions.length ? <p className="text-sm text-[#697669]">Todavía no has registrado comercios.</p>
            : submissions.map(item => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-0">
              <div><p className="text-sm font-semibold">{item.business_name}</p><p className="text-xs text-[#697669]">{item.city} · {new Date(item.created_at).toLocaleDateString()}</p></div>
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-[#F5F8F3] px-3 py-1 text-xs font-semibold">{item.is_published ? 'Publicado' : item.membership_status === 'pending' ? 'Pendiente de revisión' : item.membership_status}</span>{(item.whatsapp_number || item.phone) && <a href={`https://wa.me/${(item.whatsapp_number || item.phone).replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-[#1B5E3A]/20 px-3 py-2 text-xs font-semibold text-[#1B5E3A]"><MessageCircle className="h-3.5 w-3.5"/>WhatsApp</a>}<button type="button" onClick={() => inviteToCreateStore(item)} className="rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs font-semibold text-white">Invitar a crear tienda WhatsShop</button></div>
            </article>)}
        </section>
        <p className="text-center text-[11px] text-[#899389]">Área privada para promotores autorizados por WhatsShop.</p>
      </div>
    </main>
  );
}

