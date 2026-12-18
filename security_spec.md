# HireMe Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **User Role Isolation**: Self-registered users in `/users/{userId}` can only create `role: "company"` and `status: "active"`. Only Super Admin (`mdrimon01889@gmail.com`, `humaira.n@uttarauniversity.edu.bd` with verified email or `/admins/{uid}`) can escalate roles or list all users.
2. **Strict Sequential Job Lifecycle & Ownership**: A job in `/jobs/{jobId}` belongs exclusively to `companyId == request.auth.uid`. Valid non-admin lifecycle transitions follow the strict hiring state machine:
   - `draft` ↔ `published` (job specification editable ONLY in `draft` or `published`)
   - `published` → `screening` (closes Public CV Drop Portal for AI screening)
   - `screening` → `published` (optional reopen before any mock interview starts)
   - `screening` → `mock_interview` (permanently locks Public CV Drop Portal — NEVER reversible to `published`/`draft`/`screening`)
   - `mock_interview` → `final_interview` (Final Interview Invites & Post-Mock Polite Updates)
   - `published | screening | mock_interview | final_interview` → `completed` (closes hiring, starts 24h purge timer)
   - `completed` → `purged` (terminal lock — no non-admin updates permitted)
3. **Candidate CV Privacy & Intake Lock (PII Isolation)**: Public candidates can `create` an application under `/jobs/{jobId}/applications/{appId}` ONLY when the parent job exists and has `status == "published"`. Once a job enters `screening`, `mock_interview`, `final_interview`, `completed`, or `purged`, all new CV submissions are hard-rejected at the database layer. Public candidates can NEVER `get`, `list`, `update`, or `delete` any application.
4. **Anti-Score Spoofing**: Public candidate submissions MUST have `status == "submitted"`, `aiScore == 0`, `aiRank == 0`, `mockScore == 0`, `integrityScore == 0`, and `interviewId == ""`.
5. **Atomic Mock Interview Gate (Pillar 7 `getAfter()`)**: Creating a mock interview in `/interviews/{interviewId}` requires the referenced application to exist AND requires `getAfter(/jobs/{jobId}).data.status == "mock_interview"`. It is mathematically impossible to issue a mock interview while the parent job is still accepting CVs (`published`) or in `draft`/`final_interview`/`completed`/`purged`.
6. **Mock Interview Exam Integrity**: Candidates with a valid token ID can submit answers ONLY while `status` is `pending` or `in_progress` AND the parent job is NOT `purged`, modifying ONLY `answers`, `securityTelemetry`, `status`, `startedAt`, `submittedAt`, `updatedAt`. Once `submitted` or `evaluated`, candidate writes are permanently blocked.
7. **Final Interview Audit Trail**: `/email_dispatches/{dispatchId}` cannot be updated after creation, and creation requires owning the parent job while its status (after batch commit) is in `["mock_interview", "final_interview", "completed"]`.
8. **Super Admin Exclusive Controls**: `/system_settings/{settingId}` writes and `/admins/{userId}` writes are strictly restricted to verified Super Admins.
9. **Candidate Status Tracker & Duplicate Guard Isolation**: `/application_statuses/{statusToken}` permits `get` only on 24–64 char unguessable tokens, strictly blocks `list`, and stores zero PII (`jobTitle`, `companyName`, `stageLabel`, `updatedAt`). `/application_locks/{lockKey}` denies all client reads/writes (`allow read, write: if false`).
10. **Interview Expiration Window & Recruiter-Only Overrides**: Candidates cannot transition an interview whose `expiresAt` has passed (`request.time <= existing().expiresAt`) or extend `expiresAt`. Only the owning company or admin may edit `reviewerNote` and `manualOverride`.

## 2. Adversarial Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Self-Admin Escalation**: `POST /users/{uid}` with `{ role: "super_admin" }`
2. **Ghost Field Injection**: `POST /jobs/{jobId}` with extra field `{ isVerifiedFeatured: true }`
3. **Spoofed AI Score on CV Drop**: `POST /jobs/{jobId}/applications/{appId}` with `{ aiScore: 99, status: "shortlisted" }`
4. **Cross-Company CV Read**: Company B attempts `GET /jobs/{companyAJobId}/applications/{appId}`
5. **Unauthenticated Job Scraping**: Anonymous user attempts `LIST /jobs`
6. **Late CV Drop After Intake Closed / Mock Interviews Started**: Candidate submits CV to a job in `screening`, `mock_interview`, `final_interview`, or `completed`
7. **Post-Submit Interview Tampering**: Candidate updates `/interviews/{id}` after `status == "submitted"`
8. **Candidate AI Report Injection**: Candidate writes `aiReport: { overallScore: 100 }` during exam update
9. **ID Poisoning**: Creating a document with a 200-character or slash-containing document ID
10. **Timestamp Spoofing**: Creating a job with backdated `createdAt` not equal to `request.time`
11. **Unverified Admin Email Spoof**: Token claiming admin email with `email_verified: false`
12. **Terminal State Resurrection**: Non-admin company modifying a `status: "purged"` job back to `"published"`
13. **Reopening CV Intake After Mock Interviews Started**: Non-admin company updating a `status: "mock_interview"` job back to `"published"` or `"draft"`
14. **Mock Interview Creation While CV Portal Still Open**: Company creating `/interviews/{id}` while parent job remains `status: "published"` (violates `getAfter(job).status == "mock_interview"`)
15. **Job Spec Tampering During Screening/Interviews**: Non-admin company editing `requiredSkills` or `title` after job moved to `screening` or `mock_interview`
16. **Out-of-Order Final Interview Dispatch**: Company creating `/email_dispatches/{id}` for a `draft` or `published` job before mock interviews
17. **Candidate Listing Application Statuses**: Anonymous user attempts `LIST /application_statuses`
18. **Client Access to Duplicate Application Locks**: Client attempts `GET` or `CREATE` on `/application_locks/{lockKey}`
19. **Starting Expired Mock Interview**: Candidate updates `/interviews/{id}` to `in_progress` when `request.time > expiresAt`
20. **Candidate Injecting Recruiter Override on CV Drop**: Anonymous candidate submits `{ manualOverride: "promoted", reviewerNote: "Hire immediately" }`
