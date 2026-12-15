# Security Specification — Aperture Pro Cloud Vault

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document under `/users/{userId}` and its subcollections (`settings`, `presets`, `captures`) belongs exclusively to `userId == request.auth.uid`, with verified email (`request.auth.token.email_verified == true`).
2. **Master Gate Sync**: Every subcollection write (`settings`, `presets`, `captures`) requires that the parent `/users/{userId}` document exists and its `ownerId == request.auth.uid`.
3. **Immutable Identity & Timestamps**: `ownerId` and `createdAt` can never change after creation; `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
4. **No Shadow Fields or Payload Bloat**: All documents enforce `keys().hasAll(...) && keys().hasOnly(...)` on create, explicit `affectedKeys().hasOnly(...)` action branches on update, strict `.size()` bounds on every string and array (`palette.size() <= 5`), and `isValidId()` on all document path IDs.
5. **Zero PII Storage**: No email addresses, phone numbers, or street addresses are persisted in Firestore documents.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Create**: Anonymous caller tries to create `/users/u1/captures/cap1`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` tries to create `/users/u1`.
3. **Cross-User Identity Spoof**: User `u2` tries to create `/users/u1/presets/p1` with `ownerId: "u2"`.
4. **Mismatched Owner Field**: User `u1` tries to create `/users/u1/captures/cap1` with `ownerId: "u2"`.
5. **Orphaned Subcollection Write**: User `u1` tries to create `/users/u1/presets/p1` before `/users/u1` exists.
6. **Shadow Field Injection**: User `u1` adds ghost field `isAdmin: true` to `/users/u1/presets/p1`.
7. **ID Poisoning**: User `u1` creates `/users/u1/captures/bad..id$1500chars` failing `isValidId`.
8. **String Size Exhaustion**: User `u1` sets `aiNotes` to a 5000-character string (`> 400`).
9. **Array Bloat**: User `u1` sets `palette` on capture to 25 strings (`> 5`).
10. **Immutable Timestamp Tampering**: User `u1` updates `/users/u1/captures/cap1` and modifies `createdAt` or uses a client-forged `updatedAt != request.time`.
11. **Value Poisoning on Allowed Update Field**: User `u1` updates `isFavorite` on capture to string `"yes"` instead of boolean.
12. **Unauthorized Cross-User List**: User `u2` queries `/users/u1/captures` attempting to list another creator's vault.
