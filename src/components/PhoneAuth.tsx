import { useState } from 'react';
import { ArrowLeft, Loader2, Mail, LockKeyhole, UserRound } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PhoneAuthProps {
  onSuccess: () => void;
  onCancel: () => void;
  onDeviceLink: () => void;
}

export function PhoneAuth({ onSuccess, onCancel, onDeviceLink }: PhoneAuthProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    setError(null);

    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }

    setBusy(true);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const currentUser = sessionData.session?.user;

      // When creating credentials from an anonymous store session, link them
      // to the same UID so the store, profile and history are preserved.
      if (currentUser?.is_anonymous && mode === 'signup') {
        const { error: linkError } = await supabase.auth.updateUser({
          email: normalizedEmail,
          password,
        });
        if (linkError) throw linkError;
        onSuccess();
        return;
      }

      if (mode === 'signup') {
        const { data, error: signupError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: { data: { full_name: normalizedEmail.split('@')[0] } },
        });
        if (signupError) throw signupError;
        if (!data.session) {
          throw new Error('Supabase todavía exige confirmar el correo. Hay que desactivar “Confirm email” en Auth para permitir el acceso directo.');
        }
        onSuccess();
        return;
      }

      const { error: signinError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signinError) throw signinError;
      onSuccess();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo completar el acceso.';
      if (/invalid login credentials/i.test(message)) {
        setError('Correo o contraseña incorrectos. Si aún no tienes cuenta, selecciona “Crear cuenta”.');
      } else if (/email not confirmed/i.test(message)) {
        setError('Esta cuenta todavía no está confirmada. El administrador debe habilitar el acceso sin verificación en Supabase.');
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]">
          <ArrowLeft className="w-4 h-4" /> Volver
        </button>
        <div className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center">
            <UserRound className="w-6 h-6 text-[#1B5E3A]" />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            {mode === 'signin' ? 'Iniciar sesión' : 'Crear cuenta'}
          </h1>
          <p className="text-sm text-[#5C5B57] leading-relaxed">
            Usa siempre el mismo correo y contraseña para volver a tu tienda y conservar tu historial. No necesitas códigos.
          </p>
        </div>

        {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

        <div className="space-y-3">
          <label htmlFor="auth-email" className="block text-xs font-medium text-[#5C5B57]">Correo electrónico</label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777]" />
            <input id="auth-email" type="email" inputMode="email" autoComplete="email" autoFocus value={email}
              onChange={(e) => setEmail(e.target.value)} disabled={busy} onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }}
              placeholder="tu@correo.com" className="w-full min-h-12 min-w-0 pl-10 pr-3 rounded-lg border border-black/15 text-sm" />
          </div>
          <label htmlFor="auth-password" className="block text-xs font-medium text-[#5C5B57]">Contraseña</label>
          <div className="relative">
            <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777]" />
            <input id="auth-password" type="password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy}
              onKeyDown={(e) => { if (e.key === 'Enter') void submit(); }} placeholder="Mínimo 8 caracteres"
              className="w-full min-h-12 min-w-0 pl-10 pr-3 rounded-lg border border-black/15 text-sm" />
          </div>
          <button type="button" onClick={submit} disabled={busy}
            className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'signin' ? <LockKeyhole className="w-4 h-4" /> : <UserRound className="w-4 h-4" />}
            {busy ? 'Procesando...' : mode === 'signin' ? 'Entrar' : 'Crear cuenta'}
          </button>
          <button type="button" disabled={busy} onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); }}
            className="w-full min-h-10 text-xs text-[#1B5E3A] underline">
            {mode === 'signin' ? '¿No tienes cuenta? Crear cuenta' : '¿Ya tienes cuenta? Iniciar sesión'}
          </button>
        </div>

        <button type="button" onClick={onDeviceLink} className="w-full min-h-11 rounded-lg border border-[#1B5E3A]/30 text-[#1B5E3A] text-sm font-semibold">
          Vincular dispositivo con QR
        </button>
        <div className="pt-4 border-t border-black/10 text-[11px] leading-relaxed text-[#5C5B57]">
          Tu correo identifica tu cuenta. Al volver a entrar, WhatsShop recupera tu perfil, tienda e historial existentes.
        </div>
      </section>
    </main>
  );
}
