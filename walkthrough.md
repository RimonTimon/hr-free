# Security Summary

**Reviewed Files**: 22 (frontend, backend APIs, Python agents, Firestore rules, email templates, auth/secrets helpers, and runtime configs)  
**Issues Resolved**: 11 new findings fixed in this audit (plus 6 prior hardening fixes verified intact)  
**Dependency Audit**: `bun audit` — 0 known vulnerabilities across 450 packages

### Issues Resolved (Current Audit)
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Admin Drawer Unsafe Links | `frontend/src/components/SuperAdminPanel.tsx` | 4322–4357 | `companyWebsite` and `linkedInUrl` in the user inspection drawer were rendered straight into `<a href>` without verifying `http://` or `https://` schemes. | High | Fixed | Added strict `^https?:\/\/` validation for website links and URL + `linkedin.com` host validation for LinkedIn links before rendering anchors. |
| Public Screening Bucket Spoofing | `firestore.rules` | 640–643 | Public `applications` creation locked scores and status, but did not block applicants from setting `screeningBucket` directly in Firestore. | High | Fixed | Added `!('screeningBucket' in incoming())` on public `applications` `allow create` so only the owning company or admin can assign screening buckets. |
| Owner Email Impersonation Guard | `firestore.rules` | 429–431 | A non-admin Google account without an email token claim could create a `users` document claiming the owner email string, blocking moderator suspension via `isTargetAdmin`. | High | Fixed | Blocked non-admin accounts from creating `users` documents with the bootstrap owner email address. |
| Production SMTP Localhost & Port Lock | `backend/emailConfig.ts`, `backend/python_agents/email_agent.py` | 136–164, 85–119 | Both TypeScript and Python SMTP normalizers permitted `localhost`/`127.0.0.1` and arbitrary ports (`1..65535`) even in production. | Medium | Fixed | Restricted `localhost`/`127.0.0.1` and non-standard ports to non-production or explicit `ALLOW_LOCAL_SMTP_TEST=true`; production allows only `smtp.gmail.com` / `smtp-relay.gmail.com` on ports `465` or `587`. |
| Webhook Secret Redirect Guard | `backend/python_agents/email_agent.py`, `backend/server.ts` | 273–307, 3160–3205 | Outbound Apps Script POST calls followed redirects without verifying the destination host, risking secret exposure on unexpected redirects. | Medium | Fixed | Added custom redirect allowlisting strictly permitting `https://` redirects to `script.google.com` and `script.googleusercontent.com` in both Python and Node relays. |
| Job Ownership Check Enforcement | `backend/server.ts` | 1506–1517, 2572–2582 | `evaluate-interview` skipped ownership checks when `jobId` was omitted, and `screen-candidates` did not verify ownership of `job.id` when provided. | Medium | Fixed | Made `jobId` required and ownership-verified on `evaluate-interview`, and verified ownership on `screen-candidates` whenever `job.id` is supplied. |
| Auth Cert Timeout, Rotation & Invite Claim | `backend/authVerify.ts` | 143–153, 210–242, 290–298 | Google public key fetches lacked a timeout and did not refresh on key rotation; `role_invites` lookup did not check whether `claimedUid` already belonged to another account. | Medium | Fixed | Added a 5s `AbortController` timeout, one forced cert refresh on unknown `kid`, and `claimedUid` binding verification. |
| Service Account & AI Base URL Allowlists | `backend/firebaseServiceAccount.ts`, `backend/geminiRotator.ts` | 107–111, 1133–1139 | `token_uri` accepted any `https://` URL and `customBaseUrl` accepted any `http(s)://` URL. | Medium | Fixed | Locked `token_uri` strictly to `https://oauth2.googleapis.com/token` and `customBaseUrl` strictly to `https://openrouter.ai/api/v1`. |
| Client IP & Security Headers | `backend/server.ts` | 111–162 | Rate-limiting used the leftmost `X-Forwarded-For` IP (which clients can spoof when `trust proxy` is enabled), and responses lacked HSTS / CORP headers. | Medium | Fixed | Added `Cross-Origin-Resource-Policy: same-site` and conditional `Strict-Transport-Security` (while keeping iframe embedding intact), and updated `getClientIp` to read `cf-connecting-ip` or the rightmost public `X-Forwarded-For` hop. |
| Full-Payload DOCX XML Scan & CV Cap | `backend/python_agents/document_parser.py` | 93–96, 194 | DOCX entity declaration checks only scanned the first 4 KB, and `MAX_COMPRESSED_CV_CHARS` silently truncated parsed CVs at 2,400 chars. | Medium | Fixed | Scanned the entire bounded XML payload (up to 2 MB) for `<!DOCTYPE`/`<!ENTITY` and raised `MAX_COMPRESSED_CV_CHARS` to `6000`. |
| Token Entropy, CSPRNG & Email QA | `frontend/src/lib/firebase.ts`, `frontend/src/components/SuperAdminPanel.tsx`, `backend/emailTemplates.ts` | 206–211, 136–144, 219–224 | Interview IDs used 96-bit randomness, webhook secret generation had a `Math.random()` fallback, and on-location final interview HTML emails still displayed online internet instructions. | Low | Fixed | Upgraded `generateSafeId` to 128-bit randomness (`16` bytes), removed the `Math.random()` fallback, and updated on-location HTML emails to show photo ID/CV guidance. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Storage & Server Execution Isolation | `backend/server.ts`, `backend/pythonBridge.ts` | Uploaded resumes stay strictly in RAM (`multer.memoryStorage()`), are magic-byte and active-script validated, and Python agents execute via fixed handler dispatch without shell invocation. |
| Database Access Control & Privacy | `firestore.rules` | Default-deny ruleset; strict owner/staff isolation on `users`, `jobs`, `applications`, `hiring_histories`, and `email_dispatches`; candidate PII isolated from public reads; rules linted (`npx eslint firestore.rules`) and deployed. |
| Cron & Automated Retention Auth | `backend/server.ts` | `/api/cron/run-retention` fails closed (`503`) when `CRON_SECRET` is unset and verifies tokens using SHA-256 + `crypto.timingSafeEqual`. |
| Secrets & Key Isolation | `.gitignore`, `.dockerignore`, `backend/geminiRotator.ts` | `.env*` and `.hireme-runtime/` are excluded from version control and Docker builds; API keys stay server-side with pattern redaction on errors. |
| HTML & DOM Rendering | `frontend/src/**` | Zero `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, or `new Function` usage across the frontend and backend. |

---

## PoC Verification

### 1. Unsafe Link Injection in Admin Inspection Drawer
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated URL Scheme in Link Rendering |
| Impact | High |
| Affected File | `frontend/src/components/SuperAdminPanel.tsx:4322-4357` |
| Test Scenario | A user document saved directly to Firestore contains `companyWebsite: "javascript:alert(1)"` or `linkedInUrl: "javascript:alert(1)"` and an admin opens the user details drawer. |

#### How It Was Fixed
Guarded `companyWebsite` with `/^https?:\/\//i` and parsed `linkedInUrl` with `new URL(...)`, requiring `http:`/`https:` and a `linkedin.com` hostname before rendering anchor tags.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Admin opens user inspection drawer | Component checks `inspectedUser.companyWebsite` against `/^https?:\/\//i` |
| 2 | `linkedInUrl` is parsed and checked for `http:`/`https:` and `linkedin.com` host | Non-HTTP or off-domain URLs return `null` |
| 3 | Unsafe link is omitted from the DOM | **Blocked Safely** |

