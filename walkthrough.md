# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| DOCX Archive & XML Bomb Protection | `python_agents/document_parser.py` | 36–63 | DOCX parsing read `word/document.xml` without checking uncompressed size or XML entity declarations. | High | Fixed | Enforced a 2 MB uncompressed XML cap (`MAX_DOCX_XML_BYTES`), bounded `zf.read(...)`, rejected `<!DOCTYPE` / `<!ENTITY` declarations, capped paragraphs at 1,500, and validated base64 payloads. |
| File Upload Signature & Active Script Filtering | `server.ts` | 55–140 | Resume uploads checked only the filename extension without inspecting magic bytes, executable binaries, or active script headers (`<?php`, `<?=`, `#!/`, `<script`). | High | Fixed | Added `validateUploadedResumeBuffer` checking `%PDF-` / `PK\x03\x04` signatures, blocking NUL/MZ/ELF/Mach-O binaries and script/HTML prologues, sanitizing filenames via `path.basename`, and adding Multer `fieldSize`/`files` limits. |
| Suspended Account Backend Enforcement | `server/authVerify.ts` | 56–218 | Company suspension was enforced in the client UI, allowing a suspended user with an active token to still call backend APIs directly. | High | Fixed | Added `isAccountSuspended` (Firestore REST profile lookup with 30s TTL cache) inside `requireFirebaseAuth` plus strict token length and subject format checks. |
| Unauthenticated Mock Follow-Up Endpoint | `server.ts`, `src/lib/api.ts`, `src/components/MockInterviewExamPage.tsx` | 683–716 | `/api/agents/followup-question` accepted arbitrary requests without checking for a real active mock interview session. | Medium | Fixed | Required a valid `interviewId` and verified via `verifyActiveTokenInterview` against Firestore that a real `token_link` session in `pending` or `in_progress` state exists before calling AI/Python agents. |
| Email Header & Recipient Validation | `server.ts` | 142–153, 998–1034 | Email dispatch routes checked only `email.includes('@')` and did not strip CR/LF/NUL characters from email subjects or recipient headers. | Medium | Fixed | Added `sanitizeEmailHeaderValue` (stripping `\r`, `\n`, `\0`) across all 3 dispatchers and enforced `isStrictSingleEmail` single-recipient regex validation. |
| Security Headers & Error Redaction | `server.ts`, `server/geminiRotator.ts` | 17–24, 73–81, 214–221 | API responses lacked baseline browser security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`), and raw error strings were not scrubbed for API key patterns. | Low | Fixed | Disabled `x-powered-by`, added standard security headers (preserving iframe embedding), added `sanitizeServerError` + key pattern redaction in `geminiRotator.ts`, and escaped single quotes in HTML attributes. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Storage & Server Execution Isolation | `server.ts`, `server/pythonBridge.ts` | Uploaded resumes stay strictly in RAM (`multer.memoryStorage()`), are never written to web-accessible disk directories, and Python subprocesses invoke a fixed handler dispatch via `execFile` (`shell: false`). |
| Database Access Control & Role Boundaries | `firestore.rules` | Default-deny root rule; strict owner/admin isolation on `users`, `jobs`, `applications`, `hiring_histories`, and `email_dispatches`; new user creation locked to `role == 'company'` and `status == 'active'`; candidate PII isolated from public reads. |
| Secrets & Key Management | `server/geminiRotator.ts`, `server/authVerify.ts` | Server-side Gemini API keys and SMTP credentials are loaded exclusively from environment variables (`process.env`) and never exposed to client bundles. |
| HTML & DOM Rendering | `src/App.tsx`, `src/components/*` | React JSX auto-escapes all candidate CV text, AI summaries, and interview chat transcripts with zero raw HTML DOM injection (`dangerouslySetInnerHTML` / `innerHTML`). |

---

## PoC Verification

### 1. Disguised PHP Shell / Binary File Upload Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Insufficient File Signature Validation |
| Impact | High |
| Affected File | `server.ts:89-140` |
| Test Scenario | `POST /api/agents/extract-cv` with a malicious file named `shell.php.pdf` or `payload.txt` starting with `<?php system($_GET['cmd']); ?>` or an `MZ` executable header. |

#### How It Was Fixed
Added `validateUploadedResumeBuffer` right before base64 encoding or Python/AI processing. `.pdf` files must begin with `%PDF-`, `.docx` files must begin with the ZIP header `PK\x03\x04`, and `.txt`/`.md` files are checked to block NUL bytes, binary executable headers (`MZ`, `ELF`, `Mach-O`), and active script/HTML prologues (`<?php`, `<?=`, `#!/`, `<script`, `<html`). Filenames are sanitized via `path.basename`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upload arrives at `POST /api/agents/extract-cv` (`server.ts:294`) | Multer keeps file in memory buffer only (5 MB max, 1 file max) |
| 2 | `validateUploadedResumeBuffer(file)` inspects `file.buffer` (`server.ts:89-140`) | `shell.php.pdf` lacks `%PDF-` header; `.txt` starting with `<?php` triggers script prologue block |
| 3 | Handler immediately returns HTTP `400` JSON error (`server.ts:307-311`) | **Blocked Safely** |

#### Conclusion
**Fix Verified** - Disguised PHP shells, HTML payloads, and binary executables are rejected before reaching the parser or AI model, while never touching disk or executing on the server.

---

### 2. DOCX Archive Expansion & XML Entity Abuse
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unbounded Archive & XML Decompression |
| Impact | High |
| Affected File | `python_agents/document_parser.py:36-63` |
| Test Scenario | Uploading a crafted `.docx` archive containing a >2 MB `word/document.xml` entry or an XML payload containing `<!DOCTYPE` / `<!ENTITY` entity declarations. |

#### How It Was Fixed
`document_parser.py` now enforces a strict 5 MB raw file bound (`MAX_UPLOAD_BYTES`) and 2 MB uncompressed XML limit (`MAX_DOCX_XML_BYTES`), inspects `info.file_size` prior to reading, caps the stream read with `zf.read(MAX_DOCX_XML_BYTES + 1)`, blocks `<!DOCTYPE` and `<!ENTITY` declarations, and limits parsed output to 1,500 paragraphs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Base64 DOCX bytes enter `parse_document` (`python_agents/document_parser.py:75`) | Decoded with `validate=True` and sliced to 5 MB |
| 2 | `_extract_docx_text` checks `info.file_size > MAX_DOCX_XML_BYTES` and `zf.read(MAX_DOCX_XML_BYTES + 1)` (`lines 43-49`) | Oversized XML archives return empty text immediately |
| 3 | Header inspection checks `<!DOCTYPE` / `<!ENTITY` (`lines 51-53`) | Entity expansion XML payloads are aborted before `ET.fromstring` |

#### Conclusion
**Fix Verified** - Oversized DOCX archives and XML entity expansion payloads are rejected safely inside bounded memory limits.

---

### 3. Suspended Account Backend API Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Account Status Check on Protected APIs |
| Impact | High |
| Affected File | `server/authVerify.ts:56-88, 214-217` |
| Test Scenario | A company user whose Firestore `users/{uid}` status was changed to `suspended` sends a direct `POST /api/agents/generate-job` request with their valid Firebase ID token. |

#### How It Was Fixed
`requireFirebaseAuth` now validates the token signature, checks `emailVerified`, and invokes `isAccountSuspended(user.uid, token)` (skipping only verified Super Admin), querying the caller's Firestore profile and caching status for 30 seconds.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Direct API request reaches `requireFirebaseAuth` (`server/authVerify.ts:197`) | Signature and email verification pass |
| 2 | `isAccountSuspended(user.uid, token)` queries `/users/{uid}` (`lines 56-88`) | Detects `status == 'suspended'` |
| 3 | Middleware rejects with HTTP `403` (`lines 214-217`) | **Blocked Safely** |

#### Conclusion
**Fix Verified** - Suspended company workspaces cannot bypass the UI lock to access backend AI generation, candidate screening, or email endpoints.

---

### 4. Unauthenticated Mock Interview Follow-Up Abuse
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Verification on Public AI Endpoint |
| Impact | Medium |
| Affected File | `server.ts:168-203, 703-715` |
| Test Scenario | An unauthenticated client calls `POST /api/agents/followup-question` with no `interviewId` or a fabricated/already-submitted `interviewId`. |

#### How It Was Fixed
Added `interviewId` validation and `verifyActiveTokenInterview(cleanInterviewId)`, which checks Firestore REST to confirm the interview document exists with `accessMode == 'token_link'` and `status` in `['pending', 'in_progress']`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `POST /api/agents/followup-question` (`server.ts:683`) | Rate limiter checks IP window |
| 2 | Format check validates `/^[a-zA-Z0-9_-]{8,128}$/` (`lines 703-707`) | Missing or malformed IDs rejected with HTTP `400` |
| 3 | `verifyActiveTokenInterview` checks Firestore session state (`lines 709-714`) | Fabricated or completed sessions rejected with HTTP `403` before Gemini/Python runs |

#### Conclusion
**Fix Verified** - Public follow-up AI generation is restricted to active, valid mock interview sessions.

---

### 5. Email Header & Multi-Recipient Injection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized Email Headers & Loose Recipient Validation |
| Impact | Medium |
| Affected File | `server.ts:142-153, 998-1034` |
| Test Scenario | Sending a candidate email payload containing `jobTitle: "Dev\r\nBcc: attacker@evil.test"` or `email: "a@b.com, attacker@evil.test"`. |

#### How It Was Fixed
All three mail dispatchers (`/api/agents/send-invites`, `/api/agents/send-mock-invites`, `/api/agents/send-feedback`) pass subject/name/role strings through `sanitizeEmailHeaderValue` (stripping `\r`, `\n`, `\0`) and validate every recipient address with `isStrictSingleEmail`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `/api/agents/send-invites` (`server.ts:975`) | Authenticated company session verified |
| 2 | `sanitizeEmailHeaderValue` strips `\r`, `\n`, `\0` from `jobTitle` and `subject` (`lines 999, 1007`) | Header line breaks neutralized |
| 3 | `isStrictSingleEmail("a@b.com, attacker@evil.test")` returns `false` (`line 1024`) | Multi-recipient address rejected as `failed` |

#### Conclusion
**Fix Verified** - Line-break header injection and comma-separated recipient smuggling are blocked across all SMTP dispatch endpoints.

---

### 6. Security Headers & Error Output Redaction
#### Summary
| Field | Value |
|---|---|
| Issue Type | Verbose Error Output & Missing Response Headers |
| Impact | Low |
| Affected File | `server.ts:17-24, 73-81`, `server/geminiRotator.ts:214-221` |
| Test Scenario | Inspecting HTTP response headers on server endpoints and simulating an SDK error string containing an API key pattern or query parameter (`?key=...`). |

#### How It Was Fixed
Disabled `X-Powered-By`, added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy` response headers globally, and applied `sanitizeServerError` plus regex redaction in `geminiRotator.ts` to mask any key patterns before returning errors.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Response leaves Express middleware (`server.ts:17-24`) | `X-Powered-By` stripped; security headers attached |
| 2 | Downstream error caught in `geminiRotator.ts` (`lines 214-221`) or route handler (`server.ts:73-81`) | Key-like tokens and `?key=` parameters replaced with `[REDACTED_KEY]` |

#### Conclusion
**Fix Verified** - API responses enforce standard browser protections and redact key-shaped secrets from error responses.
