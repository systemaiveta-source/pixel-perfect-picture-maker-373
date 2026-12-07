// Canonical production origin for every auth redirect (recovery, device link).
// Never derive these from window.location: previews and legacy hosts are not
// in the Auth redirect allowlist and would send users to the wrong domain.
export const APP_ORIGIN = 'https://whatsshop.app';
export const PASSWORD_RESET_REDIRECT = `${APP_ORIGIN}/restablecer`;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizeEmail(value));
}

type RpcErrorLike = { code?: string | null; message?: string | null } | null | undefined;

/**
 * Separates a real authorization refusal from a temporary network/RPC failure.
 * Only 'denied' may end the session; 'temporary' must keep it and allow retry.
 */
export function classifyAccessError(error: RpcErrorLike): 'none' | 'denied' | 'temporary' {
  if (!error) return 'none';
  const code = String(error.code || '');
  const message = String(error.message || '').toLowerCase();
  if (code === '42501' || message.includes('no autorizado') || message.includes('permission denied')) return 'denied';
  return 'temporary';
}

/** Maps Supabase Auth errors to messages that reveal nothing about other accounts. */
export function authErrorMessage(error: unknown, fallback: string): string {
  const message = (error instanceof Error ? error.message : String((error as { message?: string })?.message || '')).toLowerCase();
  if (message.includes('invalid login credentials')) return 'El correo o la contraseña no coinciden. Si no recuerdas tu contraseña, usa «Olvidé mi contraseña».';
  if (message.includes('email not confirmed')) return 'Esta cuenta aún no está confirmada. Contacta al administrador.';
  if (message.includes('already registered') || message.includes('already been registered') || message.includes('user_already_exists')) return 'Este correo ya tiene una cuenta. Inicia sesión o usa «Olvidé mi contraseña»; no es necesario crear otra.';
  if (message.includes('rate limit') || message.includes('security purposes')) return 'Se alcanzó el límite temporal de solicitudes. Espera unos minutos e inténtalo una sola vez.';
  if (message.includes('session missing') || message.includes('session_not_found')) return 'El enlace de recuperación no es válido o ya venció. Solicita uno nuevo.';
  if (message.includes('different from the old') || message.includes('same_password')) return 'La nueva contraseña debe ser distinta de la anterior.';
  if (message.includes('weak') || message.includes('at least')) return 'La contraseña es demasiado débil. Usa al menos 8 caracteres.';
  if (message.includes('failed to fetch') || message.includes('network')) return 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.';
  return fallback;
}
