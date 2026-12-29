import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
const PhoneAuth = lazy(() => import('./components/PhoneAuth').then(m => ({ default: m.PhoneAuth })));
const SalesAgentLogin = lazy(() => import('./components/SalesAgentLogin').then(m => ({ default: m.SalesAgentLogin })));
const AdminEmailAccess = lazy(() => import('./components/AdminEmailAccess').then(m => ({ default: m.AdminEmailAccess })));
const DeviceLink = lazy(() => import('./components/DeviceLink').then(m => ({ default: m.DeviceLink })));
const CategoryDirectoryPage = lazy(() => import('./components/CategoryDirectoryPage').then(m => ({ default: m.CategoryDirectoryPage })));
const NationalBusinessDirectoryPage = lazy(() => import('./components/NationalBusinessDirectoryPage').then(m => ({ default: m.NationalBusinessDirectoryPage })));
const MerchantDashboard = lazy(() => import('./components/MerchantDashboard').then(m => ({ default: m.MerchantDashboard })));
const OnboardingFlow = lazy(() => import('./components/OnboardingFlow').then(m => ({ default: m.OnboardingFlow })));
const PlatformAdminPanel = lazy(() => import('./components/PlatformAdminPanel').then(m => ({ default: m.PlatformAdminPanel })));
const SalesAgentDashboard = lazy(() => import('./components/SalesAgentDashboard').then(m => ({ default: m.SalesAgentDashboard })));
const BusinessDirectoryPromoterWorkspace = lazy(() => import('./components/BusinessDirectoryPromoterWorkspace').then(m => ({ default: m.BusinessDirectoryPromoterWorkspace })));
const ClosersCRM = lazy(() => import('./components/ClosersCRM').then(m => ({ default: m.ClosersCRM })));
const CloserWorkspace = lazy(() => import('./components/CloserWorkspace').then(m => ({ default: m.CloserWorkspace })));
const CustomerProfilePage = lazy(() => import('./components/CustomerProfilePage').then(m => ({ default: m.CustomerProfilePage })));
const AdminStoreEditor = lazy(() => import('./components/AdminStoreEditor').then(m => ({ default: m.AdminStoreEditor })));
const PublicStorePage = lazy(() => import('./components/PublicStorePage').then(m => ({ default: m.PublicStorePage })));
const OrderPaymentProofPage = lazy(() => import('./components/OrderPaymentProofPage').then(m => ({ default: m.OrderPaymentProofPage })));
import { LandingPage } from './components/LandingPage';
import { useSearchMetadata } from './components/SearchMetadata';
import { getProfile, getUserStores } from './lib/catalogService';
import { supabase } from './lib/supabase';
import { publishPlatformVisitors } from './lib/platformPresence';
import type { AppUser } from './types/auth';
import type { StoreRecord, UserProfile } from './types/catalog';

const ADMIN_EMAIL = 'systemaiveta@gmail.com';


function isCustomerFacingPath(path: string): boolean {
  return path === '/' || path === '/directorio' || path.startsWith('/directorio/') || path.startsWith('/tienda/') || path.startsWith('/categoria/') || path.startsWith('/seguimiento/') || path.startsWith('/comprobante/');
}

function normalizePath(raw: string): string {
  const clean = raw.split('?')[0].replace(/\/+$/, '');
  return clean || '/';
}

