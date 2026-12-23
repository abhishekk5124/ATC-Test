# Security Specification

## 1. Data Invariants
1. **Admin PII Isolation**: Admin `email` is stored exclusively in `/admins/{adminUid}` and is readable/writable only by `request.auth.uid == adminUid` with `email_verified == true`.
2. **Institute Ownership**: `/institutes/{adminUid}` can only be created/updated by the matching verified Google-authenticated admin.
3. **No Public Test Key or Answer Enumeration**: `/tests` is readable/listable exclusively by its owning `adminUid`. `/testSchedule` exposes only lightweight metadata for `published` tests (never `securityKey`, questions, or answers). `/examPapers/{securityKey}` and `/examSolutions/{securityKey}` prohibit `list` queries so keys cannot be enumerated.
4. **Attempt Key Binding & Hold Lock**: A student creating an `/attempts/{attemptId}` must provide a `securityKey` that exists in `/examPapers/{securityKey}` and matches its `testId` and `adminUid`. Once `isHeld == true` is recorded, only the owning authenticated admin may clear `isHeld` back to `false` (grant OK). Students cannot list attempts (only admins can list their own `adminUid`'s attempts).
5. **Terminal State Lock**: Once an attempt reaches `status == 'submitted'`, students cannot modify answers, score, or status. Only the owning admin may adjust or delete records.
6. **Strict Schema & Size Bounds**: Every write validates required/allowed keys (`hasAll` + `hasOnly`), field types, string `.size()`, numeric ranges, and regex-validated IDs (`^[a-zA-Z0-9_\-]+$`).

## 2. Adversarial Test Scenarios ("Dirty Dozen")
1. Unauthenticated `list` on `/admins` -> DENIED.
2. Authenticated non-owner `get` on `/admins/{otherUid}` -> DENIED.
3. Unauthenticated `list` on `/tests` -> DENIED.
4. Authenticated admin `get` on `/tests/{otherAdminsTest}` -> DENIED.
5. Unauthenticated `list` on `/examPapers` -> DENIED (prevents key scraping).
6. Unauthenticated `list` on `/examSolutions` -> DENIED (prevents answer scraping).
7. Unauthenticated `list` on `/attempts` -> DENIED (prevents student PII scraping).
8. Student creating attempt with bogus/non-existent `securityKey` -> DENIED (`exists` check fails).
9. Student creating attempt with forged `isHeld: true` or `status: 'submitted'` -> DENIED.
10. Student updating a held attempt (`existing().isHeld == true`) to set `isHeld: false` -> DENIED (only admin can resume).
11. Student updating a submitted attempt (`existing().status == 'submitted'`) to change `score` or `answers` -> DENIED.
12. Shadow field injection (`isAdmin: true` or `ghostField: 1`) on `/institutes`, `/tests`, `/attempts` -> DENIED (`hasOnly` check).

## 3. Client-Side Content Safeguards
- HTML question/option/explanation markup is sanitized via `DOMPurify` with an explicit tag/attribute allowlist.
- All image URLs (`logoUrl`, `img_src`) are restricted to `http:` and `https:` schemes.
- CSV result sheet exports escape formulas (`=`, `+`, `-`, `@`, `\t`, `\r`) to neutralize spreadsheet injection.
