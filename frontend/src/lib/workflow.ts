import type { JobStatus } from '../types';

export interface WorkflowStepDef {
  step: number;
  status: JobStatus;
  label: string;
  shortLabel: string;
  description: string;
  cvPortalOpen: boolean;
  toneClass: string;
}

export const HIRING_WORKFLOW_STEPS: readonly WorkflowStepDef[] = [
  {
    step: 1,
    status: 'draft',
    label: 'Draft Brief',
    shortLabel: 'Draft',
    description: 'Refine your role specification and social copy before opening applications.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-500',
  },
  {
    step: 2,
    status: 'published',
    label: 'Accepting Applications',
    shortLabel: 'Accepting CVs',
    description: 'Your public application link is open. Collect resumes, then close intake to begin AI screening.',
    cvPortalOpen: true,
    toneClass: 'text-zinc-950',
  },
  {
    step: 3,
    status: 'screening',
    label: 'Intake Closed · AI Screening',
    shortLabel: 'Screening',
    description: 'Application intake is closed. Run two-stage AI screening and shortlist candidates for assessments.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-800',
  },
  {
    step: 4,
    status: 'mock_interview',
    label: 'Mock Assessments Active',
    shortLabel: 'Assessments',
    description: 'Application intake is locked. Issue timed assessment links and review integrity scores.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-900',
  },
  {
    step: 5,
    status: 'final_interview',
    label: 'Finalist Invitations',
    shortLabel: 'Finalists',
    description: 'Sending final interview invitations completes the hiring cycle and schedules a 24-hour privacy purge.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-950',
  },
  {
    step: 6,
    status: 'completed',
    label: 'Cycle Complete · 24h Purge',
    shortLabel: '24h Purge',
    description: 'Hiring cycle complete. A compact audit record is saved while resumes and exams clear after 24 hours.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-700',
  },
  {
    step: 7,
    status: 'purged',
    label: 'Archived & Cleared',
    shortLabel: 'Cleared',
    description: 'Completed archive state. Personal applicant data has been removed and the summary remains.',
    cvPortalOpen: false,
    toneClass: 'text-zinc-400',
  },
] as const;

const STEP_BY_STATUS = new Map<JobStatus, WorkflowStepDef>(
  HIRING_WORKFLOW_STEPS.map((s) => [s.status, s])
);

export function getJobStageMeta(status: JobStatus): WorkflowStepDef {
  return STEP_BY_STATUS.get(status) || HIRING_WORKFLOW_STEPS[0];
}

export function getJobStageOrder(status: JobStatus): number {
  return getJobStageMeta(status).step;
}

/** Public CV drop portal ONLY accepts submissions when status is 'published'. */
export function isJobAcceptingCvs(status: JobStatus): boolean {
  return status === 'published';
}

/** Job details can only be edited before CV intake closes for screening/interviews. */
export function isJobEditable(status: JobStatus): boolean {
  return status === 'draft' || status === 'published';
}

/** Active hiring pipeline stages (not draft, not completed, not purged). */
export function isJobPipelineActive(status: JobStatus): boolean {
  return (
    status === 'published' ||
    status === 'screening' ||
    status === 'mock_interview' ||
    status === 'final_interview'
  );
}

/** Can close CV intake & move from published -> screening. */
export function canCloseCvIntakeForScreening(status: JobStatus): boolean {
  return status === 'published';
}

/** Can reopen CV intake ONLY while still in screening and before any mock interview has been issued. */
export function canReopenCvIntake(status: JobStatus, existingMockCount: number): boolean {
  return status === 'screening' && existingMockCount === 0;
}

/** AI screening can run once CVs are closed (screening) or from published (auto-closes intake first). */
export function canRunScreening(status: JobStatus): boolean {
  return status === 'published' || status === 'screening';
}

/** Mock interviews can be created from published (atomically locks CV intake), screening, or mock_interview. */
export function canCreateMockInterviews(status: JobStatus): boolean {
  return status === 'published' || status === 'screening' || status === 'mock_interview';
}

/** Final interview invites & post-mock polite notices unlock in mock_interview, final_interview, or 24h post-completion window. */
export function canSendFinalInterviewEmails(status: JobStatus): boolean {
  return status === 'mock_interview' || status === 'final_interview' || status === 'completed';
}

/** Hiring can be completed & scheduled for 24h auto-purge from any active pipeline stage. */
export function canCompleteHiring(status: JobStatus): boolean {
  return isJobPipelineActive(status);
}

/** Only draft or already-purged jobs may be permanently deleted by company users. */
export function canDeleteJob(status: JobStatus): boolean {
  return status === 'draft' || status === 'purged';
}

const ISO_DATE_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/**
 * Matches Firestore Security Rules UTC cutoff strictly:
 * A deadline YYYY-MM-DD remains open through the entire day UTC and closes at 00:00 UTC the next day.
 */
export function isJobDeadlineExpired(deadline?: string | null, nowMs = Date.now()): boolean {
  const clean = (deadline || '').trim();
  if (!clean || !ISO_DATE_RE.test(clean)) return false;
  const [y, m, d] = clean.split('-').map(Number);
  return Date.UTC(y, m - 1, d + 1) <= nowMs;
}

export function getJobDeadlineInfo(
  deadline?: string | null,
  nowMs = Date.now()
): { hasDeadline: boolean; expired: boolean; daysLeft: number | null; label: string } {
  const clean = (deadline || '').trim();
  if (!clean || !ISO_DATE_RE.test(clean)) {
    return { hasDeadline: false, expired: false, daysLeft: null, label: '' };
  }
  const [y, m, d] = clean.split('-').map(Number);
  const cutoffMs = Date.UTC(y, m - 1, d + 1);
  const diffMs = cutoffMs - nowMs;
  if (diffMs <= 0) {
    return { hasDeadline: true, expired: true, daysLeft: 0, label: `Deadline passed (${clean})` };
  }
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  return {
    hasDeadline: true,
    expired: false,
    daysLeft,
    label: daysLeft === 1 ? `Closes today (${clean})` : `${daysLeft}d left (${clean})`,
  };
}

