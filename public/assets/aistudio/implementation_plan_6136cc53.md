# HireMe — 3-Phase Free-Tier Production Upgrade Plan

An incremental, non-destructive upgrade plan to elevate HireMe into a production-ready, zero-cost SaaS recruitment platform without rewriting or removing any existing features. Across three focused phases, it eliminates Render free-tier cold-start gaps, hardens public CV intake and mock exams against spam and cheating, and adds essential day-to-day hiring tools for real companies.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Scope & Architecture Choices**
> - **Render Cold-Start & 24h Auto-Purge Strategy**: Use a Firebase Service Account JSON environment variable (`FIREBASE_SERVICE_ACCOUNT_JSON`) paired with a free external cron ping hitting a secret-protected retention trigger and `/api/health`.
> - **Selected Product & Pipeline Upgrades**: Duplicate CV submission blocking + read-only candidate status link, custom company `Reply-To` email + CSV/PDF scorecard export (plus reviewer notes/manual override), and scanned PDF OCR via Python + OpenRouter free Vision fallback.
> - **Security & Anti-Cheat Posture**: Enforce Cloudflare Turnstile CAPTCHA on public CV intake alongside server-side interview link expiration and answer-timing integrity checks.
> - **Preservation Guarantee**: Every existing workflow (job creation, 2-stage Python + Groq/OpenRouter CV screening, conversational mock interview, Gmail SMTP 3-template dispatch, real-time `onSnapshot` sync, and Super Admin controls) remains intact and is only enhanced incrementally.

> [!WARNING]
> **Firebase Project Ownership Prerequisite for Service Account Access**
> Server-side Firestore reads/writes (hydrating `admin_secrets` on Render boot and running automated 24-hour CV purges without an active user session) require a user-owned Firebase/Google Cloud project where a Service Account holds `roles/datastore.user`. If your current Firebase project (`lithe-arbor-fc62s`) is a Google-hosted AI Studio Starter Tier project without IAM management, upgrading it to a standard Google Cloud project or providing the Service Account JSON from a project you own is required for headless cron writes—while keeping Render env-var fallbacks active so the app still runs cleanly in the meantime.

---

## 1. Overview & Core Concept

- **What It Does**: Upgrades HireMe from a strong single-session MVP into a self-healing, tamper-resistant, company-ready automated hiring platform using 100% free infrastructure components (Render free Docker service, Groq + OpenRouter free tiers, Gmail SMTP, Cloudflare Turnstile free tier, Tesseract/OpenRouter OCR, and free external cron pings).
- **Target Audience / Persona**: Startups, SMB hiring teams, recruitment agencies, and solo founders posting jobs and screening dozens/hundreds of CVs effortlessly, plus job applicants seeking transparent status tracking and accessible CV upload even on scanned PDFs.
- **Key Value (3-Phase Rollout)**:
  - **Phase 1 — Zero-Cost Reliability, Cold-Start Recovery & Scanned PDF OCR**: Ensures Render free-tier restarts never lose Groq/OpenRouter/SMTP settings, automates the 24-hour CV purge reliably via cron ping, and extracts text cleanly from image-only/scanned PDF resumes.
  - **Phase 2 — Anti-Spam & Anti-Cheat Security Hardening**: Protects public job links against bot floods and duplicate applications, issues candidates a secure read-only status receipt link, enforces mock interview expiration windows, and catches copy-paste/superhuman-speed cheating server-side.
  - **Phase 3 — Real-Company Hiring Workflow Polish**: Gives recruiters custom `Reply-To` HR email routing, private reviewer notes, manual rank/shortlist overrides, and one-click CSV + printable PDF candidate scorecards.

---

## 2. User Experience & Visual Design

### Key User Flows

