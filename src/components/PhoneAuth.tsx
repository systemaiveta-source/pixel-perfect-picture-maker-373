import { useState } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, MessageCircle, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PhoneAuthProps { onSuccess: () => void; onCancel: () => void; }

const COUNTRY_CODES = [
  { code: '+505', label: 'Nicaragua (+505)' }, { code: '+506', label: 'Costa Rica (+506)' },
  { code: '+503', label: 'El Salvador (+503)' }, { code: '+504', label: 'Honduras (+504)' },
  { code: '+502', label: 'Guatemala (+502)' }, { code: '+507', label: 'Panamá (+507)' },
  { code: '+52', label: 'México (+52)' }, { code: '+1', label: 'EE. UU. / Canadá (+1)' },
  { code: '+57', label: 'Colombia (+57)' }, { code: '+51', label: 'Perú (+51)' },
  { code: '+56', label: 'Chile (+56)' }, { code: '+54', label: 'Argentina (+54)' },
  { code: '+34', label: 'España (+34)' },
];

export function PhoneAuth({ onSuccess, onCancel }: PhoneAuthProps) {
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
  const [countryCode, setCountryCode] = useState('+505');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [whatsappUrl, setWhatsappUrl] = useState('');
  const [requested, setRequested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fullPhone = countryCode + phone.replace(/\D/g, '');

  const requestCode = async () => {
    setError(null);
    if (phone.replace(/\D/g, '').length < 6) { setError('Ingresa un número de WhatsApp válido.'); return; }
    setBusy(true);
    try {
      const { data, error: requestError } = await supabase.functions.invoke('phone-otp', {
        body: { action: 'request', purpose: mode, phone: fullPhone },
      });
      if (requestError) throw new Error(requestError.message || 'No se pudo generar el código.');
      if (!data?.whatsappUrl) throw new Error(data?.error || 'No se pudo preparar el mensaje de WhatsApp.');
      setWhatsappUrl(data.whatsappUrl);
      setRequested(true);
      setCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar el código.');
    } finally { setBusy(false); }
  };

  const verifyCode = async () => {
    setError(null);
    if (!/^\d{6}$/.test(code.trim())) { setError('El código debe contener seis dígitos.'); return; }
    setBusy(true);
    try {
      const { data, error: verifyError } = await supabase.functions.invoke('phone-otp', {
        body: { action: 'verify', purpose: mode, phone: fullPhone, code: code.trim() },
      });
      if (verifyError) throw new Error(verifyError.message || 'No se pudo verificar el código.');
      if (!data?.access_token || !data?.refresh_token) throw new Error(data?.error || 'La verificación no devolvió una sesión segura. Solicita otro código.');
      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token, refresh_token: data.refresh_token,
      });
      if (sessionError) throw sessionError;
      await onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
    } finally { setBusy(false); }
  };

  const changeMode = (next: 'signup' | 'login') => {
    setMode(next); setRequested(false); setWhatsappUrl(''); setCode(''); setError(null);
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57] hover:text-[#171716]">
          <ArrowLeft className="w-4 h-4" /> Volver
        </button>
        <div className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><MessageCircle className="w-6 h-6 text-[#1B5E3A]" /></div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">{mode === 'signup' ? 'Crear cuenta con WhatsApp' : 'Entrar con WhatsApp'}</h1>
          <p className="text-sm text-[#5C5B57] leading-relaxed">{mode === 'signup' ? 'Regístrate con tu número. No necesitas correo ni contraseña.' : 'Escribe el número asociado a tu cuenta para recibir un nuevo código.'}</p>
        </div>
        <div className="grid grid-cols-2 rounded-lg bg-[#FAF9F6] p-1 gap-1">
          <button type="button" onClick={() => changeMode('signup')} className={\`min-h-10 rounded-md text-xs font-medium \${mode === 'signup' ? 'bg-white shadow-sm text-[#1B5E3A]' : 'text-[#5C5B57]'}\`}>Crear cuenta</button>
          <button type="button" onClick={() => changeMode('login')} className={\`min-h-10 rounded-md text-xs font-medium \${mode === 'login' ? 'bg-white shadow-sm text-[#1B5E3A]' : 'text-[#5C5B57]'}\`}>Iniciar sesión</button>
        </div>
        {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        <div className="space-y-3">
          <label className="block text-xs font-medium text-[#5C5B57]">Número de WhatsApp</label>
          <div className="grid grid-cols-[minmax(130px,0.9fr)_1.1fr] gap-2">
            <select value={countryCode} onChange={(e) => setCountryCode(e.target.value)} disabled={busy || requested} className="min-h-11 px-2 rounded-lg border border-black/15 bg-white text-xs">
              {COUNTRY_CODES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
            </select>
            <input type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d\s-]/g, ''))} disabled={busy || requested} placeholder="Tu número" className="min-h-11 min-w-0 px-3 rounded-lg border border-black/15 text-sm" />
          </div>
        </div>
        {!requested ? (
          <button type="button" onClick={requestCode} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />} Generar código único
          </button>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-[#1B5E3A]/20 bg-[#1B5E3A]/5 p-4 space-y-2">
              <p className="text-sm font-semibold text-[#1B5E3A]">Código preparado</p>
              <p className="text-xs leading-relaxed text-[#5C5B57]">Abre WhatsApp, envía el mensaje preparado a tu propio número y vuelve aquí. El código de seis dígitos aparecerá en el mensaje que enviaste. Vence en cinco minutos.</p>
              <a href={whatsappUrl} target="_blank" rel="noreferrer" className="w-full min-h-11 rounded-lg bg-[#1B5E3A] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"><MessageCircle className="w-4 h-4" /> Abrir WhatsApp y enviarme el código</a>
            </div>
            <label className="block text-xs font-medium text-[#5C5B57]">Código de seis dígitos</label>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} disabled={busy} placeholder="000000" className="w-full min-h-12 px-4 rounded-lg border border-black/15 text-center text-xl tracking-[0.35em] font-semibold" />
            <button type="button" onClick={verifyCode} disabled={busy || code.length !== 6} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Verificar e ingresar
            </button>
            <button type="button" onClick={() => { setRequested(false); setWhatsappUrl(''); setCode(''); }} disabled={busy} className="w-full text-xs text-[#5C5B57] underline underline-offset-2">Cambiar número o solicitar otro código</button>
          </div>
        )}
        <div className="pt-4 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]">
          <ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" />
          <span>El código es de un solo uso, vence en cinco minutos y tiene un límite de intentos. No utilizamos WhatsApp Business API ni enviamos SMS.</span>
        </div>
      </section>
    </main>
  );
}
