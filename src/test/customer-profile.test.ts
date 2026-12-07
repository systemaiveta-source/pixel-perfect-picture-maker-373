import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  getProfilePurchaseActivity,
  normalizeCustomerProfileContact,
  resolveCheckoutContact,
} from '../utils/customerProfile';
import type { OrderCustomerDetails } from '../utils/catalogHelpers';

const emptyCheckout: OrderCustomerDetails = {
  name: '', phone: '', address: 'Barrio Central', paymentMethod: '', notes: '',
};

test('profile name and phone remain optional and reuse the existing nullable phone field', () => {
  assert.deepEqual(normalizeCustomerProfileContact({ name: '  ', phone: '' }), {
    ownerName: 'Usuario', whatsappNumber: null,
  });
});

test('profile contact trims valid values and rejects an invalid non-empty phone', () => {
  assert.deepEqual(normalizeCustomerProfileContact({ name: '  Ana Torres  ', phone: ' +505 8888 8888 ' }), {
    ownerName: 'Ana Torres', whatsappNumber: '+505 8888 8888',
  });
  assert.throws(() => normalizeCustomerProfileContact({ name: '', phone: '123' }), /teléfono válido/);
});

test('authenticated checkout prioritizes the saved profile and preserves the rest of the order', () => {
  const resolved = resolveCheckoutContact(
    { ...emptyCheckout, name: 'Nombre temporal', phone: '1111111' },
    { name: 'Ana Torres', phone: '+505 8888 8888' },
    { name: 'Invitado local', phone: '9999999' },
  );
  assert.equal(resolved.name, 'Ana Torres');
  assert.equal(resolved.phone, '+505 8888 8888');
  assert.equal(resolved.address, 'Barrio Central');
});

test('guest checkout keeps the existing editable device contact fallback', () => {
  const resolved = resolveCheckoutContact(emptyCheckout, null, { name: 'Invitado', phone: '8888 8888' });
  assert.equal(resolved.name, 'Invitado');
  assert.equal(resolved.phone, '8888 8888');
  assert.deepEqual(resolveCheckoutContact(emptyCheckout, null, null), emptyCheckout);
});

test('admin purchase activity matches local or country-prefixed snapshots without mixing customers', () => {
  const profile = { whatsappNumber: '8888 8888', countryCode: '+505' };
  const orders = [
    { customerPhone: '50588888888', createdAt: '2026-12-01T10:00:00Z' },
    { customerPhone: '88888888', createdAt: '2026-12-03T10:00:00Z' },
    { customerPhone: '50577777777', createdAt: '2026-12-06T10:00:00Z' },
  ];
  assert.deepEqual(getProfilePurchaseActivity(profile, orders), {
    orderCount: 2, lastOrderAt: '2026-12-03T10:00:00Z',
  });
  assert.deepEqual(getProfilePurchaseActivity({ whatsappNumber: '', countryCode: '+505' }, orders), {
    orderCount: 0, lastOrderAt: null,
  });
});
