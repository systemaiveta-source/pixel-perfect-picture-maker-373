import { RefreshCw } from 'lucide-react';

interface RefreshScreenButtonProps {
  className?: string;
  compact?: boolean;
}

/** Explicit full-screen refresh for admin workspaces and their nested views. */
export function RefreshScreenButton({ className = '', compact = false }: RefreshScreenButtonProps) {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      aria-label="Actualizar pantalla"
      title="Actualizar pantalla"
      className={`min-h-[38px] inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-black/15 bg-white px-3 py-2 text-xs font-semibold text-[#171716] shadow-sm transition-colors hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${className}`}
    >
      <RefreshCw className="h-4 w-4" />
      {!compact && <span>Actualizar</span>}
    </button>
  );
}
