# Security Specification & Payload TDD — Global Study Visa

## 1. Data Invariants
1. **Global Default Deny**: Any unmatched path in Firestore must reject all reads and writes.
2. **Admin Verification**: Administrative operations require `request.auth != null && request.auth.token.email_verified == true` AND either the bootstrapped admin email (`mailtoajaygaur@gmail.com`) or an active document in `/admins/{request.auth.uid}` (with `list` operations strictly checking the verified token email or `resource.data.ownerUid == request.auth.uid` with zero `exists()`/`get()` calls).
3. **PII Protection (`/applicants`, `/applicantEvents`, `/emailNotifications`)**:
   - No unauthenticated `get` or `list` reads are permitted on any collection containing student PII (`email`, `phone`, `fullName`).
   - Verified non-admin users may only `get` or `list` records where `resource.data.ownerUid == request.auth.uid` (or `recipientOwnerUid == request.auth.uid`).
4. **Immutable Audit Integrity**:
   - `createdAt` must equal `request.time` on creation and must never change on update.
   - `applicantId`, `eventId`, and `notificationId` must match their path variables and remain immutable.
   - `/emailNotifications` documents cannot be modified after creation (`allow update: if false`).
5. **Public Submission Isolation (`/applicantEvents`)**:
   - Public visitors submitting portal actions may only `create` valid `/applicantEvents/{eventId}` documents with `syncedToApplicant == false`, `createdAt == request.time`, strict schema keys (`hasAll` + `hasOnly`), and `ownerUid` matching either `''` (when unauthenticated) or `request.auth.uid` (when authenticated).
   - Unauthenticated visitors cannot `get`, `list`, `update`, or `delete` any `/applicantEvents` or `/applicants` documents.
6. **Size & Type Hardening**:
   - Every string field has explicit `min` and `max` `.size()` bounds matching `firebase-blueprint.json`.
   - Every path ID variable passes `isValidId(id)` (`<= 128` chars, `^[a-zA-Z0-9_-]+$`).

---

## 2. The "Dirty Dozen" Adversarial Test Payloads

1. **Unauthenticated PII Read (`GET /applicants/app_01`)**: Anonymous client tries to read an applicant profile -> `PERMISSION_DENIED`.
2. **Unauthenticated Collection Scrape (`LIST /applicantEvents`)**: Anonymous client queries all student submissions -> `PERMISSION_DENIED`.
3. **Email Spoofing Escalation**: Signed-in user with `email: "mailtoajaygaur@gmail.com"` and `email_verified: false` attempts admin list/write -> `PERMISSION_DENIED`.
4. **Cross-Tenant PII Snooping**: Authenticated student `uid_A` attempts `GET /applicants/app_B` where `ownerUid == "uid_B"` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: Public event creation includes `"isVerified": true` or `"role": "admin"` -> `PERMISSION_DENIED`.
6. **Self-Assigned Admin Escalation (`CREATE /admins/uid_attacker`)**: Non-admin user attempts to create `/admins/uid_attacker` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/applicantEvents/bad..id$123` or 200-char ID -> `PERMISSION_DENIED`.
8. **Backdated Timestamp Tampering**: Creating `/applicantEvents/ev_1` with a client-forged `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Pre-Synced Event Spoofing**: Public event creation sets `syncedToApplicant: true` -> `PERMISSION_DENIED`.
10. **Denial-of-Wallet Oversized String**: Public event sets `details` to 5,000 characters (exceeds 1,600 limit) -> `PERMISSION_DENIED`.
11. **Identity Hijacking on Create**: Authenticated student `uid_A` creates `/applicantEvents/ev_2` with `ownerUid: "uid_B"` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering (`UPDATE /emailNotifications/notif_1`)**: Even an admin attempts to overwrite a historical email notification audit entry -> `PERMISSION_DENIED`.
