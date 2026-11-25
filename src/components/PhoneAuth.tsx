import { useState } from 'react';
import { ArrowLeft, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PhoneAuthProps { onSuccess: () => void; onCancel: () => void; onDeviceLink: () => void; }

export function PhoneAuth({ onSuccess, onCancel, onDeviceLink }: PhoneAuthProps) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendCode = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const currentUser = sessionData.session?.user;
      if (currentUser?.is_anonymous) {
        const { error: authError } = await supabase.auth.updateUser({ email: normalizedEmail });
        if (authError) throw authError;
      } else {
        const { error: authError } = await supabase.auth.signInWithOtp({
          email: normalizedEmail,
          options: { shouldCreateUser: true },
        });
        if (authError) throw authError;
      }
      setEmail(normalizedEmail);
      setStep('code');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el código. Intenta nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    const token = code.replace(/\D/g, '');
    setError(null);
    if (token.length !== 6) {
      setError('Ingresa el código de 6 dígitos que recibiste por correo.');
      return;
    }
    setBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const isLinkingAnonymous = Boolean(sessionData.session?.user?.is_anonymous);
      const { error: verifyError } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token,
        type: isLinkingAnonymous ? 'email_change' : 'email',
      });
      if (verifyError) throw verifyError;
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'El código no es válido o ha expirado.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]"><ArrowLeft className="w-4 h-4" /> Volver</button>
        <div className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><Mail className="w-6 h-6 text-[#1B5E3A]" /></div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">{step === 'email' ? 'Accede o crea tu cuenta' : 'Verifica tu correo'}</h1>
          <p className="text-sm text-[#5C5B57] leading-relaxed">{step === 'email' ? 'Escribe tu correo. Te enviaremos un código para entrar, registrarte o vincularlo a tu cuenta actual.' : `Enviamos un código de 6 dígitos a ${email}. Escríbelo para continuar.`}</p>
        </div>
        {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {step === 'email' ? (
          <div className="space-y-2">
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#5C5B57]">Correo electrónico</label>
            <input id="auth-email" type="email" inputMode="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} onKeyDown={(e) => { if (e.key === 'Enter') void sendCode(); }} placeholder="tu@correo.com" className="w-full min-h-12 min-w-0 px-3 rounded-lg border border-black/15 text-sm" />
            <button type="button" onClick={sendCode} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Enviar código</button>
          </div>
        ) : (
          <div className="space-y-3">
            <label htmlFor="auth-code" className="block text-xs font-medium text-[#5C5B57]">Código de 6 dígitos</label>
            <input id="auth-code" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} disabled={busy} onKeyDown={(e) => { if (e.key === 'Enter') void verifyCode(); }} placeholder="000000" className="w-full min-h-14 px-3 rounded-lg border border-black/15 text-center text-2xl tracking-[0.35em] font-semibold tabular-nums" />
            <button type="button" onClick={verifyCode} disabled={busy || code.length !== 6} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Verificar y entrar</button>
            <button type="button" onClick={() => { setStep('email'); setCode(''); setError(null); }} disabled={busy} className="w-full min-h-10 text-xs text-[#1B5E3A] underline">Cambiar correo</button>
            <button type="button" onClick={sendCode} disabled={busy} className="w-full min-h-10 text-xs text-[#5C5B57]">Enviar otro código</button>
          </div>
        )}
        <button type="button" onClick={onDeviceLink} className="w-full min-h-11 rounded-lg border border-[#1B5E3A]/30 text-[#1B5E3A] text-sm font-semibold">Ya tengo una sesión · Vincular dispositivo con QR</button>
        <div className="pt-4 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]"><ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" /><span>Tu correo será tu acceso seguro. Si ya tienes una tienda abierta en este dispositivo, vincularemos el correo a esa misma cuenta para conservarla. WhatsApp será solo el contacto de tu tienda.</span></div>
      </section>
    </main>
  );
}
