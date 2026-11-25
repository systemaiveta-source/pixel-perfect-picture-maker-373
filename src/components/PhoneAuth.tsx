import { useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';

interface PhoneAuthProps {
  onSuccess: () => void;
  onCancel: () => void;
  onDeviceLink?: () => void;
  mode?: 'auth' | 'reset';
}

export function PhoneAuth({ onSuccess, onCancel, mode = 'auth' }: PhoneAuthProps) {
  const [view, setView] = useState<'login' | 'register' | 'reset'>(mode === 'reset' ? 'reset' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const normalizedEmail = email.trim().toLowerCase();

  const submit = async () => {
    setError(null);
    setNotice(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    if (view !== 'reset' && password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (view === 'register' && password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      if (view === 'login') {
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (loginError) throw loginError;
        onSuccess();
        return;
      }

      if (view === 'register') {
        const { data: sessionData } = await supabase.auth.getSession();
        const currentUser = sessionData.session?.user;
        // No email redirect or OTP flow: signup returns a session when Supabase
        // has Confirm email disabled for this project.

        // Upgrade an existing anonymous store-owner session in place. This keeps
        // the same auth UID, stores, products, orders, and history.
        if (currentUser?.is_anonymous) {
          const { error: updateError } = await supabase.auth.updateUser({
            email: normalizedEmail,
            password,
          });
          if (updateError) throw updateError;
        } else {
          const { data, error: signupError } = await supabase.auth.signUp({
            email: normalizedEmail,
            password,
            options: { data: { full_name: normalizedEmail.split('@')[0] } },
          });
          if (signupError) throw signupError;

          if (!data.session) {
            throw new Error('Supabase todavía exige confirmar el correo. Desactiva “Confirm email” en Auth para permitir el acceso directo.');
          }
        }
        onSuccess();
        return;
      }

      if (view === 'reset') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          normalizedEmail,
          { redirectTo: new URL('/restablecer', window.location.origin).toString() }
        );
        if (resetError) throw resetError;
        setNotice(`Si existe una cuenta para ${normalizedEmail}, recibirás un enlace para crear una contraseña nueva.`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo completar la solicitud.';
      if (message.toLowerCase().includes('invalid login credentials')) {
        setError('Correo o contraseña incorrectos. Si esta cuenta se creó antes con código de correo, selecciona “Olvidé mi contraseña” para crear una contraseña.');
      } else if (message.toLowerCase().includes('email not confirmed')) {
        setError('El acceso directo aún está bloqueado por la configuración de Supabase. El administrador debe desactivar “Confirm email”.');
      } else if (message.toLowerCase().includes('email rate limit')) {
        setError('Supabase alcanzó el límite temporal de correos. No vuelvas a solicitarlo repetidamente; espera a que se restablezca el límite e inténtalo una vez.');
      } else {
        setError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const updatePassword = async () => {
    setError(null);
    setNotice(null);
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    } finally {
      setBusy(false);
    }
  };

  const isResetPassword = mode === 'reset';
  const title = isResetPassword
    ? 'Crea tu nueva contraseña'
    : view === 'register'
      ? 'Crear cuenta'
      : view === 'reset'
        ? 'Recuperar contraseña'
        : 'Iniciar sesión';

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md bg-white border border-black/10 rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]">
          <ArrowLeft className="w-4 h-4" /> Volver
        </button>
        <div className="space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center">
            {view === 'register' ? <UserPlus className="w-6 h-6 text-[#1B5E3A]" /> : <Mail className="w-6 h-6 text-[#1B5E3A]" />}
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-[#5C5B57] leading-relaxed">
            {isResetPassword
              ? 'Escribe tu nueva contraseña para recuperar el acceso.'
              : view === 'register'
                ? 'Regístrate con tu correo y contraseña. No necesitas códigos ni enlaces.'
                : view === 'reset'
                  ? 'Te enviaremos un enlace para crear una contraseña nueva.'
                  : 'Entra siempre con tu correo y contraseña. No enviamos códigos ni enlaces.'}
          </p>
        </div>

        {error && <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
        {notice && <div role="status" className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

        {!isResetPassword && view !== 'reset' && (
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#FAF9F6] p-1">
            <button type="button" onClick={() => { setView('login'); setError(null); setNotice(null); }} className={`min-h-10 rounded-md text-xs font-semibold ${view === 'login' ? 'bg-white shadow-sm text-[#171716]' : 'text-[#5C5B57]'}`}>Iniciar sesión</button>
            <button type="button" onClick={() => { setView('register'); setError(null); setNotice(null); }} className={`min-h-10 rounded-md text-xs font-semibold ${view === 'register' ? 'bg-white shadow-sm text-[#171716]' : 'text-[#5C5B57]'}`}>Crear cuenta</button>
          </div>
        )}

        {!isResetPassword && (
          <div className="space-y-2">
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#5C5B57]">Correo electrónico</label>
            <input id="auth-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} placeholder="tu@correo.com" className="w-full min-h-12 min-w-0 px-3 rounded-lg border border-black/15 text-sm" />
          </div>
        )}

        {isResetPassword ? (
          <div className="space-y-3">
            <label htmlFor="new-password" className="block text-xs font-medium text-[#5C5B57]">Nueva contraseña</label>
            <input id="new-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} placeholder="Mínimo 8 caracteres" className="w-full min-h-12 px-3 rounded-lg border border-black/15 text-sm" />
            <label htmlFor="confirm-password" className="block text-xs font-medium text-[#5C5B57]">Repite la contraseña</label>
            <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={busy} placeholder="Repite la contraseña" className="w-full min-h-12 px-3 rounded-lg border border-black/15 text-sm" />
            <button type="button" onClick={updatePassword} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />} Guardar contraseña
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {view !== 'reset' && (
              <>
                <label htmlFor="auth-password" className="block text-xs font-medium text-[#5C5B57]">Contraseña</label>
                <input id="auth-password" type="password" autoComplete={view === 'register' ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} placeholder="Mínimo 8 caracteres" className="w-full min-h-12 px-3 rounded-lg border border-black/15 text-sm" />
              </>
            )}
            {view === 'register' && (
              <>
                <label htmlFor="confirm-password" className="block text-xs font-medium text-[#5C5B57]">Confirmar contraseña</label>
                <input id="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={busy} placeholder="Repite la contraseña" className="w-full min-h-12 px-3 rounded-lg border border-black/15 text-sm" />
              </>
            )}
            <button type="button" onClick={submit} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : view === 'register' ? <UserPlus className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
              {view === 'register' ? 'Crear cuenta' : 'Entrar'}
            </button>
            {view === 'login' && <button type="button" onClick={() => { setView('reset'); setError(null); setNotice(null); }} className="w-full min-h-10 text-xs text-[#1B5E3A] underline">Olvidé mi contraseña</button>}
            {view === 'reset' && <button type="button" onClick={() => { setView('login'); setError(null); setNotice(null); }} className="w-full min-h-10 text-xs text-[#1B5E3A] underline">Volver a iniciar sesión</button>}
          </div>
        )}

        <div className="pt-4 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]">
          <ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" />
          <span>Tu correo identifica tu cuenta. El acceso utiliza correo y contraseña. No se envían códigos de verificación. Tus tiendas e historial permanecen ligados al mismo usuario.</span>
        </div>
      </section>
    </main>
  );
}