export default function App() { return <Suspense fallback={<div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6"><p className="text-sm text-[#5C5B57]">Cargando WhatsShop…</p></div>}><AppContent /></Suspense>; }

function AppContent() {
  const [path, setPath] = useState<string>(() =>
    normalizePath(window.location.pathname)
  );
  const [user, setUser] = useState<AppUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountLoadError, setAccountLoadError] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [stores, setStores] = useState<StoreRecord[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSalesAgent, setIsSalesAgent] = useState(false);
  const [isDirectoryPromoter, setIsDirectoryPromoter] = useState(false);
  const [isCloser, setIsCloser] = useState(false);
  // True when a promoter/closer role check failed for a temporary reason (network/RPC),
  // so the portal offers a retry instead of reporting missing permissions.
  const [roleCheckFailed, setRoleCheckFailed] = useState(false);
  // Auth token refreshes must never put protected routes back into their
  // blocking initial-load state. That would unmount the admin editor/preview.
  const accountInitializedRef = useRef(false);
  const accountUserIdRef = useRef<string | null>(null);
  const [visitorId] = useState(() => {
    try {
      const key = 'whatsshop:visitor-session';
      const existing = window.sessionStorage.getItem(key);
      if (existing) return existing;
      const created = crypto.randomUUID();
      window.sessionStorage.setItem(key, created);
      return created;
    } catch {
      return crypto.randomUUID();
    }
  });

  useSearchMetadata(path);

  // Do not request GPS automatically on page load: Chrome may suppress the
  // permission prompt without a user gesture. Checkout requests it explicitly
  // when a guest chooses OBER or taps the share-location control.

  // Defer non-critical presence and route analytics until the screen has painted.
  useEffect(() => {
    if (authLoading || accountLoading) return;
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const role = isAdmin ? 'admin' : isSalesAgent ? 'agent' : user ? 'merchant' : 'visitor';
      channel = supabase.channel('whatsshop-live-platform-monitor', {
        config: { presence: { key: visitorId } },
      });
      channel.on('presence', { event: 'sync' }, () => {
        const current = Object.values(channel!.presenceState<{ visitor_id: string; route: string; role: string; last_seen: string }>()).flat()
          .filter((item) => item.role !== 'admin');
        publishPlatformVisitors(current);
      });
      const payload = { visitor_id: visitorId, route: path.slice(0, 240), role, last_seen: new Date().toISOString() };
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') void channel?.track(payload);
      });
      if (role !== 'admin') {
        void supabase.from('platform_activity').insert({
          event_type: 'route_view', route: path.slice(0, 240), visitor_id: visitorId,
          actor_uid: user?.uid || null, country_code: profile?.countryCode || null,
        });
      }
    }, 1200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [path, visitorId, user?.uid, profile?.countryCode, isAdmin, isSalesAgent, authLoading, accountLoading]);

  const navigate = useCallback((targetPath: string) => {
    const target = new URL(targetPath, window.location.origin);
    const next = normalizePath(target.pathname);

    // Storefronts share the installed WhatsShop PWA origin and root scope.
    // Keep store-to-store navigation in this SPA so Android stays in the app
    // window instead of opening a browser document navigation.
    if (window.location.pathname !== next) {
      window.history.pushState({}, '', `${next}${target.search}${target.hash}`);
    }
    setPath(next);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const handlePop = () => {
      setPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  useEffect(() => {
    if (path !== '/adquirir-plan' || authLoading || accountLoading || (user && !accountInitializedRef.current)) return;
    navigate(user && stores.length > 0 ? '/panel?section=membership' : '/crear');
  }, [path, authLoading, accountLoading, user?.uid, stores.length, navigate]);

  const refreshAccount = useCallback(async (currentUser: AppUser | null, blockUi = true) => {
    if (!currentUser) {
      setProfile(null);
      setStores([]);
      setIsAdmin(false);
      setIsSalesAgent(false);
      setIsDirectoryPromoter(false);
      setIsCloser(false);
      setRoleCheckFailed(false);
      setAccountLoadError(false);
      if (blockUi) setAccountLoading(false);
      return;
    }

    if (blockUi) setAccountLoading(true);
    setAccountLoadError(false);

    const [adminCheck, agentCheck, closerCheck, directoryCheck, accountData] = await Promise.allSettled([
      supabase.rpc('is_platform_admin'),
      supabase.rpc('is_sales_agent'),
      supabase.rpc('is_whatsapp_closer'),
      supabase.rpc('is_directory_promoter'),
      Promise.allSettled([getProfile(currentUser.uid), getUserStores(currentUser.uid)] as const),
    ]);
    let resolvedAdmin = adminCheck.status === 'fulfilled' && !adminCheck.value.error && adminCheck.value.data === true;
    if (!resolvedAdmin) {
      try {
        const { data: roleRow, error: roleError } = await supabase.from('user_roles')
          .select('role').eq('user_id', currentUser.uid).in('role', ['admin', 'super_admin']).maybeSingle();
        resolvedAdmin = !roleError && Boolean(roleRow);
      } catch { resolvedAdmin = false; }
    }
    setIsAdmin(resolvedAdmin);
    // A failed check is not a refusal: keep the role already granted in this
    // session and flag the failure, so a temporary error never locks a promoter out.
    const agentFailed = agentCheck.status !== 'fulfilled' || Boolean(agentCheck.value.error);
    const closerFailed = closerCheck.status !== 'fulfilled' || Boolean(closerCheck.value.error);
    const directoryFailed = directoryCheck.status !== 'fulfilled' || Boolean(directoryCheck.value.error);
    if (!agentFailed) setIsSalesAgent(agentCheck.value.data === true);
    if (!closerFailed) setIsCloser(closerCheck.value.data === true);
    if (!directoryFailed) setIsDirectoryPromoter(directoryCheck.value.data === true);
    setRoleCheckFailed(agentFailed || closerFailed || directoryFailed);
    try {
      if (accountData.status === 'rejected') throw accountData.reason;
      const [profileResult, storesResult] = accountData.value;
      let prof: UserProfile | null = profileResult.status === 'fulfilled' ? profileResult.value : null;
      const userStores = storesResult.status === 'fulfilled' ? storesResult.value : null;
      setAccountLoadError(profileResult.status === 'rejected' || storesResult.status === 'rejected');
      if (prof && currentUser.email && prof.email !== currentUser.email) {
        const { error: emailSyncError } = await supabase.from('profiles')
          .update({ email: currentUser.email, updated_at: new Date().toISOString() }).eq('uid', currentUser.uid);
        if (!emailSyncError) prof = { ...prof, email: currentUser.email };
      }
      if (profileResult.status === 'fulfilled') setProfile(prof);
      if (storesResult.status === 'fulfilled' && userStores) setStores(userStores);
    } catch {
      // Keep the last known account data on transient database/network errors.
      // A failed lookup must never be interpreted as a brand-new merchant account.
      setAccountLoadError(true);
    } finally {
      if (blockUi) setAccountLoading(false);
    }
  }, []);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const authUser = session?.user;
      const nextUser: AppUser | null = authUser ? {
        uid: authUser.id,
        email: authUser.email?.endsWith('@whats-shop.invalid') ? null : authUser.email || null,
        phone: authUser.app_metadata?.phone_e164 || authUser.user_metadata?.phone_e164 || authUser.phone || null,
        phoneVerified: Boolean(authUser.app_metadata?.phone_verified) || Boolean(authUser.phone_confirmed_at),
        displayName: authUser.user_metadata?.full_name || authUser.user_metadata?.name || null,
        emailVerified: Boolean(authUser.email_confirmed_at),
        photoURL: authUser.user_metadata?.avatar_url || null,
        accountType: authUser.user_metadata?.account_type === 'customer' ? 'customer' : authUser.user_metadata?.account_type === 'store' ? 'store' : undefined,
      } : null;
      setUser(nextUser);
      setAuthLoading(false);

      // Supabase emits TOKEN_REFRESHED during normal session maintenance.
      // The authenticated user and their platform role have not changed, so
      // do not re-query profiles/roles or toggle accountLoading for this event.
      // Doing so replaces protected routes with the loading screen and remounts
      // AdminStoreEditor + its live-preview iframe, creating a reload loop.
      if (event === 'TOKEN_REFRESHED') return;

      const nextUid = nextUser?.uid ?? null;
      const shouldBlockUi = !accountInitializedRef.current || accountUserIdRef.current !== nextUid;
      accountInitializedRef.current = true;
      accountUserIdRef.current = nextUid;

      // Do not await Supabase requests inside onAuthStateChange; that can hold
      // the auth lock and prevent the role query from completing. For updates
      // to the same user, refresh data silently without unmounting protected UI.
      queueMicrotask(() => {
        void refreshAccount(nextUser, shouldBlockUi);
      });
    });
    return () => listener.subscription.unsubscribe();
  }, [refreshAccount]);

  // Keep the Closer Digital entitlement synchronized while the promoter is already signed in.
  useEffect(() => {
    if (!user) return;
    const channel = supabase.channel('whatsapp-closer-access-' + user.uid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_closers', filter: 'user_id=eq.' + user.uid }, () => {
        void refreshAccount(user, false);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales_agents', filter: 'user_id=eq.' + user.uid }, () => {
        void refreshAccount(user, false);
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user?.uid, refreshAccount]);

  useEffect(() => {
    // Referral URLs may be opened by an existing customer. After authentication
    // and account loading, existing store owners must return to their dashboard
    // instead of being sent into a second-store registration flow.
    if ((path === '/crear' || path === '/crear/nueva') && user && !authLoading && !accountLoading && stores.length > 0) {
      navigate('/panel');
    }
  }, [path, user, authLoading, accountLoading, stores.length, navigate]);

  useEffect(() => {
    // Resolve the destination only after both authentication and role/store loading finish.
    // First-time store registrations are sent to onboarding by the registration callback;
    // returning store owners and platform admins go directly to their respective dashboards.
    if (path !== '/login' || !user || authLoading || accountLoading) return;
    if (isAdmin) navigate('/admin');
    else if (isCloser) navigate('/closer');
    else if (isSalesAgent) navigate('/agente');
    else if (stores.length > 0) navigate('/panel');
    else if (user.accountType === 'store') navigate('/panel');
    else navigate('/');
  }, [path, user, authLoading, accountLoading, stores.length, isAdmin, isSalesAgent, isCloser, navigate]);

  useEffect(() => {
    // An existing store owner should never land on the personal customer profile.
    if (path === '/perfil' && user && !authLoading && !accountLoading && stores.length > 0 && !isAdmin) {
      navigate('/panel');
    }
  }, [path, user, authLoading, accountLoading, stores.length, isAdmin, navigate]);

  useEffect(() => {
    // The recovery link signs the user in; they must stay on /restablecer until the new password is saved.
    if (path === '/restablecer') return;
    if (user && isCloser && !isAdmin && !authLoading && !accountLoading && !isCustomerFacingPath(path) && path !== '/closer' && path !== '/promotor-directorio' && path !== '/admin/tienda/whatshop') {
      navigate('/closer');
      return;
    }
    if (user && isSalesAgent && !isAdmin && !authLoading && !accountLoading && !isCustomerFacingPath(path) && path !== '/agente' && path !== '/promotor-directorio' && !(isCloser && (path === '/closer' || path === '/admin/tienda/whatshop'))) {
      navigate('/agente');
    }
  }, [user, isSalesAgent, isCloser, isAdmin, authLoading, accountLoading, path, navigate]);

  const handleSignIn = useCallback(async () => {
    navigate('/login');
  }, [navigate]);

  const handleSignOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setStores([]);
    setIsAdmin(false);
    setIsSalesAgent(false);
    setIsDirectoryPromoter(false);
    setIsCloser(false);
    // Always leave protected and customer-facing screens after ending the
    // Supabase session; do not leave the user on a panel that now has no session.
    navigate('/');
  }, [navigate]);

  const handleOnboardingComplete = useCallback(
    async (createdStore: StoreRecord) => {
      if (user) {
        await refreshAccount(user).catch(() => { /* The persisted store can still load directly by slug. */ });
      }
      navigate(`/panel/${createdStore.slug}`);
    },
    [navigate, refreshAccount, user]
  );

  const roleRetryScreen = (
    <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
      <section className="max-w-md w-full rounded-xl bg-white border border-black/10 p-6 space-y-3">
        <h1 className="text-lg font-semibold">No pudimos verificar tu acceso</h1>
        <p className="text-sm text-[#5C5B57]">Hubo un problema temporal de conexión al comprobar tu cuenta. Tu sesión sigue abierta; inténtalo de nuevo.</p>
        <button type="button" onClick={() => { if (user) void refreshAccount(user); }} className="rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-semibold text-white">Reintentar</button>
      </section>
    </div>
  );

  if (path === '/acceso-dispositivo') return <DeviceLink user={user} onBack={() => navigate(user ? '/panel' : '/login')} />;

  // Exclusive directory registration area; the server-side role check and RLS enforce access.
  if (path === '/promotor-directorio') {
    if (authLoading || (user && accountLoading)) return <div className="min-h-screen flex items-center justify-center p-6"><p className="text-sm">Verificando sesión…</p></div>;
    if (!user) return <SalesAgentLogin onSuccess={() => window.location.assign('/promotor-directorio')} onCancel={() => navigate('/')} />;
    if (!isDirectoryPromoter && roleCheckFailed) return roleRetryScreen;
    if (!isDirectoryPromoter) return <div className="min-h-screen flex items-center justify-center p-6"><section className="max-w-md rounded-xl border bg-white p-6 space-y-3"><h1 className="font-semibold">Acceso exclusivo al Directorio</h1><p className="text-sm text-[#5C5B57]">Tu cuenta no tiene habilitado el permiso para registrar comercios. El administrador general debe activarlo desde la gestión de promotores.</p><button onClick={() => navigate('/agente')} className="border rounded-lg px-4 py-2 text-sm">Volver al área de promotores</button></section></div>;
    return <BusinessDirectoryPromoterWorkspace userId={user.uid} onSignOut={handleSignOut} />;
  }

  // Promoter portal uses the same normal email/password account as every WhatsShop user.
  if (path === '/agente') {
    if (authLoading || (user && accountLoading)) {
      return <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6"><p className="text-sm text-[#5C5B57]">Verificando sesión…</p></div>;
    }
    if (!user) return <SalesAgentLogin onSuccess={() => window.location.assign('/agente')} onCancel={() => navigate('/')} />;
    if (!isSalesAgent && roleCheckFailed) return roleRetryScreen;
    if (!isSalesAgent) return <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6"><section className="max-w-md w-full rounded-xl bg-white border border-black/10 p-6 space-y-3"><h1 className="text-lg font-semibold">Acceso de promotor</h1><p className="text-sm text-[#5C5B57]">Esta cuenta todavía no tiene el rol de promotor comercial. El administrador general debe asignarlo desde el panel de usuarios.</p><button type="button" onClick={() => navigate('/')} className="rounded-lg border px-4 py-2 text-sm">Volver al inicio</button></section></div>;
    return <SalesAgentDashboard userId={user.uid} onSignOut={handleSignOut} isCloser={isCloser} hasDirectoryAccess={isDirectoryPromoter} />;
  }

  // Digital closer portal: private access enforced by the database role and RLS.
  if (path === '/closer') {
    if (authLoading || (user && accountLoading)) return <div className="min-h-screen flex items-center justify-center p-6"><p className="text-sm">Verificando sesión…</p></div>;
    if (!user) return <SalesAgentLogin accessMode="closer" onSuccess={() => window.location.assign('/closer')} onCancel={() => navigate('/')} />;
    if (!isCloser && roleCheckFailed) return roleRetryScreen;
    if (!isCloser) return <div className="min-h-screen flex items-center justify-center p-6"><section className="max-w-md rounded-xl border bg-white p-6 space-y-3"><h1 className="font-semibold">Portal de closers</h1><p className="text-sm text-[#5C5B57]">Este panel solo está disponible para promotores comerciales activos que el administrador general haya agregado como closer. Si acabas de ser habilitado, cierra sesión y vuelve a entrar.</p><button onClick={() => navigate('/')} className="border rounded-lg px-4 py-2 text-sm">Volver</button></section></div>;
    return <CloserWorkspace userId={user.uid} onNavigate={navigate} onSignOut={handleSignOut} />;
  }

  // Private payment proof view: short public URL, authorized by the order tracking token.
  const proofMatch = path.match(/^\/comprobante\/(ord-[a-z0-9-]{6,100})$/i);
  if (proofMatch) {
    const trackingToken = new URLSearchParams(window.location.search).get('token') || '';
    return <OrderPaymentProofPage orderId={proofMatch[1]} trackingToken={trackingToken} />;
  }

  // WhatsShop national business directory: informational listings only, with direct WhatsApp contact.
  const nationalDirectoryMatch = path.match(/^\/directorio(?:\/([a-z0-9-]{2,90}))?$/i);
  if (nationalDirectoryMatch) {
    return <NationalBusinessDirectoryPage slug={nationalDirectoryMatch[1]?.toLowerCase()} onNavigate={navigate} />;
  }

  // Category storefront: independent directory for each business type.
  const categoryMatch = path.match(/^\/categoria\/([a-z0-9-]{2,60})$/i);
  if (categoryMatch) {
    return <CategoryDirectoryPage categoryId={categoryMatch[1].toLowerCase()} onNavigate={navigate} />;
  }

  // Dedicated order-tracking deep link. Path parameters are more reliable
  // than query-only links when iOS opens WhatsShop from an installed PWA or
  // the WhatsApp in-app browser.
  const trackingPathMatch = path.match(/^\/seguimiento\/([a-z0-9-]{3,60})\/((?:ord-[a-z0-9-]{8,80})|(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}))$/i);
  if (trackingPathMatch) {
    return (
      <PublicStorePage
        slug={trackingPathMatch[1].toLowerCase()}
        currentUid={user?.uid || null}
        customerProfile={profile}
        onNavigate={navigate}
        initialTrackingOrderId={trackingPathMatch[2]}
      />
    );
  }

  // Route 1: Public isolated store page (/tienda/:slug)
  const storeMatch = path.match(/^\/tienda\/([a-z0-9\-]{3,60})$/i);
  if (storeMatch) {
    return (
      <PublicStorePage
        slug={storeMatch[1].toLowerCase()}
        currentUid={user?.uid || null}
        customerProfile={profile}
        onNavigate={navigate}
      />
    );
  }

  const panelMatch = path.match(/^\/panel(?:\/([a-z0-9\-]{3,60}))?$/i);
  const isPanelRoute = Boolean(panelMatch);

  // Dedicated owner-only email access.
  if (path === '/admin-acceso') {
    if (user && isAdmin) return <PlatformAdminPanel onNavigate={navigate} onSignOut={handleSignOut} />;
    // An anonymous/customer session must not block the owner from requesting
    // the email magic link. AdminEmailAccess clears that session before OTP.
    return <AdminEmailAccess onCancel={() => navigate('/')} />;
  }

  // Email + password authentication for all regular users.
  if (path === '/restablecer') {
    return <PhoneAuth mode="reset" onSuccess={() => navigate('/login')} onCancel={() => navigate('/login')} />;
  }

  // Dedicated public registration entry point. This keeps sign-up reachable
  // without first switching tabs inside the login form.
  if (path === '/registro') {
    return <PhoneAuth initialView="register" onSuccess={(accountType, isRegistration) => {
      if (isRegistration) window.location.assign(accountType === 'store' ? '/crear/nueva' : '/');
      else window.location.assign('/login');
    }} onCancel={() => navigate('/')} />;
  }

  if (path === '/login') {
    if (user?.email) {
      return <LandingPage user={user} profile={profile} stores={stores} isAdmin={isAdmin}
        authLoading={authLoading} onSignIn={handleSignIn} onSignOut={handleSignOut} onNavigate={navigate} />;
    }
    return <PhoneAuth onSuccess={(accountType, isRegistration) => {
      if (isRegistration) window.location.assign(accountType === 'store' ? '/crear/nueva' : '/');
      else window.location.assign('/login');
    }} onCancel={() => navigate('/')} />;
  }

  // Wait cleanly while initial auth resolves on protected routes
  if (
    (authLoading || accountLoading) &&
    (isPanelRoute || (path === '/crear' || path === '/crear/nueva') || path === '/perfil' || path === '/admin' || path.startsWith('/admin/tienda/') || path === '/admin/closer-workspace')
  ) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <p className="text-sm text-[#5C5B57]">Verificando sesión...</p>
      </div>
    );
  }

  // Personal account profile. Store creation is intentionally initiated only here.
  if (path === '/perfil') {
    if (!user) {
      return <PhoneAuth onSuccess={(accountType, isRegistration) => {
        if (isRegistration && accountType === 'store') window.location.assign('/crear/nueva');
        else if (isRegistration && accountType === 'customer') window.location.assign('/perfil');
        else window.location.assign('/login');
      }} onCancel={() => navigate('/')} />;
    }
    // Platform administrators work from the WhatsShop administration dashboard,
    // never from the personal customer profile.
    if (isAdmin) return <PlatformAdminPanel onNavigate={navigate} onSignOut={handleSignOut} />;
    return <CustomerProfilePage
      user={user}
      profile={profile}
      hasStore={stores.length > 0}
      onCreateStore={() => navigate('/crear/nueva')}
      onGoToStore={() => navigate(`/panel/${stores[0].slug}`)}
      onSignOut={handleSignOut}
      onBack={() => navigate('/')}
      onProfileSaved={setProfile}
    />;
  }

  // Admin-only read-only preview of the full Closer workspace.
  if (path === '/admin/closer-workspace') {
    if (!user || !isAdmin) {
      return <LandingPage user={user} profile={profile} stores={stores} isAdmin={isAdmin}
        authLoading={authLoading} onSignIn={handleSignIn} onSignOut={handleSignOut} onNavigate={navigate} />;
    }
    return <CloserWorkspace userId={user.uid} adminView onNavigate={navigate} onSignOut={handleSignOut} />;
  }

  // Route 2: Platform General Admin (/admin)
  if (path === '/admin') {
    if (!user || !isAdmin) {
      return (
        <LandingPage
          user={user}
          profile={profile}
          stores={stores}
          isAdmin={isAdmin}
          authLoading={authLoading}
          onSignIn={() => handleSignIn()}
          onSignOut={handleSignOut}
          onNavigate={navigate}
        />
      );
    }
    return <PlatformAdminPanel onNavigate={navigate} onSignOut={handleSignOut} />;
  }

  // Restricted support editor: the original owner session is never impersonated.
  const adminStoreMatch = path.match(/^\/admin\/tienda\/([a-z0-9-]{3,60})$/i);
  if (adminStoreMatch) {
    if (!user || (!isAdmin && !(isCloser && adminStoreMatch[1].toLowerCase() === 'whatshop'))) {
      return <LandingPage user={user} profile={profile} stores={stores} isAdmin={isAdmin}
        authLoading={authLoading} onSignIn={handleSignIn} onSignOut={handleSignOut} onNavigate={navigate} />;
    }
    return <AdminStoreEditor slug={adminStoreMatch[1].toLowerCase()} onNavigate={navigate} onSignOut={handleSignOut} isCloser={!isAdmin && isCloser} />;
  }

  // Route 3: Merchant Onboarding (/crear)
  if (path === '/crear' && user && stores.length > 0) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
        <p className="text-sm text-[#5C5B57]">Abriendo tu tienda...</p>
      </div>
    );
  }

  if (path === '/crear' || path === '/crear/nueva') {
    if (!user || !user.email) {
      return <PhoneAuth onSuccess={(accountType) => window.location.assign(accountType === 'customer' ? '/' : `/crear/nueva${window.location.search}`)} onCancel={() => navigate('/')} />;
    }
    return (
      <OnboardingFlow
        user={user}
        existingProfile={profile}
        onComplete={handleOnboardingComplete}
        onCancel={() => navigate(stores.length > 0 ? '/panel' : '/')}
      />
    );
  }

  // Route 4: Merchant Dashboard (/panel and /panel/:slug)
  if (isPanelRoute) {
    if (!user) {
      return (
        <LandingPage
          user={user}
          profile={profile}
          stores={stores}
          isAdmin={isAdmin}
          authLoading={authLoading}
          onSignIn={() => handleSignIn()}
          onSignOut={handleSignOut}
          onNavigate={navigate}
        />
      );
    }

    // Require email/password credentials, but do not require a verification link.
    if (!user.email) {
      return (
        <PhoneAuth
          onSuccess={() => navigate(window.location.search.includes('section=membership') ? '/panel?section=membership' : '/panel')}
          onCancel={() => navigate('/')}
        />
      );
    }

    if (accountLoadError || !profile || stores.length === 0) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <section className="max-w-md w-full rounded-xl bg-white border border-black/10 p-6 text-center space-y-3">
            <h1 className="text-lg font-semibold text-[#171716]">Estamos buscando tu tienda</h1>
            <p className="text-sm text-[#5C5B57]">Tu cuenta ya inició sesión. No necesitas registrarte ni crear otra tienda. Si tus datos no aparecen todavía, vuelve a intentar cargar tu cuenta.</p>
            <button type="button" onClick={() => { if (user) void refreshAccount(user); }} className="min-h-11 rounded-lg bg-[#1B5E3A] px-4 py-2 text-sm font-semibold text-white">Volver a cargar mi cuenta</button>
            <button type="button" onClick={() => navigate('/')} className="min-h-10 px-4 text-sm text-[#1B5E3A] underline">Volver al inicio</button>
          </section>
        </div>
      );
    }

    const requestedSlug = panelMatch?.[1]?.toLowerCase() || '';
    const ownedStore = requestedSlug
      ? stores.find((s) => s.slug === requestedSlug)
      : stores[0];

    if (!ownedStore) {
      return (
        <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-black/10 rounded-xl p-6 text-center space-y-3">
            <h1 className="text-lg font-semibold">Acceso no autorizado</h1>
            <p className="text-sm text-[#5C5B57]">Esta tienda no pertenece a tu cuenta o no tienes permisos para administrarla.</p>
            <button type="button" onClick={() => navigate('/panel')} className="min-h-[40px] px-4 rounded-lg bg-[#1B5E3A] text-white text-sm">Ir a mis tiendas</button>
          </div>
        </div>
      );
    }

    return (
      <MerchantDashboard
        profile={profile}
        stores={stores}
        initialSlug={ownedStore.slug}
        isAdmin={isAdmin}
        respectPlanEntitlements={isAdmin}
        onRefreshStores={() => refreshAccount(user)}
        onUpdateProfileLocal={(patch) =>
          setProfile((prev) => (prev ? { ...prev, ...patch } : prev))
        }
        onCreateNewStore={() => navigate('/crear/nueva')}
        onSelectStoreSlug={(slug) => navigate(`/panel/${slug}`)}
        onSignOut={handleSignOut}
        onNavigate={navigate}
      />
    );
  }

  // Route 5: Public Platform Landing (/)
  return (
    <LandingPage
      user={user}
      profile={profile}
      stores={stores}
      isAdmin={isAdmin}
      authLoading={authLoading}
      onSignIn={handleSignIn}
      onSignOut={handleSignOut}
      onNavigate={navigate}
    />
  );
}