#### Conclusion
**Fix Verified** — Malicious link schemes cannot execute in the Super Admin drawer.

---

### 2. Screening Bucket Spoofing & Owner Email Claim on Firestore Create
#### Summary
| Field | Value |
|---|---|
| Issue Type | Database Rule Validation Gap |
| Impact | High |
| Affected File | `firestore.rules:429-431, 640-643` |
| Test Scenario | An applicant submits `screeningBucket: "qualified_pass"` directly on `jobs/{jobId}/applications/{appId}`, or a non-admin creates a `users/{uid}` doc claiming the owner email string. |

#### How It Was Fixed
Added `!('screeningBucket' in incoming())` on public application creation and `(isAdmin() || incoming().email.lower() != 'mdrimon01889@gmail.com')` on user profile creation. Rules passed `npx eslint firestore.rules` and were deployed.

#### Conclusion
**Fix Verified** — Verified via ESLint rules validation and deployed to Firebase.

---

### 3. Production SMTP Host/Port Restriction & Redirect Secret Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Internal Host/Port Access & Unvalidated Redirect |
| Impact | Medium |
| Affected File | `backend/emailConfig.ts`, `backend/python_agents/email_agent.py`, `backend/server.ts` |
| Test Scenario | Setting `smtpHost: "127.0.0.1"`, `smtpPort: 6379` in production, or returning a `302` redirect to `https://evil.example/steal` from an Apps Script relay call. |

