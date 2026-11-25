import { ArrowLeft, Check, LogIn, ShieldCheck, Store } from 'lucide-react';
import { useState } from 'react';

interface CreateStoreEntryProps {
  authLoading: boolean;
  onSignIn: () => Promise<void>;
  onNavigate: (path: string) => void;
}

export function CreateStoreEntry({
  authLoading,
  onSignIn,
  onNavigate,
}: CreateStoreEntryProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStart = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await onSignIn();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo iniciar sesión. Intenta nuevamente.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#171716] flex flex-col">
      <header className="border-b border-black/10 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="min-h-[38px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-black/10 hover:bg-neutral-50 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Ver plataforma</span>
          </button>
          <span className="font-display text-lg font-semibold tracking-tight">
            Catálogo Studio
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-xl w-full bg-white border border-black/10 rounded-xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-lg bg-[#FAF9F6] border border-black/10 flex items-center justify-center text-[#1B5E3A]">
              <Store className="w-5 h-5" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-balance">
              Crea tu tienda y catálogo digital para WhatsApp
            </h1>
            <p className="text-sm text-[#5C5B57] leading-relaxed">
              Inicia sesión con tu cuenta de Google para abrir tu espacio privado, subir tus productos y recibir pedidos directo en tu WhatsApp.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="space-y-2.5 text-xs text-[#171716]">
            <div className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#1B5E3A] shrink-0 mt-0.5" />
              <span>
                <strong>1. Agrega tu WhatsApp:</strong> escribe el número donde quieres recibir los pedidos.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#1B5E3A] shrink-0 mt-0.5" />
              <span>
                <strong>2. Personaliza tu tienda:</strong> sube tu logo, imagen de portada, enlace único{' '}
                <span className="font-mono-num">/tienda/tu-negocio</span> y primeros productos.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#1B5E3A] shrink-0 mt-0.5" />
              <span><strong>3. Publica y comparte:</strong> crea tu catálogo gratis y recibe pedidos directamente en tu WhatsApp.</span>
            </div>
          </div>

          <button
            type="button"
            disabled={authLoading || signingIn}
            onClick={handleStart}
            className="w-full min-h-[46px] px-5 py-3 inline-flex items-center justify-center gap-2 text-sm font-medium rounded-lg bg-[#1B5E3A] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>
              {signingIn ? 'Conectando...' : 'Continuar con Google para crear mi tienda'}
            </span>
          </button>

          <div className="pt-3 border-t border-black/10 flex items-center gap-2 text-[11px] text-[#5C5B57]">
            <ShieldCheck className="w-4 h-4 text-[#1B5E3A] shrink-0" />
            <span>
              Cada tienda tiene su propio panel administrador privado y enlace independiente para compartir.
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
