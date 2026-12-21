/**
 * Stable signal for "this store has no usable Ober pickup point".
 * The quote function returns it as `code`; the checkout shows a calm notice
 * instead of an error. Provider outages never use this code.
 */
export const OBER_MERCHANT_UNAVAILABLE_CODE = 'merchant_pickup_not_configured';

export const OBER_MERCHANT_UNAVAILABLE_MESSAGE =
  'Este comercio no está recibiendo pedidos de Ober en este momento. Puedes intentar realizar tu pedido con el método de envío del comercio.';

export class OberMerchantUnavailableError extends Error {
  readonly code = OBER_MERCHANT_UNAVAILABLE_CODE;
  constructor() {
    super(OBER_MERCHANT_UNAVAILABLE_MESSAGE);
    this.name = 'OberMerchantUnavailableError';
  }
}

/** True only when the quote response carries the stable code; the text is never matched. */
export function isOberMerchantUnavailablePayload(payload: unknown): boolean {
  return Boolean(payload) && typeof payload === 'object'
    && (payload as { code?: unknown }).code === OBER_MERCHANT_UNAVAILABLE_CODE;
}

export function isOberMerchantUnavailableError(error: unknown): boolean {
  return error instanceof OberMerchantUnavailableError;
}