```
[Phase 1: Intake & Cron]
  Scanned PDF CV ──▶ Python OCR / OpenRouter Vision ──▶ Auto-filled Application Form
  Free Cron Ping ──▶ Health Keep-Warm + Server Purge Worker ──▶ Expired CVs Purged + Compact History Saved

[Phase 2: Guarded Intake & Timed Exam]
  Candidate Apply ──▶ Turnstile Check + Duplicate Guard ──▶ Receipt Card + Copyable Status Link (/status/:token)
  Mock Interview  ──▶ Expiry & Start-Time Gate ──▶ Server Answer-Timing Check ──▶ Integrity-Adjusted Score

[Phase 3: Recruiter Operations]
  Company Settings ──▶ Custom HR Reply-To & Email Sign-off
  Screening / Exam ──▶ Private Reviewer Notes + Manual Promote/Reject Override ──▶ CSV / Print-PDF Scorecard Export
```

1. **Candidate Public Portal & Status Tracker**:
   - Candidates open a published job link, upload any PDF (including scanned image PDFs), DOCX, or TXT, complete the inline Cloudflare Turnstile widget (when configured), and submit once per email address per job.
   - Upon submission, the confirmation card displays a copyable private status link (`/status/:token`) showing real-time anonymized pipeline progress (`Received` $\rightarrow$ `Under Review` $\rightarrow$ `Mock Interview Scheduled` $\rightarrow$ `Final Stage` $\rightarrow$ `Hiring Closed`) with zero exposure of other applicants or internal scores.
2. **Candidate Mock Interview Room**:
   - Displays a clear expiration deadline countdown alongside the scheduled start gate; expired links show a calm, explicit expired-window notice instead of an open exam form.
   - Existing conversational chat, per-question timer, local draft recovery, and browser proctoring indicators continue uninterrupted while recording server-verified turn timestamps.
3. **Recruiter Company Workspace**:
   - **Profile / Mail Identity Settings**: Recruiters optionally set a dedicated HR `Reply-To` email and email sign-off line without changing their Google login email.
   - **Candidate Inspection Drawer**: Adds an inline private reviewer note box and a clean manual override control (`Shortlist Manually` / `Mark Rejected`) alongside the existing AI rank and proctoring breakdown.
   - **Shortlist & Report Toolbar**: Single-line action buttons export filtered/ranked candidates to UTF-8 CSV (with formula-injection escaping) or open a clean print-formatted PDF hiring packet.

### Visual Identity & Design Discipline

- **Aesthetic Direction**: Retain HireMe's crisp, high-trust utilitarian SaaS posture—clean white structural cards on neutral off-white canvas (`#FAFAFA`), hairline borders (`1px solid rgba(0,0,0,0.075)`), and zero-pill unboxed metadata separated by typographic middots (`·`).
- **Color Palette & Semantic States**:
  - *60% Neutral Canvas*: `#FAFAFA` page background, `#FFFFFF` flat `.saas-surface` containers.
  - *30% Structural Surfaces & Typography*: `#111827` primary ink, `#4B5563` secondary labels, `1px` borders.
  - *10% Accent & State*: High-contrast `#0F172A` primary CTAs, with strict semantic pairing (text + icon, never color alone): `#16A34A` nominal/passed, `#D97706` warning/timing anomaly/expiring, `#DC2626` alert/duplicate/expired.
- **Typography & Tabular Discipline**: Preserve existing `Plus Jakarta Sans` (display/headings), `Public Sans` (body/dense UI at 12px–14px), and `JetBrains Mono` with `tabular-nums` on all scores, timers, word-per-minute timing indicators, and export tables.
- **Layout & State Completeness**: Maintain single-elevation flat containers (no cards nested inside cards, no thick left accent stripes, no decorative pulsing dots), single-line `whitespace-nowrap` action buttons, explicit loading skeletons matching row geometry, clear empty states, and inline non-blocking error recovery banners.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Cold-Start Secrets & 24h Purge (`FIREBASE_SERVICE_ACCOUNT_JSON` + Cron Ping)**
  - *Chosen Approach*: Boot-time secret loader that hydrates Groq/OpenRouter/SMTP settings from `admin_secrets/runtime` using a server-side Service Account credential when configured, paired with an internal hourly sweep AND a `CRON_SECRET`-authenticated endpoint (`/api/cron/run-retention`) triggered by a free external scheduler (e.g., cron-job.org / UptimeRobot) that also keeps the Render container warm.
  - *Why*: Eliminates the risk of a cold Render restart losing runtime secrets before an admin logs in, and guarantees 24-hour CV deletion runs on schedule even if no recruiter opens the dashboard.
  - *Alternatives Considered*: Relying solely on Render environment variables (misses keys/SMTP updated dynamically in the Super Admin UI) or client-triggered cleanup (fails when nobody logs in).