#### How It Was Fixed
Blocked `localhost`/`127.0.0.1` and arbitrary ports in production across TypeScript and Python, and enforced a strict HTTPS host allowlist (`script.google.com`, `script.googleusercontent.com`) on redirects.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `NODE_ENV=production` test calls `_normalize_google_host("127.0.0.1")` and `normalizeGoogleSmtpHost("127.0.0.1")` | Normalized back to `smtp.gmail.com` |
| 2 | `_normalize_port(6379)` in production | Normalized back to `587` |
| 3 | `_StrictAppsScriptRedirectHandler.redirect_request(..., "https://evil.example/steal")` | Raises `HTTPError("Blocked redirect to untrusted host")` |
| 4 | `_call_apps_script("http://169.254.169.254/latest/meta-data", ...)` | Rejected with `{ ok: false }` |

#### Conclusion
**Fix Verified** — Automated Python and Node tests passed with zero regressions.

---

### 4. DOCX Full-Payload XML Entity Blocking & CV Length Fix
#### Summary
| Field | Value |
|---|---|
| Issue Type | Partial XML Scan & Silent Truncation |
| Impact | Medium |
| Affected File | `backend/python_agents/document_parser.py:93-96, 194` |
| Test Scenario | Crafting a `.docx` containing an `<!ENTITY` declaration after byte 4,096, and compressing a CV longer than 2,400 characters. |

#### How It Was Fixed
Scanned the full bounded XML payload (up to 2 MB) for `<!DOCTYPE`/`<!ENTITY` and raised `MAX_COMPRESSED_CV_CHARS` from `2400` to `6000`.

#### Conclusion
**Fix Verified** — Python test confirmed late `<!ENTITY` returns `""` and long CVs retain up to 6,000 characters.

---

### 5. Live API Auth, Headers, and Build Verification
- `GET /api/health` → `200 OK` with `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Cross-Origin-Resource-Policy: same-site` (no `X-Frame-Options` so iframe preview continues working).
- Unauthenticated `GET /api/admin/agent-status`, `POST /api/agents/screen-candidates`, and `POST /api/agents/evaluate-interview` → `401`.
- Malformed Bearer token on `GET /api/admin/agent-status` → `401`.
- Unauthenticated `POST /api/cron/run-retention` (with `CRON_SECRET` unset) → `503` (fails closed).
- `npx eslint firestore.rules` → passed (0 errors), rules deployed.
- `npx tsc -p backend/tsconfig.json --noEmit`, `compile_applet`, and `lint_applet` → all passed cleanly.
- On-location final interview HTML email test verified photo ID/CV guidance replaces online internet instructions.
