import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function isStaleAssetError(error: Error): boolean {
  const detail = `${error.name || ''}: ${error.message || ''}`;
  return /ChunkLoadError|Loading chunk [\d]+ failed|Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS for/i.test(detail);
}

function recoverFromStaleAsset(): void {
  // A PWA may keep an older entry bundle while a deployment has already
  // replaced one of its lazy-loaded route chunks. Retry with a fresh document
  // request, preserving the user's URL, auth session, cart and local data.
  // The timestamp guard prevents an infinite reload loop if the deployment
  // itself is incomplete or a chunk is genuinely missing.
  const recoveryKey = 'whatsshop:stale-asset-recovery-at';
  try {
    const previousAttempt = Number(window.sessionStorage.getItem(recoveryKey) || 0);
    if (previousAttempt && Date.now() - previousAttempt < 90_000) return;

    window.sessionStorage.setItem(recoveryKey, String(Date.now()));
    const freshUrl = new URL(window.location.href);
    freshUrl.searchParams.set('__ws_asset_refresh', String(Date.now()));
    window.location.replace(freshUrl.toString());
  } catch {
    // Storage can be unavailable in restricted browser contexts. A normal
    // reload is still safer than asking every user to uninstall the PWA.
    window.location.reload();
  }
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary:', error, info);
    if (isStaleAssetError(error)) {
      recoverFromStaleAsset();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAF9F6] text-[#171716]">
          <div className="max-w-md w-full p-8 rounded-xl bg-white border border-black/10 space-y-4">
            <h1 className="text-xl font-semibold">Algo salió mal</h1>
            <p className="text-sm text-neutral-600 leading-relaxed">
              No se pudo completar la operación solicitada. Recarga la página o verifica tu sesión e inténtalo de nuevo.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[42px] px-5 py-2.5 text-sm font-medium rounded-lg bg-[#171716] text-white hover:bg-neutral-800 cursor-pointer"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
