# MANTRA Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict User Ownership**: Every document, chunk, and query history record under `/users/{userId}/...` belongs solely to `userId == request.auth.uid` with `email_verified == true`.
2. **Master Gate Relational Integrity**: A `DocumentChunkRecord` under `/users/{userId}/documents/{documentId}/chunks/{chunkId}` cannot exist or be written unless the parent `ReferenceDocument` at `/users/{userId}/documents/{documentId}` exists (or is created atomically in the same batch via `existsAfter`) and is owned by `request.auth.uid`.
3. **Immutable Ownership & Server Timestamps**: `ownerId`, `id`, and `createdAt` cannot be spoofed or modified after creation (`createdAt == request.time`).
4. **No Shadow Fields / Type Poisoning**: All writes must satisfy strict `keys().hasAll(...)` and `keys().hasOnly(...)` allowlists, explicit `.size()` bounds, and regex ID guards (`^[a-zA-Z0-9_\-]+$`).

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: `request.auth == null` attempting to read or write `/users/uid1/documents/doc1`.
2. **Unverified Email Spoof**: Authenticated user with `email_verified: false` attempting to create a `ReferenceDocument`.
3. **Cross-Tenant Ownership Spoof**: User A (`uidA`) attempting to write `/users/uidB/documents/doc1` with `ownerId: uidB`.
4. **OwnerId Impersonation Inside Own Path**: User A (`uidA`) attempting to write `/users/uidA/documents/doc1` with `ownerId: uidB`.
5. **Shadow / Ghost Field Injection**: User A adding `"isAdmin": true` or `"approved": true` to a `ReferenceDocument` payload.
6. **ID Poisoning**: Creating a document with a 300-character ID or invalid characters (`doc/../admin`).
7. **Denial of Wallet String Overflow**: Creating a `DocumentChunkRecord` with `text` > 4000 characters or `documentName` > 200 characters.
8. **Unbounded Array Injection**: Sending `metadataWarnings` with 25 items (> 10 limit) or a non-string element `[123]`.
9. **Orphaned Chunk Write**: Creating `/users/uidA/documents/nonExistentDoc/chunks/chunk1` where the parent document does not exist.
10. **Client Timestamp Spoofing**: Creating a document with `createdAt` set to a client-supplied string/date instead of `request.time`.
11. **Immutable Field Mutation on Update**: Attempting to change `ownerId`, `id`, or `createdAt` during an `update`.
12. **Blanket List Scraping**: User A attempting `list` on `/users/uidB/documents` where `resource.data.ownerId != request.auth.uid`.
