# Security Specification & Payload-First Verification

## 1. Data Invariants
1. User private PII (`/users/{userId}/private/profile`) is readable and writable exclusively by the owning verified user (`request.auth.uid == userId && email_verified == true`) or a verified admin.
2. User studio preferences (`/users/{userId}/preferences/studio`) and recording metadata (`/users/{userId}/recordings/{recordingId}`) enforce `uid == request.auth.uid` / `ownerId == request.auth.uid`, immutable ownership, and server-side timestamp checks (`request.time`).
3. Global studio configuration (`/studio_config/global`) is writable strictly by verified admins (`alaseeri07@gmail.com` with `email_verified == true` or registered in `/admins/{uid}`).
4. Admin registry (`/admins/{userId}`) cannot be self-created or mutated by non-admin users.
5. Every string and numeric field is bounded with explicit type and size constraints, and every write enforces exact allowed keys (`hasOnly` + `affectedKeys().hasOnly()`).

## 2. Adversarial Payloads Tested ("Dirty Dozen")
1. Unauthenticated write to `/users/u1/recordings/rec_1` -> `PERMISSION_DENIED`
2. Spoofed `ownerId` (`ownerId: "victim_uid"`) on create in `/users/attacker/recordings/rec_1` -> `PERMISSION_DENIED`
3. Unverified email claim (`email: "alaseeri07@gmail.com", email_verified: false`) attempting `/studio_config/global` write -> `PERMISSION_DENIED`
4. Shadow/ghost field injection (`isAdmin: true`) on `/users/u1/private/profile` -> `PERMISSION_DENIED`
5. Self-promotion write to `/admins/{myUid}` by standard user -> `PERMISSION_DENIED`
6. Cross-user PII read on `/users/victim/private/profile` by non-owner non-admin -> `PERMISSION_DENIED`
7. Oversized title (`title.size() > 200`) or oversized notes (`notes.size() > 2000`) -> `PERMISSION_DENIED`
8. Client-forged `createdAt` timestamp (`createdAt != request.time`) on create -> `PERMISSION_DENIED`
9. Mutation of immutable `ownerId` or `createdAt` during update -> `PERMISSION_DENIED`
10. Invalid document ID (`id` containing spaces or `> 128` chars) -> `PERMISSION_DENIED`
11. Invalid enum value (`bitrate: 999999` or `defaultExportFormat: "exe"`) -> `PERMISSION_DENIED`
12. Unprotected collection wildcard read/list across `/users/{any}/recordings` -> `PERMISSION_DENIED`
