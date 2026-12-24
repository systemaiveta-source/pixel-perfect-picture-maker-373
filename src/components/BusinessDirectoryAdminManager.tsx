import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Store, Upload } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { STORE_CATEGORIES } from '../data/storeCategories';

type DirectoryPaymentHistory = {
  id: string;
  directory_entry_id: string;
  plan: string;
  duration_months: number;
  amount_usd: number;
  amount_nio: number | null;
  exchange_rate_nio_per_usd: number | null;
  payment_method: string;
  reference_number: string;
  receipt_image_url: string;
  status: string;
  admin_note: string;
  reviewed_at: string | null;
  created_at: string;
};

type DirectoryEntry = {
  id: string;
  store_id: string | null;
  business_name: string;
  slug: string;
  category: string;
  description: string;
  logo_url: string;
  phone: string;
  whatsapp_number: string;
  owner_contact_name: string;
  owner_email: string;
  address: string;
  city: string;
  region: string;
  country_code: string;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string;
  registration_source: 'admin_visit' | 'whatsapp_location' | 'manual_address';
  membership_status: 'pending' | 'active' | 'expired' | 'suspended';
  membership_plan: 'monthly' | 'annual';
  membership_started_at: string | null;
  membership_expires_at: string | null;
  last_payment_amount_usd: number | null;
  last_payment_amount_nio?: number | null;
  is_published: boolean;
  created_at: string;
};

const EMPTY_FORM = {
  store_id: '', business_name: '', slug: '', category: 'otros', description: '', logo_url: '',
  phone: '', whatsapp_number: '', owner_contact_name: '', owner_email: '', address: '', city: '',
  region: '', country_code: '+505', latitude: '', longitude: '', google_maps_url: '',
  registration_source: 'admin_visit' as DirectoryEntry['registration_source'],
  membership_plan: 'monthly' as DirectoryEntry['membership_plan'],
  membership_status: 'pending' as DirectoryEntry['membership_status'],
  membership_expires_at: '', is_published: false,
};

const categories = STORE_CATEGORIES.map((category) => category.id);

function membershipExpiryFrom(start: Date): string {
  const date = new Date(start);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + 1);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return date.toISOString();
}

function daysUntilExpiry(expiresAt: string | null, now: number): number | null {
  if (!expiresAt) return null;
  return Math.ceil((new Date(expiresAt).getTime() - now) / 86400000);
}

function parseCoordinates(value: string): { latitude: string; longitude: string } | null {
  const patterns = [
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (match) return { latitude: match[1], longitude: match[2] };
  }
  return null;
}

