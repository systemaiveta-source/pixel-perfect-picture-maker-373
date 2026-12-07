import { ArrowLeft, CheckCircle2, Loader2, LogOut, Mail, Save, Store, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { saveCustomerProfileContact } from '../lib/catalogService';
import type { AppUser } from '../types/auth';
import type { UserProfile } from '../types/catalog';

interface CustomerProfilePageProps {
  user: AppUser;
  profile: UserProfile | null;
  hasStore: boolean;
  onCreateStore: () => void;
  onGoToStore: () => void;
  onSignOut: () => Promise<void>;
  onBack: () => void;
  onProfileSaved: (profile: UserProfile) => void;
}

export function CustomerProfilePage({ user, profile, hasStore, onCreateStore, onGoToStore, onSignOut, onBack, onProfileSaved }: CustomerProfilePageProps) {
  const [name, setName] = useState(profile?.ownerName || user.displayName || '');
  const [phone, setPhone] = useState(profile?.whatsappNumber || user.phone || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    setName(profile?.ownerName || user.displayName || '');
    setPhone(profile?.whatsappNumber || user.phone || '');
    setError('');
    setSuccess('');
  }, [user.uid, user.displayName, user.phone, profile?.uid, profile?.ownerName, profile?.whatsappNumber]);

  const displayName = name.trim() || profile?.ownerName || 'Usuario WhatsShop';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const saved = await saveCustomerProfileContact(user.uid, { name, phone });
      setName(saved.ownerName || '');
      setPhone(saved.whatsappNumber || '');
      onProfileSaved(saved);
      setSuccess('Tus datos se guardaron correctamente.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudieron guardar tus datos. Inténtalo nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#F5F7F3] px-4 py-8 text-[#243128]">
      <div className="mx-auto max-w-2xl space-y-5">
        <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#DCE5DA] bg-white px-4 text-sm font-semibold text-[#31513A]"><ArrowLeft size={16}/>Volver</button>
        <section className="overflow-hidden rounded-3xl border border-[#E1E9DF] bg-white shadow-sm">
          <div className="bg-gradient-to-r from-[#064638] to-[#148052] px-6 py-7 text-white">
            <div className="flex items-center gap-4">
              {user.photoURL ? <img src={user.photoURL} alt="" className="h-16 w-16 rounded-full border-2 border-white/70 object-cover"/> : <div className="grid h-16 w-16 place-items-center rounded-full bg-white/15"><UserRound size={30}/></div>}
              <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wider text-white/70">Mi perfil</p><h1 className="mt-1 truncate text-2xl font-extrabold">{displayName}</h1><p className="mt-1 text-xs text-white/80">Cuenta personal de WhatsShop</p></div>
            </div>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4 p-5 sm:p-6">
            <div><h2 className="text-sm font-bold text-[#667268]">Información de tu cuenta</h2><p className="mt-1 text-xs leading-5 text-[#738075]">Nombre y teléfono son opcionales. Si los guardas, los usaremos para completar tus próximos pedidos.</p></div>
            <div className="flex items-center gap-3 rounded-2xl bg-[#F6F8F5] p-4"><Mail size={18} className="shrink-0 text-[#27764A]"/><div className="min-w-0"><p className="text-[11px] text-[#7D897F]">Correo electrónico</p><p className="break-all text-sm font-semibold">{user.email || 'No registrado'}</p></div></div>
            <label htmlFor="customer-profile-name" className="block text-xs font-semibold text-[#526056]">Nombre de usuario <span className="font-normal text-[#7D897F]">(opcional)</span>
              <input id="customer-profile-name" type="text" autoComplete="name" maxLength={100} value={name} disabled={saving || !profile} onChange={(event) => { setName(event.target.value); setSuccess(''); }} placeholder="¿Cómo quieres que te llamemos?" className="mt-2 min-h-12 w-full rounded-xl border border-[#DCE5DA] bg-white px-4 text-sm font-medium outline-none focus:border-[#27764A] focus:ring-2 focus:ring-[#27764A]/15 disabled:opacity-60" />
            </label>
            <label htmlFor="customer-profile-phone" className="block text-xs font-semibold text-[#526056]">Teléfono / WhatsApp <span className="font-normal text-[#7D897F]">(opcional)</span>
              <input id="customer-profile-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={25} value={phone} disabled={saving || !profile} onChange={(event) => { setPhone(event.target.value); setSuccess(''); }} placeholder="Ej. +505 8888 8888" className="mt-2 min-h-12 w-full rounded-xl border border-[#DCE5DA] bg-white px-4 text-sm font-medium outline-none focus:border-[#27764A] focus:ring-2 focus:ring-[#27764A]/15 disabled:opacity-60" />
            </label>
            {!profile && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Tu perfil todavía no está disponible. Vuelve atrás y abre esta página nuevamente para cargarlo.</p>}
            {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</p>}
            {success && <p role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800"><CheckCircle2 size={16}/>{success}</p>}
            <button type="submit" disabled={saving || !profile} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087447] px-5 text-sm font-bold text-white hover:bg-[#065D39] disabled:cursor-not-allowed disabled:opacity-60">
              {saving ? <Loader2 size={18} className="animate-spin"/> : <Save size={18}/>} {saving ? 'Guardando datos…' : 'Guardar datos'}
            </button>
          </form>
        </section>
        <section className="rounded-3xl border border-[#E1E9DF] bg-white p-5 shadow-sm sm:p-6">
          {hasStore ? <><h2 className="text-lg font-extrabold">Tu tienda</h2><p className="mt-1 text-sm text-[#738075]">Administra tu tienda, catálogo, pedidos e inventario desde tu panel.</p><button type="button" onClick={onGoToStore} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087447] px-5 text-sm font-bold text-white hover:bg-[#065D39]"><Store size={18}/>Ir a mi tienda</button></> : <><h2 className="text-lg font-extrabold">¿Quieres tener tu propia tienda?</h2><p className="mt-1 text-sm leading-6 text-[#738075]">Puedes seguir usando WhatsShop como cliente. Si en algún momento deseas vender, desde aquí puedes iniciar la creación de tu tienda.</p><button type="button" onClick={onCreateStore} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087447] px-5 text-sm font-bold text-white hover:bg-[#065D39]"><Store size={18}/>Crear tienda</button></>}
        </section>
        <button type="button" onClick={() => void onSignOut()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E0E7DE] bg-white text-sm font-semibold text-[#6D766E]"><LogOut size={16}/>Cerrar sesión</button>
      </div>
    </main>
  );
}
