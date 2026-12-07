import { ArrowLeft, LogOut, Mail, Store, UserRound } from 'lucide-react';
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

/**
 * Personal profile is intentionally read-only. Account/business contact details
 * are maintained from the business section of the merchant dashboard.
 */
export function CustomerProfilePage({ user, profile, hasStore, onCreateStore, onGoToStore, onSignOut, onBack }: CustomerProfilePageProps) {
  const displayName = profile?.ownerName || user.displayName || 'Usuario WhatsShop';
  const phone = profile?.whatsappNumber || user.phone || 'No registrado';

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
          <div className="space-y-4 p-5 sm:p-6">
            <div><h2 className="text-sm font-bold text-[#667268]">Información de tu cuenta</h2><p className="mt-1 text-xs leading-5 text-[#738075]">Estos datos se muestran únicamente como información de consulta. Para actualizar el nombre o teléfono de contacto del negocio, utiliza la sección Negocio de tu dashboard.</p></div>
            <div className="flex items-center gap-3 rounded-2xl bg-[#F6F8F5] p-4"><Mail size={18} className="shrink-0 text-[#27764A]"/><div className="min-w-0"><p className="text-[11px] text-[#7D897F]">Correo electrónico</p><p className="break-all text-sm font-semibold">{user.email || 'No registrado'}</p></div></div>
            <div className="rounded-2xl bg-[#F6F8F5] p-4"><p className="text-[11px] text-[#7D897F]">Nombre</p><p className="mt-1 text-sm font-semibold">{displayName}</p></div>
            <div className="rounded-2xl bg-[#F6F8F5] p-4"><p className="text-[11px] text-[#7D897F]">Teléfono / WhatsApp</p><p className="mt-1 text-sm font-semibold">{phone}</p></div>
          </div>
        </section>
        <section className="rounded-3xl border border-[#E1E9DF] bg-white p-5 shadow-sm sm:p-6">
          {hasStore ? <><h2 className="text-lg font-extrabold">Tu tienda</h2><p className="mt-1 text-sm text-[#738075]">Administra tu tienda, catálogo, pedidos e inventario desde tu panel.</p><button type="button" onClick={onGoToStore} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087447] px-5 text-sm font-bold text-white hover:bg-[#065D39]"><Store size={18}/>Ir a mi tienda</button></> : <><h2 className="text-lg font-extrabold">¿Quieres tener tu propia tienda?</h2><p className="mt-1 text-sm leading-6 text-[#738075]">Puedes seguir usando WhatsShop como cliente. Si en algún momento deseas vender, desde aquí puedes iniciar la creación de tu tienda.</p><button type="button" onClick={onCreateStore} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#087447] px-5 text-sm font-bold text-white hover:bg-[#065D39]"><Store size={18}/>Crear tienda</button></>}
        </section>
        <button type="button" onClick={() => void onSignOut()} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#E0E7DE] bg-white text-sm font-semibold text-[#6D766E]"><LogOut size={16}/>Cerrar sesión</button>
      </div>
    </main>
  );
}
