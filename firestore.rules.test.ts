/**
 * Security Rules Verification Suite (Dirty Dozen Payloads)
 * Documents and validates the 12 adversarial payloads against firestore.rules.
 */
export const DIRTY_DOZEN_CASES = [
  {
    id: 'shadow-field-profile',
    target: 'profiles/userA',
    description: 'Injecting undeclared isAdmin: true field on profile create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'self-plan-escalation',
    target: 'profiles/userA',
    description: 'Creating profile with plan: "business" instead of "free"',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'unsuspend-own-store',
    target: 'stores/store-a',
    description: 'Suspended owner attempting to update store.status back to active',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'email-spoofing-admin',
    target: 'activity_logs',
    description: 'Reading activity_logs with admin email but email_verified: false',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'cross-tenant-product-create',
    target: 'products/p1',
    description: 'User A creating product pointing to User B storeId',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'owner-uid-reassignment',
    target: 'stores/store-a',
    description: 'Updating store.ownerUid to hijack or transfer ownership',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'id-poisoning',
    target: 'products/../../etc/passwd',
    description: 'Document ID exceeding 128 chars or failing ^[a-zA-Z0-9_\\-]+$',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'value-poisoning-product',
    target: 'products/p1',
    description: 'Updating product.name with >120 char string or boolean',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'blanket-order-list',
    target: 'orders',
    description: 'Unauthenticated or foreign user listing orders containing customer PII',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'foreign-profile-read',
    target: 'profiles/userB',
    description: 'User A reading private PII profile of User B',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'timestamp-forgery',
    target: 'stores/store-a',
    description: 'Creating store with client-forged createdAt != request.time',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'terminal-order-tampering',
    target: 'orders/ord-1',
    description: 'Owner updating order status after it reached completed',
    expected: 'PERMISSION_DENIED',
  },
] as const;
