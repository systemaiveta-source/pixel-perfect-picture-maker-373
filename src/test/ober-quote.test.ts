import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  OBER_MERCHANT_UNAVAILABLE_CODE, OBER_MERCHANT_UNAVAILABLE_MESSAGE, OberMerchantUnavailableError,
  isOberMerchantUnavailableError, isOberMerchantUnavailablePayload,
} from '../utils/oberQuote';

describe('Ober: comercio sin punto de recogida', () => {
  test('el código estable identifica al comercio no configurado', () => {
    expect(isOberMerchantUnavailablePayload({ error: 'x', code: OBER_MERCHANT_UNAVAILABLE_CODE })).toBe(true);
    expect(isOberMerchantUnavailableError(new OberMerchantUnavailableError())).toBe(true);
    expect(new OberMerchantUnavailableError().message).toBe(
      'Este comercio no está recibiendo pedidos de Ober en este momento. Puedes intentar realizar tu pedido con el método de envío del comercio.',
    );
  });

  test('los errores de conexión o del proveedor no se convierten en ese aviso', () => {
    expect(isOberMerchantUnavailablePayload({ error: 'OBER no está disponible para calcular la tarifa en este momento.' })).toBe(false);
    expect(isOberMerchantUnavailablePayload({ error: OBER_MERCHANT_UNAVAILABLE_MESSAGE })).toBe(false);
    expect(isOberMerchantUnavailablePayload({ error: 'x', code: 'provider_unavailable' })).toBe(false);
    expect(isOberMerchantUnavailablePayload(null)).toBe(false);
    expect(isOberMerchantUnavailableError(new Error(OBER_MERCHANT_UNAVAILABLE_MESSAGE))).toBe(false);
  });

  test('la función de cotización usa el mismo código solo una vez (comercio sin ubicación)', () => {
    const source = readFileSync(new URL('../../supabase/functions/quote-ober-delivery/index.ts', import.meta.url), 'utf8');
    expect(source.split(`"${OBER_MERCHANT_UNAVAILABLE_CODE}"`).length - 1).toBe(1);
    expect(source).toContain(OBER_MERCHANT_UNAVAILABLE_MESSAGE);
  });
});
