import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PASSWORD_RESET_REDIRECT, authErrorMessage, classifyAccessError, isValidEmail, normalizeEmail } from '../utils/authAccess';

export function SalesAgentLogin({ onSuccess, onCancel, accessMode = 'agent' }: { onSuccess: () => void; onCancel: () => void; accessMode?: 'agent' | 'closer' }) {
  const [view, setView] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const switchView = (next: 'login' | 'forgot') => {
    setView(next);
    setError('');
    setNotice('');
    setPassword('');
  };

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    if (!password) {
      setError('Escribe tu contraseña.');
      return;
    }

    setBusy(true);
    try {
      const { data: signedIn, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signInError) throw new Error(authErrorMessage(signInError, 'No se pudo iniciar sesión. Inténtalo nuevamente.'));
      if (!signedIn.user) throw new Error('No se pudo iniciar sesión. Inténtalo nuevamente.');

      // Each portal must validate its own entitlement. A closer account is
      // also a promoter, but the closer login must not depend on the promoter
      // dashboard RPC or it can reject a valid closer session.
      if (accessMode === 'closer') {
        const { data: hasCloser, error: closerError } = await supabase.rpc('is_whatsapp_closer');
        const closerAccess = classifyAccessError(closerError);
        if (closerAccess === 'denied' || (closerAccess === 'none' && hasCloser !== true)) {
          await supabase.auth.signOut();
          throw new Error('Esta cuenta no tiene acceso activo de Closer Digital. Pide al administrador que revise su estado.');
        }
      } else {
        const { data: dashboard, error: accessError } = await supabase.rpc('sales_agent_dashboard');
        const access = classifyAccessError(accessError);
        if (access === 'denied' || (access === 'none' && !dashboard?.agent?.id)) {
          await supabase.auth.signOut();
          throw new Error('Esta cuenta no tiene acceso activo de promotor. Pide al administrador que revise su estado.');
        }
      }
      // Temporary network/RPC failures keep the session so the destination
      // portal can retry its own role check without destroying authentication.
      onSuccess();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar sesión. Inténtalo nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  const submitForgot = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmail(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    setBusy(true);
    try {
      // Recovery keeps the same account and UID; the link always returns to the official domain.
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(normalizedEmail, { redirectTo: PASSWORD_RESET_REDIRECT });
      if (resetError) throw new Error(authErrorMessage(resetError, 'No se pudo enviar el enlace. Inténtalo nuevamente en unos minutos.'));
      // Same message whether or not the email exists, to avoid account enumeration.
      setNotice('Si ese correo tiene una cuenta, recibirás un enlace para crear una contraseña nueva. Revisa también la carpeta de spam. El enlace vence pronto y solo sirve una vez.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo enviar el enlace. Inténtalo nuevamente en unos minutos.');
    } finally {
      setBusy(false);
    }
  };

  const forgot = view === 'forgot';

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <button type="button" onClick={forgot ? () => switchView('login') : onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]">
          <ArrowLeft className="h-4 w-4" /> {forgot ? 'Volver a iniciar sesión' : 'Volver'}
        </button>
        <div className="space-y-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1B5E3A]/10">
            <ShieldCheck className="h-6 w-6 text-[#1B5E3A]" />
          </div>
          <h1 className="text-2xl font-semibold">{forgot ? 'Recuperar contraseña' : accessMode === 'closer' ? 'Acceso de Closer Digital' : 'Acceso de promotores'}</h1>
          <p className="text-sm leading-relaxed text-[#5C5B57]">
            {forgot
              ? 'Escribe el correo de tu cuenta de promotor y te enviaremos un enlace para crear una contraseña nueva. Tu cuenta y tus datos no cambian.'
              : accessMode === 'closer' ? 'Ingresa con el correo y la contraseña de tu cuenta WhatsShop habilitada como closer.' : 'Ingresa con el correo y la contraseña de tu cuenta de promotor.'}
          </p>
        </div>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
        {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</p>}
        <form onSubmit={forgot ? submitForgot : submitLogin} noValidate className="space-y-3">
          <label className="block space-y-1 text-xs font-medium text-[#5C5B57]">
            Correo electrónico
            <span className="relative block">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777]" />
              <input type="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} onChange={event => setEmail(event.target.value)} disabled={busy} placeholder="promotor@correo.com" className="min-h-12 w-full rounded-lg border border-black/15 pl-10 pr-3 text-sm" />
            </span>
          </label>
          {!forgot && (
            <label className="block space-y-1 text-xs font-medium text-[#5C5B57]">
              Contraseña
              <input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} disabled={busy} placeholder="Tu contraseña" className="min-h-12 w-full rounded-lg border border-black/15 px-3 text-sm" />
            </label>
          )}
          <button type="submit" disabled={busy} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] text-sm font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : forgot ? <Mail className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
            {forgot ? (busy ? 'Enviando enlace…' : 'Enviar enlace de recuperación') : (busy ? 'Verificando acceso…' : accessMode === 'closer' ? 'Ingresar al panel de closer' : 'Ingresar al panel')}
          </button>
          {!forgot && (
            <button type="button" onClick={() => switchView('forgot')} disabled={busy} className="min-h-10 w-full text-xs text-[#1B5E3A] underline">Olvidé mi contraseña</button>
          )}
        </form>
        <p className="border-t border-black/10 pt-4 text-[11px] leading-relaxed text-[#5C5B57]">
          {forgot
            ? 'Si no recibes el correo en unos minutos, verifica que escribiste el correo con el que el administrador registró tu cuenta.'
            : accessMode === 'closer' ? 'El acceso de Closer Digital lo habilita el administrador general. Utiliza el mismo correo y contraseña de tu cuenta WhatsShop.' : 'Las cuentas de promotor las crea el administrador general. Si tu cuenta está desactivada, pídele que revise su estado.'}
        </p>
      </section>
    </main>
  );
}