export function BusinessDirectoryAdminManager() {
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<DirectoryPaymentHistory[]>([]);
  const [existingStores, setExistingStores] = useState<Array<{id:string;store_name:string;slug:string;store_category:string;tagline:string;logo_url:string;whatsapp_number:string;store_address:string;city:string;region:string;store_country_code:string;latitude:number|null;longitude:number|null}>>([]);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const load = async () => {
    setLoading(true);
    const [{ data, error }, { data: stores, error: storesError }, { data: payments, error: paymentsError }] = await Promise.all([
      supabase.from('business_directory_entries').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('stores').select('id,store_name,slug,store_category,tagline,logo_url,whatsapp_number,store_address,city,region,store_country_code,latitude,longitude').eq('is_business_branch', false).order('store_name').limit(1000),
      supabase.from('business_directory_payment_requests').select('id,directory_entry_id,plan,duration_months,amount_usd,amount_nio,exchange_rate_nio_per_usd,payment_method,reference_number,receipt_image_url,status,admin_note,reviewed_at,created_at').order('created_at', { ascending: false }).limit(2000),
    ]);
    if (error) setFeedback(error.message);
    else setEntries((data || []) as DirectoryEntry[]);
    if (storesError) setFeedback(storesError.message);
    else setExistingStores((stores || []) as typeof existingStores);
    if (paymentsError) setFeedback(paymentsError.message);
    else setPaymentHistory((payments || []) as DirectoryPaymentHistory[]);
    setLoading(false);
  };

  useEffect(() => {
    void load();
    const channel = supabase
      .channel('admin-business-directory-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_directory_entries' }, () => { void load(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return q ? entries.filter((entry) =>
      [entry.business_name, existingStores.find(store => store.id === entry.store_id)?.store_name, entry.owner_email, entry.category, entry.city, entry.address].some((value) => String(value || '').toLocaleLowerCase().includes(q))
    ) : entries;
  }, [entries, search, existingStores]);

  const setField = (key: keyof typeof EMPTY_FORM, value: string | boolean) =>
    setForm((current) => ({ ...current, [key]: value }));

  const openPaymentReceipt = async (path: string) => {
    const { data, error } = await supabase.storage.from('promoter-store-payment-proofs').createSignedUrl(path, 300);
    if (error || !data?.signedUrl) {
      setFeedback(error?.message || 'No se pudo abrir el comprobante.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const reset = () => { setEditingId(null); setForm({ ...EMPTY_FORM }); };

  const edit = (entry: DirectoryEntry) => {
    setEditingId(entry.id);
    setForm({
      store_id: entry.store_id || '', business_name: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.store_name || '') : entry.business_name, slug: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.slug || entry.slug) : entry.slug, category: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.store_category || 'tienda') : entry.category,
      description: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.tagline || '') : entry.description, logo_url: entry.logo_url || (entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.logo_url || '') : ''), phone: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.whatsapp_number || '') : entry.phone,
      whatsapp_number: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.whatsapp_number || '') : entry.whatsapp_number, owner_contact_name: entry.owner_contact_name, owner_email: entry.owner_email || '',
      address: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.store_address || '') : entry.address, city: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.city || '') : entry.city, region: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.region || '') : entry.region, country_code: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.store_country_code || '+505') : entry.country_code,
      latitude: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.latitude == null ? '' : String(existingStores.find(store => store.id === entry.store_id)?.latitude)) : (entry.latitude == null ? '' : String(entry.latitude)),
      longitude: entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.longitude == null ? '' : String(existingStores.find(store => store.id === entry.store_id)?.longitude)) : (entry.longitude == null ? '' : String(entry.longitude)),
      google_maps_url: entry.google_maps_url, registration_source: entry.registration_source,
      membership_plan: entry.membership_plan, membership_status: entry.membership_status,
      membership_expires_at: entry.membership_expires_at ? entry.membership_expires_at.slice(0, 10) : '',
      is_published: entry.is_published,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleMapUrl = (value: string) => {
    setField('google_maps_url', value);
    const coords = parseCoordinates(value);
    if (coords) {
      setField('latitude', coords.latitude);
      setField('longitude', coords.longitude);
    }
  };

  const captureBusinessGps = () => {
    if (!navigator.geolocation) { setFeedback('Este dispositivo no permite capturar GPS.'); return; }
    setFeedback('Obteniendo ubicación GPS del establecimiento…');
    navigator.geolocation.getCurrentPosition((position) => {
      setField('latitude', String(position.coords.latitude));
      setField('longitude', String(position.coords.longitude));
      setFeedback('Ubicación GPS capturada. Verifica que estés físicamente en el establecimiento.');
    }, (error) => {
      setFeedback(error.code === error.PERMISSION_DENIED ? 'No se concedió permiso de ubicación.' : 'No se pudo obtener la ubicación GPS. Puedes pegar el enlace de Google Maps o escribir las coordenadas.');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  };

  const handleLogo = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setFeedback('El logotipo debe ser JPG, PNG o WEBP y pesar máximo 5 MB.');
      return;
    }
    setUploading(true);
    try {
      const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const path = `business-directory/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from('business-directory-logos').upload(path, file, { upsert: false, contentType: file.type });
      if (error) throw error;
      const { data } = supabase.storage.from('business-directory-logos').getPublicUrl(path);
      setField('logo_url', data.publicUrl);
      setFeedback('Logotipo cargado correctamente.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo cargar el logotipo.');
    } finally { setUploading(false); }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.store_id && (form.business_name.trim().length < 2 || !form.address.trim() || !form.city.trim())) {
      setFeedback('Completa el nombre comercial, dirección y ciudad.');
      return;
    }
    const latitude = form.latitude.trim() ? Number(form.latitude) : null;
    const longitude = form.longitude.trim() ? Number(form.longitude) : null;
    if ((latitude === null) !== (longitude === null) ||
      (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
      setFeedback('La latitud y longitud deben ser válidas y completarse juntas.');
      return;
    }
    const slug = (form.slug.trim() || form.business_name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).slice(0, 90);
    if (!slug) { setFeedback('Escribe un identificador válido para el comercio.'); return; }
    const existingEntry = editingId ? entries.find(entry => entry.id === editingId) : undefined;
    const startedAt = existingEntry?.membership_started_at
      || (form.membership_status === 'active' ? new Date().toISOString() : null);
    const expiresAt = form.membership_expires_at
      ? new Date(form.membership_expires_at + 'T23:59:59').toISOString()
      : existingEntry?.membership_expires_at
        || (form.membership_status === 'active' ? membershipExpiryFrom(new Date()) : null);
    // Persist the edited profile on the Directory record for both standalone
    // businesses and stores linked to WhatsShop. Emptying these fields for linked
    // stores caused edits (including the uploaded logo URL) to be discarded.
    const payload = {
      store_id: form.store_id || null,
      business_name: form.business_name.trim(),
      slug: form.store_id ? (existingEntry?.slug || ('store-' + form.store_id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 80))) : slug,
      category: form.category,
      description: form.description.trim(),
      logo_url: form.logo_url.trim(),
      phone: form.phone.trim(),
      whatsapp_number: form.whatsapp_number.trim(),
      owner_contact_name: form.owner_contact_name.trim(),
      owner_email: form.owner_email.trim().toLowerCase(),
      address: form.address.trim(),
      city: form.city.trim(),
      region: form.region.trim(),
      country_code: form.country_code.trim() || '+505',
      latitude, longitude,
      google_maps_url: form.google_maps_url.trim(),
      registration_source: form.registration_source,
      membership_plan: 'monthly',
      membership_status: form.membership_status,
      membership_expires_at: expiresAt,
      membership_started_at: startedAt,
      last_payment_amount_usd: existingEntry?.last_payment_amount_usd ?? null,
      last_payment_amount_nio: existingEntry?.last_payment_amount_nio ?? null,
      is_published: Boolean(form.is_published && form.membership_status === 'active'),
    };
    const linkedStorePayload = form.store_id ? {
      store_name: form.business_name.trim(),
      store_category: form.category,
      tagline: form.description.trim(),
      logo_url: form.logo_url.trim(),
      whatsapp_number: form.whatsapp_number.trim() || form.phone.trim(),
      store_address: form.address.trim(),
      city: form.city.trim(),
      region: form.region.trim(),
      store_country_code: form.country_code.trim() || '+505',
      latitude, longitude,
    } : null;
    setSaving(true);
    setFeedback('');
    try {
      if (editingId && linkedStorePayload && form.store_id) {
        const { data: storeUpdated, error: storeError } = await supabase
          .from('stores')
          .update(linkedStorePayload)
          .eq('id', form.store_id)
          .select('id')
          .maybeSingle();
        if (storeError) throw storeError;
        if (!storeUpdated) throw new Error('No se pudo actualizar la tienda vinculada. Verifica los permisos de administración.');
      }
      const query = supabase.from('business_directory_entries');
      const result = editingId
        ? await query.update(payload).eq('id', editingId).select('id').maybeSingle()
        : await query.insert(payload).select('id').single();
      if (result.error) throw result.error;
      if (editingId && !result.data) throw new Error('No se encontró la ficha del Directorio para guardar los cambios.');
      setFeedback(editingId ? 'Comercio actualizado correctamente.' : 'Comercio incorporado al directorio.');
      reset();
      await load();
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'No se pudo guardar el comercio.');
    } finally { setSaving(false); }
  };

  const setMembership = async (entry: DirectoryEntry, status: DirectoryEntry['membership_status']) => {
    if (status === 'active') {
      const { error } = await supabase.rpc('admin_record_business_directory_payment', { p_entry_id: entry.id });
      if (error) { setFeedback(error.message); return; }
    } else {
      const { error } = await supabase.from('business_directory_entries').update({ membership_status: status, is_published: false }).eq('id', entry.id);
      if (error) { setFeedback(error.message); return; }
    }
    setFeedback(status === 'active' ? `Pago mensual de C$100 (US$2.70) registrado para ${entry.business_name}.` : `Membresía de ${entry.business_name}: ${status}.`);
    await load();
  };

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-black/10 bg-white p-5 space-y-2">
        <div className="flex items-center gap-2"><Store className="h-5 w-5 text-[#1B5E3A]" /><h2 className="text-base font-semibold">Directorio nacional de comercios</h2></div>
        <p className="text-xs text-[#5C5B57]">Administra comercios independientes y afiliaciones adicionales de tiendas WhatsShop. Los comercios que también tienen tienda deben mantener ambas membresías por separado; pagar WhatsShop no activa el Directorio.</p>
        <div className="flex flex-wrap gap-3 text-xs"><span className="rounded-lg bg-[#F5F4F0] px-3 py-2">Membresía mensual: <b>C$100 (US$2.70) por comercio</b></span><span className="rounded-lg bg-[#F5F4F0] px-3 py-2">Aviso administrativo: <b>7 días antes</b></span></div>
        <div className="rounded-lg border border-[#E8D8A7] bg-[#FFF9E9] px-3 py-2 text-xs text-[#725719]">{entries.filter(entry => { const d = daysUntilExpiry(entry.membership_expires_at, now); return entry.membership_status === 'active' && d !== null && d >= 0 && d <= 7; }).length} membresías por vencer en los próximos 7 días · {entries.filter(entry => { const d = daysUntilExpiry(entry.membership_expires_at, now); return entry.membership_status === 'active' && d !== null && d < 0; }).length} vencidas sin renovación.</div>
      </div>

      <form onSubmit={save} className="rounded-xl border border-black/10 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">{editingId ? 'Editar comercio' : 'Incorporar comercio al directorio'}</h3>{editingId && <button type="button" onClick={reset} className="text-xs underline">Cancelar edición</button>}</div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-xs space-y-1 md:col-span-2">Vincular tienda WhatsShop (opcional)<select value={form.store_id} onChange={e => { const id=e.target.value; setField('store_id',id); const store=existingStores.find(item=>item.id===id); if(store) setForm(current=>({...current,store_id:id,business_name:store.store_name,slug:store.slug,category:store.store_category||'tienda',description:store.tagline||'',logo_url:store.logo_url||'',phone:store.whatsapp_number||'',whatsapp_number:store.whatsapp_number||'',address:store.store_address||'',city:store.city||'',region:store.region||'',country_code:store.store_country_code||'+505',latitude:store.latitude==null?'':String(store.latitude),longitude:store.longitude==null?'':String(store.longitude)})); }} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="">Comercio independiente (sin tienda)</option>{existingStores.map(store=><option key={store.id} value={store.id}>{store.store_name} · {store.slug}</option>)}</select><span className="text-[11px] text-[#5C5B57]">Vincular una tienda no la publica automáticamente. Requiere una membresía independiente y activa del Directorio; el plan de WhatsShop se cobra por separado.</span></label>
          <label className="text-xs space-y-1">Nombre comercial<input required value={form.business_name} onChange={e => setField('business_name',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Identificador / slug<input value={form.slug} onChange={e => setField('slug',e.target.value)} placeholder="Se genera desde el nombre" className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Categoría<select value={form.category} onChange={e => setField('category',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm">{categories.map(c=><option key={c} value={c}>{STORE_CATEGORIES.find(item => item.id === c)?.label || c}</option>)}</select></label>
          <label className="text-xs space-y-1">Teléfono<input value={form.phone} onChange={e => setField('phone',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">WhatsApp<input value={form.whatsapp_number} onChange={e => setField('whatsapp_number',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Contacto del comercio<input value={form.owner_contact_name} onChange={e => setField('owner_contact_name',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Correo electrónico del propietario<input type="email" value={form.owner_email} onChange={e => setField('owner_email',e.target.value)} placeholder="propietario@correo.com" className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1 md:col-span-2">Dirección exacta<input required value={form.address} onChange={e => setField('address',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Ciudad<input required value={form.city} onChange={e => setField('city',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Departamento / región<input value={form.region} onChange={e => setField('region',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Código país<input value={form.country_code} onChange={e => setField('country_code',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Enlace de Google Maps<input value={form.google_maps_url} onChange={e => handleMapUrl(e.target.value)} placeholder="https://maps.google.com/..." className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Latitud<input value={form.latitude} onChange={e => setField('latitude',e.target.value)} placeholder="12.1364" className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="text-xs space-y-1">Longitud<input value={form.longitude} onChange={e => setField('longitude',e.target.value)} placeholder="-86.2514" className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <div className="flex items-end"><button type="button" onClick={captureBusinessGps} className="min-h-10 rounded-lg border border-[#1B5E3A] px-3 py-2 text-xs font-semibold text-[#1B5E3A]">Capturar GPS del establecimiento</button></div>
          <label className="text-xs space-y-1 md:col-span-2">Descripción<textarea value={form.description} onChange={e => setField('description',e.target.value)} rows={2} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <div className="md:col-span-2 flex flex-wrap items-center gap-3">
            {form.logo_url && <img src={form.logo_url} alt="Logotipo" className="h-16 w-16 rounded-lg object-cover border" />}
            <label className="inline-flex items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-xs cursor-pointer"><Upload className="h-4 w-4" />{uploading ? 'Subiendo…' : 'Subir logotipo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading} onChange={e => void handleLogo(e.target.files?.[0])} /></label>
          </div>
          <label className="text-xs space-y-1">Origen del registro<select value={form.registration_source} onChange={e => setField('registration_source',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="admin_visit">Visita del representante</option><option value="whatsapp_location">Ubicación enviada por WhatsApp</option><option value="manual_address">Dirección proporcionada</option></select></label>
          <div className="rounded-lg bg-[#F5F4F0] px-3 py-2 text-xs">Membresía mensual: <b>C$100 (US$2.70)</b></div>
          <label className="text-xs space-y-1">Estado de membresía<select value={form.membership_status} onChange={e => setField('membership_status',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm"><option value="pending">Pendiente de pago</option><option value="active" disabled>Activa / pago confirmado</option><option value="suspended">Suspendida</option><option value="expired">Vencida</option></select></label>
          <label className="text-xs space-y-1">Vencimiento (opcional)<input type="date" value={form.membership_expires_at} onChange={e => setField('membership_expires_at',e.target.value)} className="w-full rounded-lg border border-black/15 px-3 py-2 text-sm" /></label>
          <label className="flex items-center gap-2 text-xs md:col-span-2"><input type="checkbox" checked={form.is_published} onChange={e => setField('is_published',e.target.checked)} />Publicar en el directorio (requiere membresía activa)</label>
        </div>
        <div className="flex flex-wrap gap-2"><button disabled={saving || uploading} className="min-h-10 rounded-lg bg-[#1B5E3A] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{saving ? 'Guardando…' : editingId ? 'Guardar cambios' : 'Registrar comercio'}</button><button type="button" onClick={() => void load()} className="min-h-10 rounded-lg border border-black/15 px-4 py-2 text-xs">Actualizar lista</button></div>
      </form>

      <div className="min-w-0 rounded-xl border border-black/10 bg-white p-3 sm:p-5 space-y-3">
        <div className="flex min-w-0 flex-col sm:flex-row sm:items-center justify-between gap-2"><h3 className="text-sm font-semibold">Comercios del directorio ({entries.length})</h3><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar comercio..." className="w-full min-w-0 sm:w-64 rounded-lg border border-black/15 px-3 py-2 text-xs" /></div>
        {feedback && <p role="status" className="rounded-lg bg-[#F5F4F0] p-3 text-xs">{feedback}</p>}
        {loading ? <p className="text-xs text-[#5C5B57]">Cargando comercios…</p> : visibleEntries.length === 0 ? <p className="text-xs text-[#5C5B57]">Todavía no hay comercios independientes registrados.</p> : (
          <div className="min-w-0 divide-y divide-black/10">{visibleEntries.map(entry => (
            <article key={entry.id} className="grid min-w-0 grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-3 border-b border-black/10 py-4 last:border-b-0">
              {(entry.logo_url || (entry.store_id ? existingStores.find(store => store.id === entry.store_id)?.logo_url : '')) ? <img src={entry.logo_url || (entry.store_id ? existingStores.find(store => store.id === entry.store_id)?.logo_url || '' : '')} alt={`Logo de ${entry.business_name || 'comercio'}`} className="h-12 w-12 min-w-0 rounded-lg bg-white object-contain p-0.5" /> : <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-[#F5F4F0]"><Store className="h-5 w-5" /></div>}
              <div className="min-w-0 space-y-1 break-words [overflow-wrap:anywhere]">
                <p className="text-sm font-semibold">{entry.store_id ? (existingStores.find(store => store.id === entry.store_id)?.store_name || 'Tienda WhatsShop vinculada') : entry.business_name}</p>
                <p className="text-xs text-[#5C5B57]">{entry.category} · {entry.city}{entry.region ? `, ${entry.region}` : ''}</p>
                <p className="text-[11px] leading-relaxed text-[#5C5B57]">C$100 (US$2.70) mensual · Registrado: {new Date(entry.created_at).toLocaleDateString('es-NI')} · Vence: {entry.membership_expires_at ? new Date(entry.membership_expires_at).toLocaleDateString('es-NI') : 'pendiente de activar'}</p>
                {(() => { const days = daysUntilExpiry(entry.membership_expires_at, now); return days === null ? <p className="text-[11px] text-[#5C5B57]">Sin período activo.</p> : days < 0 ? <p className="text-[11px] font-semibold text-red-700">Vencido hace {Math.abs(days)} día(s). No visible al público hasta renovar.</p> : days <= 7 ? <p className="text-[11px] font-semibold text-amber-700">Aviso: vence {days === 0 ? 'hoy' : `en ${days} día(s)`}. Contactar al comercio para solicitar C$100 (US$2.70).</p> : <p className="text-[11px] text-[#5C5B57]">Restan {days} día(s) para el vencimiento · {entry.membership_status}</p>; })()}
              </div>
              {paymentHistory.filter(payment => payment.directory_entry_id === entry.id).length > 0 && <details className="col-span-2 min-w-0 w-full rounded-lg border border-black/10 bg-[#FAFAF8] px-3 py-2">
                <summary className="cursor-pointer break-words text-[11px] font-semibold">Historial de pagos ({paymentHistory.filter(payment => payment.directory_entry_id === entry.id).length})</summary>
                <div className="mt-2 min-w-0 space-y-2">{paymentHistory.filter(payment => payment.directory_entry_id === entry.id).map(payment => <div key={payment.id} className="min-w-0 border-t border-black/10 pt-2 text-[11px] [overflow-wrap:anywhere]"><p className="font-semibold">{payment.amount_nio == null ? 'Importe histórico' : 'C$' + Number(payment.amount_nio).toFixed(2)} · US$${Number(payment.amount_usd).toFixed(2)} · {payment.status === 'approved' ? 'Confirmado' : payment.status}</p><p>{new Date(payment.reviewed_at || payment.created_at).toLocaleString('es-NI')} · {payment.payment_method === 'admin_confirmed' ? 'Confirmación administrativa' : payment.payment_method === 'promoter-cash' ? 'Efectivo recibido por promotor' : payment.payment_method}</p>{payment.exchange_rate_nio_per_usd != null && <p>Tasa aplicada: C$${Number(payment.exchange_rate_nio_per_usd).toFixed(2)} por US$1</p>}{payment.reference_number && <p>Referencia: {payment.reference_number}</p>}{payment.receipt_image_url && <button type="button" onClick={() => void openPaymentReceipt(payment.receipt_image_url)} className="font-semibold text-emerald-800 underline">Ver comprobante</button>}{payment.admin_note && <p>{payment.admin_note}</p>}</div>)}</div>
              </details>}
              <div className="col-span-2 grid min-w-0 grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:flex sm:flex-wrap">
                <button type="button" onClick={()=>edit(entry)} className="min-h-10 w-full min-w-0 whitespace-normal break-words rounded-lg border border-black/15 px-3 py-2 text-xs">Editar</button>
                <button type="button" onClick={()=>void setMembership(entry,'active')} className="min-h-10 w-full min-w-0 whitespace-normal break-words rounded-lg bg-[#1B5E3A] px-3 py-2 text-xs text-white">{entry.membership_status === 'active' ? 'Registrar renovación C$100' : 'Activar pago C$100'}</button>
                {entry.membership_status === 'active' && <button type="button" onClick={()=>void setMembership(entry,'suspended')} className="min-h-10 w-full min-w-0 whitespace-normal break-words rounded-lg border border-red-200 px-3 py-2 text-xs text-red-700">Suspender</button>}
              </div>
            </article>
          ))}</div>
        )}
      </div>
    </section>
  );
}