- **Decision 2 — Scanned PDF OCR (`Tesseract + Poppler/PyMuPDF` in Python + OpenRouter Vision Fallback)**
  - *Chosen Approach*: Install lightweight free OCR binaries (`tesseract-ocr`, `poppler-utils`) in the Docker image for Python local OCR when `unpdf` yields `< 30` readable characters, with automatic fallback to an OpenRouter free vision-capable model if local OCR yields low text.
  - *Why*: Handles scanned image PDFs at zero API cost first and preserves compatibility with the existing Groq + OpenRouter-only AI architecture (no Gemini dependency required).
  - *Alternatives Considered*: Re-adding paid/Gemini multimodal OCR (violates the Groq + OpenRouter constraint) or rejecting scanned PDFs outright (breaks real candidate uploads).

- **Decision 3 — Duplicate CV Guard & Candidate Status Tracking Without Exposing Collections**
  - *Chosen Approach*: Compute a deterministic per-job email fingerprint (`sha256(jobId + ":" + normalizedEmail)`) verified through a server-gated application check/submit route (or atomic deduplication marker doc) and generate a random unguessable `statusToken` stored in a compact public-safe `application_statuses/{statusToken}` lookup document containing only stage label, job title, company name, and updated timestamp (zero email/phone/CV/score PII).
  - *Why*: Allows candidates to check status live without exposing the `applications` collection to public queries, while strictly preventing duplicate submissions per email.
  - *Alternatives Considered*: Allowing unauthenticated Firestore `list` queries on `applications` filtered by email (would create a serious PII scraping risk).

- **Decision 4 — Server-Side Interview Integrity & Expiry Without Paid Proctoring SDKs**
  - *Chosen Approach*: Enforce an `expiresAt` timestamp on every mock interview session (default 72h after invite or configurable), record server-received timestamps on each `/followup-question` turn and submission, compute answer latency vs. character length (detecting instant multi-paragraph pastes or `< 2s` robotic bursts), and surface objective timing flags in the recruiter evaluation report.
  - *Why*: Client-only JS focus listeners can be muted by extensions; pairing them with server-side turn timestamps gives recruiters reliable anti-cheat signals at zero cost.
  - *Alternatives Considered*: Third-party webcam/screen recording SaaS (expensive, heavy storage, violates zero-cost + minimal-footprint design).

- **Decision 5 — Client-Side CSV + Print-Formatted PDF Export & Custom `Reply-To`**
  - *Chosen Approach*: Extend company profile settings with an optional `hrReplyToEmail` and `emailSignature`, and generate RFC-4180 escaped CSV downloads + browser print-stylesheet PDF scorecards directly in React.
  - *Why*: Zero server memory/storage overhead and no paid PDF generation APIs needed while giving HR teams immediate shareable packets.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Free External Scheduler (cron-job.org)                   │
│         GET /api/health (keep warm)  +  POST /api/cron/run-retention         │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │ (Bearer CRON_SECRET)
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                 Node / Express Unified Server (Render Docker)                │
│                                                                              │
│  ┌─────────────────────┐  ┌──────────────────────┐  ┌─────────────────────┐  │
│  │ Service Account     │  │ Guarded Public &     │  │ Retention Sweep     │  │
│  │ Boot Hydrator       │  │ Exam Security Gate   │  │ Worker              │  │
│  │ - admin_secrets     │  │ - Turnstile verify   │  │ - Due completed     │  │
│  │ - Groq/OpenRouter   │  │ - Duplicate CV guard │  │   jobs (>24h)       │  │
│  │ - Gmail SMTP config │  │ - Turn timing & exp  │  │ - Purge apps/exams  │  │
│  └─────────┬───────────┘  └──────────┬───────────┘  └──────────┬──────────┘  │
│            │                         │                         │             │
│            ▼                         ▼                         ▼             │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │                 Python 3 Agent Bridge + Local OCR                      │  │
│  │  document_parser (PDF/DOCX + Tesseract OCR) · cv_screening · email     │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────┬───────────────────────────────────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                    Firebase Firestore & Authentication                       │
│  users · jobs · applications · application_locks · application_statuses      │
│  interviews (expiresAt + turnTimestamps) · hiring_histories · admin_secrets  │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Data Model & Security Rules Strategy

