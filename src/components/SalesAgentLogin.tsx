import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

export function SalesAgentLogin({ onSuccess, onCancel }: { onSuccess: () => void; onCancel: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const requestPasswordReset = async () => {
    setError('');
    setResetNotice('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Escribe primero el correo electrónico de tu cuenta.');
      return;
    }
    setResetBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: 'https://whatsshop.app/restablecer',
      });
      if (error) throw error;
      setResetNotice('Si el correo corresponde a una cuenta, recibirás un enlace para crear una contraseña nueva. Revisa también la carpeta de spam.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo enviar el enlace de recuperación.');
    } finally {
      setResetBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError('Escribe el correo y la contraseña que te entregó el administrador.');
      return;
    }

    setBusy(true);
    try {
      const { data: signedIn, error: signInError } = await supabase.auth.signInWithPassword({
        email: normalizedEmail,
        password,
      });
      if (signInError) {
        const message = signInError.message.toLowerCase();
        if (message.includes('invalid login credentials')) {
          throw new Error('El correo o la contraseña no coinciden. Solicita al administrador que restablezca tu contraseña si es necesario.');
        }
        if (message.includes('email not confirmed')) {
          throw new Error('La cuenta del promotor no está confirmada. Contacta al administrador para corregirla.');
        }
        throw signInError;
      }
      if (!signedIn.user) throw new Error('Supabase no devolvió una sesión válida.');

      // Validate the promoter role and active status before opening the portal.
      const { data: dashboard, error: accessError } = await supabase.rpc('sales_agent_dashboard');
      if (accessError || !dashboard?.agent?.id) {
        await supabase.auth.signOut();
        const reason = (accessError?.message || '').toLowerCase();
        if (reason.includes('no autorizado') || reason.includes('42501')) {
          throw new Error('La cuenta inició sesión, pero el promotor está bloqueado, desactivado o no tiene acceso activo. Pide al administrador que revise su estado.');
        }
        throw new Error(accessError?.message || 'La cuenta no está vinculada a un promotor comercial activo.');
      }
      onSuccess();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo iniciar sesión. Inténtalo nuevamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] text-[#171716] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-6 sm:p-8 shadow-sm space-y-5">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]">
          <ArrowLeft className="h-4 w-4" /> Volver
        </button>
        <div className="space-y-2">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1B5E3A]/10">
            <ShieldCheck className="h-6 w-6 text-[#1B5E3A]" />
          </div>
          <h1 className="text-2xl font-semibold">Acceso de promotores</h1>
          <p className="text-sm leading-relaxed text-[#5C5B57]">Ingresa con el correo y la contraseña que te proporcionó el administrador general.</p>
        </div>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
        {resetNotice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{resetNotice}</p>}
        <form onSubmit={submit} className="space-y-3">
          <label className="block space-y-1 text-xs font-medium text-[#5C5B57]">
            Correo electrónico
            <span className="relative block">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#777]" />
              <input type="email" autoComplete="username" inputMode="email" required value={email} onChange={event => setEmail(event.target.value)} disabled={busy} placeholder="promotor@correo.com" className="min-h-12 w-full rounded-lg border border-black/15 pl-10 pr-3 text-sm" />
            </span>
          </label>
          <label className="block space-y-1 text-xs font-medium text-[#5C5B57]">
            Contraseña
            <input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} disabled={busy} placeholder="Tu contraseña" className="min-h-12 w-full rounded-lg border border-black/15 px-3 text-sm" />
          </label>
          <button type="submit" disabled={busy} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#1B5E3A] text-sm font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {busy ? 'Verificando acceso…' : 'Ingresar al panel'}
          </button>
        </form>
        <div className="border-t border-black/10 pt-4 space-y-2">
          <button type="button" onClick={requestPasswordReset} disabled={resetBusy || busy} className="w-full min-h-10 text-xs font-medium text-[#1B5E3A] underline disabled:opacity-50">{resetBusy ? 'Enviando enlace…' : 'Olvidé mi contraseña'}</button>
          <p className="text-[11px] leading-relaxed text-[#5C5B57]">Recibirás un enlace seguro para crear una contraseña nueva sin perder tu cuenta ni tus datos.</p>
        </div>
      </section>
    </main>
  );
}
