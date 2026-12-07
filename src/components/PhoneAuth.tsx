import { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { PASSWORD_RESET_REDIRECT, authErrorMessage, isValidEmail, normalizeEmail } from '../utils/authAccess';

interface PhoneAuthProps {
  onSuccess: (accountType?: 'store' | 'customer', isRegistration?: boolean) => void;
  onCancel: () => void;
  onDeviceLink?: () => void;
  mode?: 'auth' | 'reset';
  initialView?: 'login' | 'register';
}

export function PhoneAuth({ onSuccess, onCancel, mode = 'auth', initialView = 'login' }: PhoneAuthProps) {
  const [view, setView] = useState<'login' | 'register' | 'reset'>(mode === 'reset' ? 'reset' : initialView);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  // Keep registration immediately actionable. Store is the default; users can
  // switch to customer before submitting, so the primary CTA is never disabled
  // merely because the account type has not been selected yet.
  const [accountType, setAccountType] = useState<'store' | 'customer' | null>('store');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Recovery link state for /restablecer: wait for Supabase to turn the link
  // into a session before showing the form, and never redirect or sign out.
  const [recovery, setRecovery] = useState<'checking' | 'ready' | 'invalid' | 'done'>(mode === 'reset' ? 'checking' : 'ready');

  useEffect(() => {
    if (mode !== 'reset') return;
    let active = true;
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session) return;
      if (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
        setRecovery(current => (current === 'done' ? current : 'ready'));
      }
    });
    void (async () => {
      try {
        // Links from a customised email template carry token_hash instead of a hash session.
        const params = new URLSearchParams(window.location.search);
        const tokenHash = params.get('token_hash');
        if (tokenHash && (params.get('type') || 'recovery') === 'recovery') {
          const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
          window.history.replaceState({}, '', window.location.pathname);
          if (verifyError) { if (active) setRecovery('invalid'); return; }
        }
        // getSession resolves only after the client finished reading the link in the URL.
        const { data } = await supabase.auth.getSession();
        if (active) setRecovery(current => (current === 'done' ? current : data.session ? 'ready' : 'invalid'));
      } catch {
        if (active) setRecovery('invalid');
      }
    })();
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [mode]);

  const normalizedEmail = normalizeEmail(email);

  const submit = async () => {
    setError(null);
    setNotice(null);

    if (!isValidEmail(normalizedEmail)) {
      setError('Escribe un correo electrónico válido.');
      return;
    }
    if (view !== 'reset' && password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (view === 'register' && !accountType) {
      setError('Selecciona si deseas registrarte como tienda o como usuario.');
      return;
    }
    if (view === 'register' && password !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setBusy(true);
    try {
      if (view === 'login') {
        const { data: loginData, error: loginError } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });
        if (loginError) throw loginError;
        const savedType = loginData.user.user_metadata?.account_type;
        onSuccess(savedType === 'customer' ? 'customer' : savedType === 'store' ? 'store' : undefined, false);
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
            data: { account_type: accountType, full_name: currentUser.user_metadata?.full_name || normalizedEmail.split('@')[0] },
          });
          if (updateError) throw updateError;
        } else {
          const { data, error: signupError } = await supabase.auth.signUp({
            email: normalizedEmail,
            password,
            options: { data: { full_name: normalizedEmail.split('@')[0], account_type: accountType } },
          });
          if (signupError) throw signupError;
          // Supabase answers an already registered email with a user that has no identities.
          if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            throw new Error('User already registered');
          }

          if (!data.session) {
            setNotice('Tu cuenta fue creada. Para activarla, abre el correo de confirmación que te enviamos y luego inicia sesión. Revisa también la carpeta de spam.');
            return;
          }
        }
        onSuccess(accountType || undefined, true);
        return;
      }

      if (view === 'reset') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          normalizedEmail,
          { redirectTo: PASSWORD_RESET_REDIRECT }
        );
        if (resetError) throw resetError;
        setNotice('Si ese correo tiene una cuenta, recibirás un enlace para crear una contraseña nueva. Revisa también la carpeta de spam.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message.toLowerCase().includes('exige confirmar el correo')) setError(message);
      else setError(authErrorMessage(err, 'No se pudo completar la solicitud. Inténtalo nuevamente.'));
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
      setPassword('');
      setConfirmPassword('');
      setRecovery('done');
    } catch (err) {
      setError(authErrorMessage(err, 'No se pudo actualizar la contraseña. Inténtalo nuevamente.'));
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
                ? 'Crea tu cuenta con tu correo y contraseña.'
                : view === 'reset'
                  ? 'Te enviaremos un enlace para crear una contraseña nueva.'
                  : 'Accede a tu cuenta de WhatsShop con tu correo y contraseña.'}
          </p>
        </div>

        {view === 'register' && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#31543B]">¿Cómo deseas registrarte?</p>
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setAccountType('store')} aria-pressed={accountType === 'store'} className={`min-h-24 rounded-xl border p-3 text-left transition ${accountType === 'store' ? 'border-[#1B5E3A] bg-[#EAF4EC] ring-2 ring-[#1B5E3A]/20' : 'border-black/10 bg-white hover:border-[#1B5E3A]/50'}`}>
                <span className="block text-sm font-bold text-[#174D39]">Tienda</span><span className="mt-1 block text-[11px] leading-relaxed text-[#5C5B57]">Quiero crear y administrar mi comercio en WhatsShop.</span>
              </button>
              <button type="button" onClick={() => setAccountType('customer')} aria-pressed={accountType === 'customer'} className={`min-h-24 rounded-xl border p-3 text-left transition ${accountType === 'customer' ? 'border-[#1B5E3A] bg-[#EAF4EC] ring-2 ring-[#1B5E3A]/20' : 'border-black/10 bg-white hover:border-[#1B5E3A]/50'}`}>
                <span className="block text-sm font-bold text-[#174D39]">Usuario</span><span className="mt-1 block text-[11px] leading-relaxed text-[#5C5B57]">Quiero explorar tiendas y comprar productos.</span>
              </button>
            </div>
          </div>
        )}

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

        {isResetPassword && recovery === 'checking' ? (
          <div role="status" className="flex items-center gap-2 text-sm text-[#5C5B57]"><Loader2 className="w-4 h-4 animate-spin" /> Verificando tu enlace de recuperación…</div>
        ) : isResetPassword && recovery === 'invalid' ? (
          <div className="space-y-3">
            <div role="alert" className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">Este enlace de recuperación no es válido o ya venció. Solicita uno nuevo desde «Olvidé mi contraseña»; tu cuenta no cambia.</div>
            <button type="button" onClick={onCancel} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold">Volver a iniciar sesión</button>
          </div>
        ) : isResetPassword && recovery === 'done' ? (
          <div className="space-y-3">
            <div role="status" className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">Tu contraseña se actualizó. Ya puedes entrar con ella desde cualquier dispositivo.</div>
            <button type="button" onClick={() => onSuccess()} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold">Continuar a mi panel</button>
          </div>
        ) : isResetPassword ? (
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
            <button type="button" onClick={submit} disabled={busy || (view === 'register' && !accountType)} className="w-full min-h-12 rounded-lg bg-[#1B5E3A] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : view === 'register' ? <UserPlus className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
              {view === 'register' ? 'Crear cuenta' : 'Entrar'}
            </button>
            {view === 'login' && <button type="button" onClick={() => { setView('reset'); setError(null); setNotice(null); }} className="w-full min-h-10 text-xs text-[#1B5E3A] underline">Olvidé mi contraseña</button>}
            {view === 'reset' && <button type="button" onClick={() => { setView('login'); setError(null); setNotice(null); }} className="w-full min-h-10 text-xs text-[#1B5E3A] underline">Volver a iniciar sesión</button>}
          </div>
        )}

        <div className="pt-4 border-t border-black/10 flex items-start gap-2 text-[11px] leading-relaxed text-[#5C5B57]">
          <ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" />
          <span>Tus tiendas e historial permanecen ligados a tu cuenta.</span>
        </div>
      </section>
    </main>
  );
}
