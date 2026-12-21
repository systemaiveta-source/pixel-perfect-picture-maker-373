import { Component, useEffect, useState, type ReactNode } from 'react';
import { MerchantDashboard } from './MerchantDashboard';
import { supabase } from '../lib/supabase';
import { getProfile, getStoreBundle, logSensitiveAction } from '../lib/catalogService';
import type { StoreRecord, UserProfile } from '../types/catalog';

interface AdminStoreEditorProps {
  slug: string;
  onNavigate: (path: string) => void;
  isCloser?: boolean;
}

export function AdminStoreEditor({ slug, onNavigate, isCloser = false }: AdminStoreEditorProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [store, setStore] = useState<StoreRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let auditedStoreId: string | null = null;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const bundle = await getStoreBundle(slug, false);
        if (!bundle?.store?.id || !bundle.store.ownerUid || bundle.store.slug !== slug) {
          throw new Error('No se pudo verificar la tienda y su propietario. No se habilitó la edición.');
        }
        // Profiles are private: a Closer may read their own profile, not the
        // merchant owner's personal profile. Store-scoped RLS authorizes the demo.
        let dashboardProfile: UserProfile | null;
        if (isCloser) {
          const { data: authData, error: authError } = await supabase.auth.getUser();
          if (authError || !authData.user?.id) {
            throw new Error('Tu sesión de Closer no está disponible. Vuelve a iniciar sesión.');
          }
          dashboardProfile = await getProfile(authData.user.id);
          if (!dashboardProfile || dashboardProfile.uid !== authData.user.id) {
            throw new Error('No se pudo verificar tu perfil de Closer. Vuelve a iniciar sesión.');
          }
        } else {
          dashboardProfile = await getProfile(bundle.store.ownerUid);
          if (!dashboardProfile || dashboardProfile.uid !== bundle.store.ownerUid) {
            throw new Error('No se pudo verificar el perfil propietario de esta tienda.');
          }
        }
        if (!active) return;
        auditedStoreId = bundle.store.id;
        setProfile(dashboardProfile);
        setStore(bundle.store);
        void logSensitiveAction(
          'ADMIN_SUPPORT_ENTER',
          'store',
          bundle.store.id,
          `${isCloser ? 'Closer' : 'Super Admin'} abrió el panel de edición de /tienda/${bundle.store.slug}.`
        );
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'No se pudo abrir el modo de soporte.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      if (auditedStoreId) {
        void logSensitiveAction(
          'ADMIN_SUPPORT_EXIT',
          'store',
          auditedStoreId,
          `${isCloser ? 'Closer' : 'Super Admin'} salió del panel de edición de /tienda/${auditedStoreId}.`
        );
      }
    };
  }, [slug, isCloser]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] text-sm text-[#5C5B57]">Verificando acceso de soporte...</div>;
  }

  if (error || !profile || !store) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F6] p-6">
        <div className="max-w-md w-full rounded-xl border border-black/10 bg-white p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold">Acceso de soporte restringido</h1>
          <p className="text-sm text-[#5C5B57]">{error || 'No se pudo cargar la tienda.'}</p>
          <button type="button" onClick={() => onNavigate(isCloser ? '/closer' : '/admin')} className="min-h-[40px] rounded-lg bg-[#171716] px-4 text-sm text-white">{isCloser ? 'Volver al panel Closer' : 'Volver a Super Admin'}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-xs text-amber-950">
        Modo de administración activo · Tienda {store.storeName} · {isCloser ? 'Acceso de demostración para Closer.' : 'Tu sesión de Super Admin permanece activa.'}
        <button type="button" onClick={() => onNavigate(isCloser ? '/closer' : '/admin')} className="ml-3 font-semibold underline">{isCloser ? 'Volver al panel Closer' : 'Volver a Super Admin'}</button>
      </div>
      <SupportErrorBoundary onBack={() => onNavigate(isCloser ? '/closer' : '/admin')}>
      <MerchantDashboard
        profile={profile}
        stores={[store]}
        initialSlug={store.slug}
        isAdmin={true}
        onRefreshStores={async () => {}}
        onUpdateProfileLocal={(patch) => setProfile((current) => current ? { ...current, ...patch } : current)}
        onCreateNewStore={() => onNavigate(isCloser ? '/closer' : '/admin')}
        onSignOut={async () => onNavigate(isCloser ? '/closer' : '/admin')}
        signOutLabel="Salir del modo de soporte"
        onNavigate={onNavigate}
        respectPlanEntitlements={slug === 'la-psadita'}
      />
      </SupportErrorBoundary>
    </div>
  );
}

interface SupportBoundaryProps { children: ReactNode; onBack: () => void }
class SupportErrorBoundary extends Component<SupportBoundaryProps, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : 'Error inesperado al abrir el catálogo.' };
  }
  render() {
    if (!this.state.message) return this.props.children;
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-black/10 bg-white p-6 text-center space-y-3">
          <h1 className="text-lg font-semibold">No se pudo mostrar el catálogo</h1>
          <p className="text-sm text-[#5C5B57] break-words">{this.state.message}</p>
          <button type="button" onClick={this.props.onBack} className="min-h-[40px] rounded-lg bg-[#171716] px-4 text-sm text-white">Volver a Super Admin</button>
        </div>
      </div>
    );
  }
}
