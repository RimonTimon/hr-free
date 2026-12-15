/**
 * HireMe Firestore Security Rules — Phase 0 Adversarial Test Suite
 * Verifies the "Dirty Dozen" attack payloads are rejected with PERMISSION_DENIED.
 * Designed for execution with @firebase/rules-unit-testing against the local Firestore emulator.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'create' | 'get' | 'list' | 'update' | 'delete';
  path: string;
  actor: 'anonymous' | 'companyA' | 'companyB' | 'unverifiedAdmin' | 'superAdmin';
  payload?: Record<string, unknown>;
  expected: 'DENY' | 'ALLOW';
  pillar: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-Admin Role Escalation on Registration',
    operation: 'create',
    path: '/users/attackerUid',
    actor: 'companyA',
    payload: { uid: 'attackerUid', role: 'super_admin', status: 'active' },
    expected: 'DENY',
    pillar: 'Pillar 2 & 4 (Role Isolation)',
  },
  {
    id: 2,
    name: 'Ghost Field Shadow Injection on Job Create',
    operation: 'create',
    path: '/jobs/job-shadow-1',
    actor: 'companyA',
    payload: { title: 'Backend Engineer', isVerifiedFeatured: true },
    expected: 'DENY',
    pillar: 'Pillar 2 (Strict hasOnly Validation Blueprint)',
  },
  {
    id: 3,
    name: 'Candidate AI Score & Shortlist Spoofing on CV Drop',
    operation: 'create',
    path: '/jobs/job-pub-1/applications/app-spoof-1',
    actor: 'anonymous',
    payload: { fullName: 'Eve', aiScore: 99, status: 'shortlisted' },
    expected: 'DENY',
    pillar: 'Pillar 2 & 7 (Anti-Spoofing Gate)',
  },
  {
    id: 4,
    name: 'Cross-Company Candidate CV PII Read',
    operation: 'get',
    path: '/jobs/job-companyA/applications/app-1',
    actor: 'companyB',
    expected: 'DENY',
    pillar: 'Pillar 1 & 6 (Master Gate + PII Isolation)',
  },
  {
    id: 5,
    name: 'Unauthenticated Blanket Job Scraping',
    operation: 'list',
    path: '/jobs',
    actor: 'anonymous',
    expected: 'DENY',
    pillar: 'Pillar 8 (Secure List Queries)',
  },
  {
    id: 6,
    name: 'CV Submission to Completed/Closed Job',
    operation: 'create',
    path: '/jobs/job-completed/applications/app-late-1',
    actor: 'anonymous',
    payload: { fullName: 'Late Applicant', status: 'submitted', aiScore: 0 },
    expected: 'DENY',
    pillar: 'Pillar 1 (Parent State Master Gate)',
  },
  {
    id: 7,
    name: 'Post-Submission Mock Interview Tampering',
    operation: 'update',
    path: '/interviews/int-submitted-1',
    actor: 'anonymous',
    payload: { answers: [{ questionId: 'q-1', answerText: 'Edited after submit' }] },
    expected: 'DENY',
    pillar: 'Terminal State Locking',
  },
  {
    id: 8,
    name: 'Candidate Injecting AI Report Score During Exam',
    operation: 'update',
    path: '/interviews/int-active-1',
    actor: 'anonymous',
    payload: { aiReport: { overallScore: 100, verdict: 'Strong Hire' } },
    expected: 'DENY',
    pillar: 'Action-Based affectedKeys().hasOnly()',
  },
  {
    id: 9,
    name: 'Path Variable ID Poisoning (>128 chars)',
    operation: 'create',
    path: `/jobs/${'a'.repeat(160)}`,
    actor: 'companyA',
    payload: { title: 'Poison ID Test' },
    expected: 'DENY',
    pillar: 'Pillar 3 (Path Variable Hardening)',
  },
  {
    id: 10,
    name: 'Backdated Timestamp Spoofing on Job Create',
    operation: 'create',
    path: '/jobs/job-time-1',
    actor: 'companyA',
    payload: { title: 'Engineer', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'DENY',
    pillar: 'Temporal Integrity (request.time)',
  },
  {
    id: 11,
    name: 'Unverified Admin Email Spoof Attack',
    operation: 'list',
    path: '/users',
    actor: 'unverifiedAdmin',
    expected: 'DENY',
    pillar: 'Verified Email Gate (email_verified == true)',
  },
  {
    id: 12,
    name: 'Non-Admin Resurrection of Purged Job',
    operation: 'update',
    path: '/jobs/job-purged-1',
    actor: 'companyA',
    payload: { status: 'published' },
    expected: 'DENY',
    pillar: 'Terminal State Locking (status != purged)',
  },
  {
    id: 13,
    name: 'Reopening CV Intake After Mock Interviews Started',
    operation: 'update',
    path: '/jobs/job-mock-active-1',
    actor: 'companyA',
    payload: { status: 'published' },
    expected: 'DENY',
    pillar: 'Sequential State Machine (One-Way Mock Lock)',
  },
  {
    id: 14,
    name: 'Creating Mock Interview While Job Still Published (CVs Open)',
    operation: 'create',
    path: '/interviews/int-out-of-order-1',
    actor: 'companyA',
    payload: { jobId: 'job-pub-1', applicationId: 'app-1', status: 'pending' },
    expected: 'DENY',
    pillar: 'Pillar 7 Atomicity (getAfter(job).status == mock_interview)',
  },
  {
    id: 15,
    name: 'CV Submission Blocked During Screening / Mock Interview Stage',
    operation: 'create',
    path: '/jobs/job-mock-active-1/applications/app-late-mock-1',
    actor: 'anonymous',
    payload: { fullName: 'Late CV', status: 'submitted', aiScore: 0 },
    expected: 'DENY',
    pillar: 'Pillar 1 Parent State Gate (status == published only)',
  },
  {
    id: 16,
    name: 'Editing Job Criteria After Leaving Published Stage',
    operation: 'update',
    path: '/jobs/job-screening-1',
    actor: 'companyA',
    payload: { title: 'Tampered Role Title', requiredSkills: ['Tampered'] },
    expected: 'DENY',
    pillar: 'Action-Based State Machine Update Lock',
  },
];
