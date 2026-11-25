import { useState } from 'react';
import { ArrowLeft, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';

const OWNER_EMAIL = 'systemaiveta@gmail.com';

export function AdminEmailAccess({ onCancel }: { onCancel: () => void }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sendAccessLink = async () => {
    setBusy(true);
    setError(null);
    try {
      // Clear any anonymous/customer session first. Otherwise the existing
      // session can leave the owner stuck on the "not an admin" screen.
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;

      const { error: authError } = await supabase.auth.signInWithOtp({
        email: OWNER_EMAIL,
        options: {
          shouldCreateUser: false,
          // Always send the magic link back to the public production app. Using
          // window.location.origin can point at a preview/local host in some
          // launch contexts, producing an unusable localhost callback.
          emailRedirectTo: 'https://whatsahop.lovable.app/admin',
        },
      });
      if (authError) throw authError;
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el enlace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FAF9F6] flex items-center justify-center px-4 py-8">
      <section className="w-full max-w-md rounded-2xl bg-white border border-black/10 p-6 sm:p-8 shadow-sm space-y-5">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-2 text-xs text-[#5C5B57]"><ArrowLeft className="w-4 h-4" /> Volver</button>
        <div className="w-12 h-12 rounded-xl bg-[#1B5E3A]/10 flex items-center justify-center"><ShieldCheck className="w-6 h-6 text-[#1B5E3A]" /></div>
        <div className="space-y-2"><h1 className="text-2xl font-semibold">Acceso del administrador</h1><p className="text-sm text-[#5C5B57]">Esta entrada es exclusiva del propietario. Envía un enlace seguro al correo autorizado.</p></div>
        <div className="rounded-lg border border-black/10 bg-[#FAF9F6] p-3 text-sm font-medium">{OWNER_EMAIL}</div>
        {error && <p role="alert" className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-800">{error}</p>}
        {sent ? <p role="status" className="rounded-lg bg-green-50 border border-green-200 p-3 text-sm text-green-800">Enlace enviado. Abre el correo y pulsa el enlace desde este dispositivo; entrarás directamente al panel de administración.</p> : <button type="button" onClick={sendAccessLink} disabled={busy} className="w-full min-h-12 rounded-lg bg-[#171716] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />} Enviar enlace al correo del administrador</button>}
        <p className="text-[11px] leading-relaxed text-[#777]">Los usuarios y propietarios de tiendas siguen registrándose con WhatsApp. Solo el administrador utiliza correo.</p>
      </section>
    </main>
  );
}
