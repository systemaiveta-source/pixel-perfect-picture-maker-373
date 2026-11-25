# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Identity Isolation**: A `Profile` document at `/profiles/{uid}` is readable and writable only by `request.auth.uid == uid` (or platform admin), and users cannot escalate `plan` or override `status: 'suspended'`.
2. **Store Ownership**: A `Store` at `/stores/{storeId}` has an immutable `ownerUid == request.auth.uid` set at creation. No user can create, edit, or delete another user's store.
3. **Master Gate Sync**: `StoreSettings`, `Category`, and `Product` mutations verify both `incoming().ownerUid == request.auth.uid` and `get(/databases/$(database)/documents/stores/$(storeId)).data.ownerUid == request.auth.uid`.
4. **PII Protection on Orders**: `Order` and `OrderItem` documents contain customer names, phones, and addresses. Reading, listing, updating, or deleting orders is strictly restricted to `resource.data.ownerUid == request.auth.uid` or `isAdmin()`.
5. **Terminal State Locking**: Once an `Order` reaches `completed` or `cancelled`, non-admin updates are rejected.
6. **Immutable Audit Logs**: `ActivityLog` entries cannot be updated or deleted by any client.

## 2. The "Dirty Dozen" Payloads
1. **Shadow Field Injection on Profile**: `{ uid: "u1", ..., isAdmin: true }` -> Rejected (`hasOnly` check).
2. **Self-Plan Escalation on Profile Create**: `{ uid: "u1", plan: "business", ... }` -> Rejected (`plan == 'free'` required on create).
3. **Unsuspending Own Store**: `{ status: "active" }` by owner when existing `status == "suspended"` -> Rejected (`affectedKeys` excludes `status`).
4. **Email Spoofing**: `request.auth.token.email == "nexoinfo.ai@gmail.com"` with `email_verified: false` -> Rejected (`email_verified == true` enforced).
5. **Cross-Tenant Product Creation**: User A creating a product with `storeId: "user-b-store"` -> Rejected (Master Gate `get(store).data.ownerUid == request.auth.uid` fails).
6. **OwnerUid Reassignment**: Updating `store.ownerUid` to another UID -> Rejected (`incoming().ownerUid == existing().ownerUid`).
7. **ID Poisoning**: Document ID > 128 chars or containing `../` -> Rejected (`isValidId` regex + size limit).
8. **Type/Size Value Poisoning**: Updating `product.name` to a 5,000-character string or boolean -> Rejected (`isValidProduct` size/type checks).
9. **Blanket Query Scraping on Orders**: Unauthenticated or non-owner `list` on `/orders` -> Rejected (`resource.data.ownerUid == request.auth.uid`).
10. **PII Read on Foreign Profile**: User A reading `/profiles/userB` -> Rejected (`uid == request.auth.uid` check).
11. **Timestamp Forgery**: Creating a store with backdated `createdAt` instead of `request.time` -> Rejected (`createdAt == request.time`).
12. **Terminal Order Tampering**: Updating a `completed` order back to `pending` as store owner -> Rejected (Terminal state lock).
