# HireMe Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **User Role Isolation**: Self-registered users in `/users/{userId}` can only create `role: "company"` and `status: "active"`. Only Super Admin (`mdrimon01889@gmail.com` with verified email or `/admins/{uid}`) can escalate roles or list all users.
2. **Job Ownership & Lifecycle**: A job in `/jobs/{jobId}` belongs exclusively to `companyId == request.auth.uid`. Once `status == "purged"`, no non-admin updates are permitted (terminal state lock).
3. **Candidate CV Privacy (PII Isolation)**: Public candidates can `create` an application under `/jobs/{jobId}/applications/{appId}` ONLY when the parent job exists and has `status == "published"`. Public candidates can NEVER `get`, `list`, `update`, or `delete` any application.
4. **Anti-Score Spoofing**: Public candidate submissions MUST have `status == "submitted"`, `aiScore == 0`, `aiRank == 0`, `mockScore == 0`, `integrityScore == 0`, and `interviewId == ""`.
5. **Mock Interview Integrity**: Candidates with a valid token ID can submit answers ONLY while `status` is `pending` or `in_progress`, and ONLY modifying `answers`, `securityTelemetry`, `status`, `updatedAt`. Once `submitted` or `evaluated`, candidate writes are permanently blocked.
6. **Immutable Audit Trail**: `/email_dispatches/{dispatchId}` cannot be updated after creation.
7. **Super Admin Exclusive Controls**: `/system_settings/{settingId}` writes and `/admins/{userId}` writes are strictly restricted to verified Super Admins.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Self-Admin Escalation**: `POST /users/{uid}` with `{ role: "super_admin" }`
2. **Ghost Field Injection**: `POST /jobs/{jobId}` with extra field `{ isVerifiedFeatured: true }`
3. **Spoofed AI Score on CV Drop**: `POST /jobs/{jobId}/applications/{appId}` with `{ aiScore: 99, status: "shortlisted" }`
4. **Cross-Company CV Read**: Company B attempts `GET /jobs/{companyAJobId}/applications/{appId}`
5. **Unauthenticated Job Scraping**: Anonymous user attempts `LIST /jobs`
6. **Application to Closed Job**: Candidate submits CV to a job with `status: "completed"`
7. **Post-Submit Interview Tampering**: Candidate updates `/interviews/{id}` after `status == "submitted"`
8. **Candidate AI Report Injection**: Candidate writes `aiReport: { overallScore: 100 }` during exam update
9. **ID Poisoning**: Creating a document with a 200-character or slash-containing document ID
10. **Timestamp Spoofing**: Creating a job with backdated `createdAt` not equal to `request.time`
11. **Unverified Admin Email Spoof**: Token claiming admin email with `email_verified: false`
12. **Terminal State Resurrection**: Non-admin company modifying a `status: "purged"` job back to `"published"`
