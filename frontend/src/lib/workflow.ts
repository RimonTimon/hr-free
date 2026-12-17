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
    label: 'Draft Job',
    shortLabel: 'Draft',
    description: 'Create & edit job specification before publishing.',
    cvPortalOpen: false,
    toneClass: 'text-neutral-500',
  },
  {
    step: 2,
    status: 'published',
    label: 'Accepting CVs',
    shortLabel: 'Accepting CVs',
    description: 'Public CV Drop Portal is LIVE. Collect applications, then close intake to begin screening.',
    cvPortalOpen: true,
    toneClass: 'text-emerald-700',
  },
  {
    step: 3,
    status: 'screening',
    label: 'CV Intake Closed · Screening',
    shortLabel: 'Screening',
    description: 'CV Portal is CLOSED. Run Two-Stage AI Screening and shortlist candidates for mock interviews.',
    cvPortalOpen: false,
    toneClass: 'text-blue-700',
  },
  {
    step: 4,
    status: 'mock_interview',
    label: 'Mock Interviews Active',
    shortLabel: 'Mock Interviews',
    description: 'CV Portal is PERMANENTLY LOCKED. Send mock interview links (Template #2) and grade exams.',
    cvPortalOpen: false,
    toneClass: 'text-indigo-700',
  },
  {
    step: 5,
    status: 'final_interview',
    label: 'Final Interview & Notices',
    shortLabel: 'Final Interview',
    description: 'Sending Final Interview Invitations (Template #1) automatically completes the hiring cycle and starts the 24h dashboard cleanup.',
    cvPortalOpen: false,
    toneClass: 'text-violet-700',
  },
  {
    step: 6,
    status: 'completed',
    label: 'Cycle Complete · 24h Cleanup',
    shortLabel: '24h Cleanup',
    description: 'Hiring cycle complete. Compact summary saved; job, CVs, and interviews wipe from dashboard after 24 hours.',
    cvPortalOpen: false,
    toneClass: 'text-amber-700',
  },
  {
    step: 7,
    status: 'purged',
    label: 'Archived & Purged',
    shortLabel: 'Purged',
    description: 'Terminal locked state. Dashboard items removed and compact hiring summary retained.',
    cvPortalOpen: false,
    toneClass: 'text-neutral-400',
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
