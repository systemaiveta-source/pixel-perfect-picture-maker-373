import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sanitizePhoneDigits } from '../utils/catalogHelpers';

test('sanitizes a formatted WhatsApp number without changing its digits', () => {
  assert.equal(sanitizePhoneDigits('+505 8888-1234'), '50588881234');
});

test('missing phone values use the same fallback as an empty phone', () => {
  const fallback = sanitizePhoneDigits('');
  assert.equal(sanitizePhoneDigits(null), fallback);
  assert.equal(sanitizePhoneDigits(undefined), fallback);
  assert.match(fallback, /^\d+$/);
});