- **Updated Collections & Schema Bounds (synchronized across `firebase-blueprint.json` and `firestore.rules`)**:
  - `users/{userId}`: Add optional `hrReplyToEmail` (`maxLength: 140`) and `emailSignature` (`maxLength: 300`), editable by the owning company alongside existing onboarding profile fields.
  - `jobs/{jobId}/applications/{appId}`: Add optional recruiter-only fields `reviewerNote` (`maxLength: 600`), `manualOverride` (`'none' | 'promoted' | 'rejected'`), and `statusToken` (`maxLength: 64`, immutable after creation). Update `firestore.rules` `affectedKeys().hasOnly(...)` action block so only the owning company or admin can edit `reviewerNote` / `manualOverride`.
  - `application_statuses/{statusToken}`: Compact public-safe receipt document (`statusToken` is 32+ char crypto-random ID, `allow get` only—`allow list: if false`) storing strictly non-PII fields (`jobTitle`, `companyName`, `stageLabel`, `updatedAt`). Never stores candidate email, phone, CV text, or numeric rank.
  - `application_locks/{lockKey}`: Server-managed uniqueness marker (`sha256(jobId + ":" + lowerEmail)`) preventing duplicate applications for the same job while strictly denying client reads/writes (`allow read, write: if false`).
  - `interviews/{interviewId}`: Add `expiresAt` (`timestamp`) and server-updated/monotonic `turnTimings` (`list` capped at 10 entries storing question turn index, prompt timestamp, and answer word-per-minute velocity). Enforce `request.time <= existing().expiresAt` inside `firestore.rules` before allowing candidate status transitions to `in_progress` or `submitted`.
- **Plain-Language Security Safeguards**:
  - Public application submission and CV extraction enforce Cloudflare Turnstile verification whenever `TURNSTILE_SECRET_KEY` is present and block duplicate submissions via server-checked `(jobId, email)` hashing.
  - All server-side Firestore maintenance routes (`CRON_SECRET` retention endpoint) and Firebase Service Account credentials stay exclusively in server environment variables (`process.env`, documented in `.env.example` without secrets) and validate tokens with constant-time comparison.
  - CSV exports sanitize cell prefixes (`=`, `+`, `-`, `@`) to prevent spreadsheet formula execution when opened by HR teams in Excel or Google Sheets.

### Interactive Component & State Mapping

- **Public Job Application & Status Lookup Views**:
  - Upload zone adds OCR feedback states (`"Running OCR on scanned PDF..."`) when Python OCR / OpenRouter Vision triggers, renders the Turnstile widget above the submit button, handles duplicate-email 409 responses gracefully with a friendly message, and presents the copyable `/status/:token` link in the confirmation screen.
  - New lightweight `/status/:token` route subscribes via `onSnapshot(doc(db, 'application_statuses', token))` so candidates see live stage updates immediately without signing in.
- **Mock Interview Room**:
  - Checks `expiresAt` against live clock and shows an explicit `"Interview Window Expired"` state if past deadline; records per-turn submission timings in backend `/followup-question` and surfaces objective timing anomalies in the recruiter's evaluation panel.
- **Company Dashboard**:
  - Profile modal/card exposes `HR Reply-To Email` and `Email Sign-off` fields persisted to `users/{uid}` and automatically passed into email dispatch requests.
  - Candidate inspection drawer adds debounced/saveable `Reviewer Note` and `Manual Override` controls updating `applications/{appId}` directly, reflected live across rankings.
  - Shortlist & Exam toolbars gain `"Export CSV"` and `"Print Scorecard"` actions generating immediate downloads/print layouts from live state.
- **Super Admin Console**:
  - Displays live Cold-Start Service Account Hydration readiness and Last Cron Retention Purge timestamp alongside existing Groq/OpenRouter key rotation and Gmail SMTP status.
