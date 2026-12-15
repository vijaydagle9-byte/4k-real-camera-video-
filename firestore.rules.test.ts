/**
 * Security Rules Verification Specification for Aperture Pro Cloud Vault.
 * Documents the 12 Dirty Dozen adversarial payloads that MUST evaluate to PERMISSION_DENIED.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  actorUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Unauthenticated capture create',
    operation: 'create',
    path: '/users/user_a/captures/cap_01',
    actorUid: null,
    emailVerified: false,
    payload: { ownerId: 'user_a', title: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email user profile write',
    operation: 'create',
    path: '/users/user_a',
    actorUid: 'user_a',
    emailVerified: false,
    payload: { ownerId: 'user_a', displayName: 'Creator', storageTier: 'studio' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user preset injection',
    operation: 'create',
    path: '/users/user_a/presets/preset_01',
    actorUid: 'user_b',
    emailVerified: true,
    payload: { ownerId: 'user_b', name: 'Hijack' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Mismatched ownerId field inside owned path',
    operation: 'create',
    path: '/users/user_a/captures/cap_02',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { ownerId: 'user_b', title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Orphaned subcollection create without parent user document',
    operation: 'create',
    path: '/users/user_orphan/presets/preset_01',
    actorUid: 'user_orphan',
    emailVerified: true,
    payload: { ownerId: 'user_orphan', name: 'Orphan LUT' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection (isAdmin)',
    operation: 'create',
    path: '/users/user_a/presets/preset_02',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { ownerId: 'user_a', name: 'Valid', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Invalid document ID poisoning',
    operation: 'create',
    path: '/users/user_a/captures/invalid$id..drop',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { ownerId: 'user_a', title: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'String length exhaustion on aiNotes',
    operation: 'update',
    path: '/users/user_a/captures/cap_01',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { aiNotes: 'X'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unbounded palette array (> 5 entries)',
    operation: 'create',
    path: '/users/user_a/captures/cap_03',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { palette: Array.from({ length: 12 }, () => '#ffffff') },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Client-forged createdAt / updatedAt mutation',
    operation: 'update',
    path: '/users/user_a/captures/cap_01',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { createdAt: '1999-01-01T00:00:00Z', title: 'Forged' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value type poisoning on isFavorite update',
    operation: 'update',
    path: '/users/user_a/captures/cap_01',
    actorUid: 'user_a',
    emailVerified: true,
    payload: { isFavorite: 'yes' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user vault list scraping',
    operation: 'list',
    path: '/users/user_a/captures',
    actorUid: 'user_b',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
