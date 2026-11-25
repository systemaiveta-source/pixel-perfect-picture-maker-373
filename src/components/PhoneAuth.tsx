import { useState } from 'react';
import { ArrowLeft, Loader2, Mail, MessageCircle, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PhoneAuthProps { onSuccess: () => void; onCancel: () => void; onDeviceLink: () => void; }

const COUNTRY_CODES = [
  { code: '+505', label: 'Nicaragua (+505)' }, { code: '+506', label: 'Costa Rica (+506)' },
  { code: '+503', label: 'El Salvador (+503)' }, { code: '+504', label: 'Honduras (+504)' },
  { code: '+502', label: 'Guatemala (+502)' }, { code: '+507', label: 'Panamá (+507)' },
  { code: '+52', label: 'México (+52)' }, { code: '+1', label: 'EE. UU. / Canadá (+1)' },
  { code: '+57', label: 'Colombia (+57)' }, { code: '+51', label: 'Perú (+51)' },
  { code: '+56', label: 'Chile (+56)' }, { code: '+54', label: 'Argentina (+54)' },
  { code: '+34', label: 'España (+34)' },
];

export function PhoneAuth({ onSuccess, onCancel, onDeviceLink }: PhoneAuthProps) {
  const [countryCode, setCountryCode] = useState('+505');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fullPhone = countryCode + phone.replace(/\D/g, '');

  const continueWithEmail = async () => {
    setError(null);
    setEmailSent(false);
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(normalizedEmail)) {
      setError('Ingresa un correo electrónico válido.');
      return;
    }

    setBusy(true);
    try {
      const { error: emailError } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          emailRedirectTo: `${window.location.origin}/admin`,
          shouldCreateUser: false,
        },
      });
      if (emailError) throw emailError;
      setEmailSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el enlace de acceso.');
    } finally {
      setBusy(false);
    }
  };

  const continueWithPhone = async () => {
    setError(null);
    if (phone.replace(/\D/g, '').length < 6) {
      setError('Ingresa un número de WhatsApp válido.');
      return;
    }

    setBusy(true);
    try {
      const { error: authError } = await supabase.auth.signInAnonymously({
        options: { data: { phone_e164: fullPhone } },
      });
      if (authError) {
        if (/anonymous|disabled|not enabled/i.test(authError.message)) {
          throw new Error('El acceso temporal de Supabase aún no está habilitado. No se envió ningún código. Activa Anonymous Sign-Ins en Supabase Auth para continuar.');
        }
        throw authError;
      }
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo continuar. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57] hover:text-[#171716]">
          <ArrowLeft className="w-4 h-4" /> Volver
        </button>
        <div className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><MessageCircle className="w-6 h-6 text-[#1B5E3A]" /></div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Agrega tu número de WhatsApp</h1>
          <p className="text-sm text-[#5C5B57] leading-relaxed">Solo necesitamos el número donde recibirás los pedidos de tu tienda. Por ahora no enviamos códigos ni mensajes de verificación.</p>
        </div>
        {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        <div className="space-y-3 rounded-xl border border-[#1B5E3A]/20 bg-[#1B5E3A]/5 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Mail className="w-4 h-4 text-[#1B5E3A]" />
            Acceso del propietario por correo
          </div>
          <p className="text-xs leading-relaxed text-[#5C5B57]">
            Usa el correo confirmado del propietario. Te enviaremos un enlace de acceso de un solo uso.
          </p>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            placeholder="correo@ejemplo.com"
            className="w-full min-h-11 px-3 rounded-lg border border-black/15 text-sm"
          />
          <button
            type="button"
            onClick={continueWithEmail}
            disabled={busy || !email.trim()}
            className="w-full min-h-11 rounded-lg bg-[#171716] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
            Enviar enlace de acceso
          </button>
          {emailSent && (
            <p role="status" className="text-xs text-[#1B5E3A]">
              Si el correo está registrado, recibirás un enlace. Ábrelo desde este dispositivo para entrar al panel de superadministrador.
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#777]">
          <span className="h-px flex-1 bg-black/10" />
          <span>OTRAS OPCIONES</span>
          <span className="h-px flex-1 bg-black/10" />
        </div>
        <div className="space-y-3">
          <label className="block text-xs font-medium text-[#5C5B57]">Número de WhatsApp</label>
          <div className="grid grid-cols-[minmax(130px,0.9fr)_1.1fr] gap-2">
            <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} disabled={busy} className="min-h-11 px-2 rounded-lg border border-black/15 bg-white text-xs">
              {COUNTRY_CODES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
            <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, ''))} disabled={busy} placeholder="Tu número" className="min-h-11 min-w-0 px-3 rounded-lg border border-black/15 text-sm" />
          </div>
        </div>
        <button type="button" onClick={continueWithPhone} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />} Continuar
        </button>
        <button type="button" onClick={onDeviceLink} className="w-full min-h-11 rounded-lg border border-[#1B5E3A]/30 text-[#1B5E3A] text-sm font-semibold">Ya tengo una cuenta · Vincular dispositivo con QR</button>
        <div className="pt-4 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]">
          <ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" />
          <span>El número se guarda como dato de contacto y queda sin verificar. No se genera, envía ni solicita ningún código.</span>
        </div>
      </section>
    </main>
  );
}
