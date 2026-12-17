/**
 * MANTRA Firestore Security Rules Verification Spec (Dirty Dozen Adversarial Suite)
 * Documents expected PERMISSION_DENIED invariants verified against firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED' | 'ALLOW';
  rationale: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Read/Write',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'Global catch-all and isOwner() require request.auth != null.',
  },
  {
    id: 2,
    name: 'Unverified Email Spoof',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'isVerified() requires request.auth.token.email_verified == true.',
  },
  {
    id: 3,
    name: 'Cross-Tenant Write',
    targetPath: '/users/uidB/documents/doc1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'isOwner(userId) enforces request.auth.uid == userId.',
  },
  {
    id: 4,
    name: 'OwnerId Impersonation Inside Own Path',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'isValidReferenceDocument checks data.ownerId == request.auth.uid.',
  },
  {
    id: 5,
    name: 'Shadow Ghost Field Injection',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'data.keys().hasOnly(...) rejects unallowed keys such as isAdmin.',
  },
  {
    id: 6,
    name: 'Document ID Poisoning',
    targetPath: '/users/uidA/documents/invalid..id',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'isValidId() enforces regex ^[a-zA-Z0-9_\\-]+$ and length <= 128.',
  },
  {
    id: 7,
    name: 'String Size Overflow (Denial of Wallet)',
    targetPath: '/users/uidA/documents/doc1/chunks/chunk1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'isValidDocumentChunk enforces text.size() <= 4000 and bounded metadata.',
  },
  {
    id: 8,
    name: 'Unbounded Array Injection',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'metadataWarnings enforces size() <= 10 and string element checks.',
  },
  {
    id: 9,
    name: 'Orphaned Chunk Creation',
    targetPath: '/users/uidA/documents/missingDoc/chunks/chunk1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'Master Gate requires parent doc existence via exists() or existsAfter().',
  },
  {
    id: 10,
    name: 'Client Timestamp Spoofing',
    targetPath: '/users/uidA/queryHistory/q1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'allow create enforces incoming().createdAt == request.time.',
  },
  {
    id: 11,
    name: 'Immutable Field Mutation on Update',
    targetPath: '/users/uidA/documents/doc1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'allow update enforces affectedKeys().hasOnly(...) and immutable id/ownerId/createdAt.',
  },
  {
    id: 12,
    name: 'Blanket List Scraping Across Users',
    targetPath: '/users/uidB/documents',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    rationale: 'allow list requires isOwner(userId) && existing().ownerId == request.auth.uid.',
  },
];
