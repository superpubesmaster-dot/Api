# Security Specification & Threat Invariants

## 1. Data Invariants
1. **Identity & Verification**: Only authenticated users with verified emails (`request.auth.token.email_verified == true`) may read or write any application data.
2. **PII Isolation**: `/users/{userId}` documents contain developer emails and are strictly readable (`get`) and writable only when `userId == request.auth.uid`. Collection-wide `list` on `/users` is denied.
3. **Project Ownership**: Every `/projects/{projectId}` document belongs exclusively to `ownerId == request.auth.uid`. `ownerId` and `createdAt` are immutable.
4. **API Key Integrity**: Every `/apiKeys/{keyId}` document must reference an existing `/projects/{projectId}` owned by `request.auth.uid`. Only SHA-256 hashes (`^[a-f0-9]{64}$`) and masked prefixes are stored; `keyHash`, `keyPrefix`, `environment`, `projectId`, `ownerId`, and `createdAt` are immutable.
5. **Terminal Revocation**: Once an API key's `status` transitions to `'revoked'`, no further updates are permitted on that key document.
6. **Log & Ledger Immutability**: `/usageLogs/{logId}` and `/billingTransactions/{txId}` documents belong exclusively to `ownerId == request.auth.uid` and are append-only (`update` and `delete` denied).
7. **User Wallet Bounds**: `/users/{userId}` enforces non-negative bounded integers for `creditBalanceMicrodollars`, `monthlyTokenAllowance`, and `monthlyTokensUsed`, and initializes new users strictly on the `'developer'` tier with `0` balance and `50000` starter tokens.
8. **Single-Claim Founding Promo**: `/promos/first_year_free` enforces `maxClaims == 1` and terminal state locking once `status == 'claimed'`; upgrading `/users/{userId}` with `promoCode == 'FIRST_YEAR_FREE'` requires `getAfter(/promos/first_year_free).data.claimedByUid == request.auth.uid`.

## 2. Adversarial "Dirty Dozen" Payloads
1. **Shadow Field Injection on User Create**: `{ uid, email, displayName, plan: "developer", isAdmin: true, createdAt, updatedAt }` -> Rejected by `hasOnly(...)`.
2. **Cross-Tenant Project Read/List**: User B queries `/projects` without `where('ownerId', '==', uidB)` -> Rejected by `resource.data.ownerId == request.auth.uid`.
3. **Identity Spoofing on Project Create**: User A sets `ownerId: "user_b"` -> Rejected by `data.ownerId == request.auth.uid`.
4. **Orphaned API Key**: User A creates `/apiKeys/{id}` referencing nonexistent `projectId: "missing"` -> Rejected by `exists(...)` parent check.
5. **Cross-Tenant API Key Attach**: User A creates `/apiKeys/{id}` referencing User B's `projectId` -> Rejected by `get(project).data.ownerId == request.auth.uid`.
6. **Unverified Email Bypass**: Token has `email_verified: false` -> Rejected by `isVerifiedUser()`.
7. **Post-Revocation Resurrection**: User A updates `/apiKeys/{id}` from `status: "revoked"` back to `"active"` -> Rejected by `existing().status != 'revoked'`.
8. **Immutable Hash Tampering**: User A updates `keyHash` on an existing key -> Rejected by `affectedKeys().hasOnly(...)` action gates.
9. **Disallowed Model Injection**: `allowedModels: ["gemini-4-hydrogen", "malicious-model"]` -> Rejected by `allowedModels.hasOnly(['gemini-4-hydrogen', 'gemini-3.1-flash-lite'])`.
10. **ID Poisoning**: Document ID > 128 chars or containing `../` -> Rejected by `isValidId()`.
11. **Timestamp Forgery**: Client passes past/future `createdAt` instead of `serverTimestamp()` -> Rejected by `incoming().createdAt == request.time`.
12. **Usage Log Tampering**: User attempts `update` or `delete` on `/usageLogs/{logId}` -> Rejected by `allow update, delete: if false`.
