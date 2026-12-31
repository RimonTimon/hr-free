import type { Timestamp } from 'firebase/firestore';

export type LanguageCode = 'en' | 'bn';

export type StaffRole = 'admin' | 'moderator';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  companyName: string;
  companyWebsite?: string;
  country?: string;
  companySize?: '1-10' | '11-50' | '51-200' | '201-1000' | '1000+';
  industry?: string;
  recruiterRole?: string;
  linkedInUrl?: string;
  verificationStatus?: 'domain_verified' | 'website_verified' | 'pending_review';
  onboardingCompleted?: boolean;
  hrReplyToEmail?: string;
  emailSignature?: string;
  role: 'company' | 'moderator' | 'super_admin';
  status: 'active' | 'suspended';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AdminMemberRecord {
  uid: string;
  email: string;
  role?: StaffRole;
  grantedBy?: string;
  grantedByEmail?: string;
  inviteId?: string;
  grantedAt: Timestamp;
}

export interface RoleInviteRecord {
  id: string;
  email: string;
  role: StaffRole;
  grantedByUid: string;
  grantedByEmail: string;
  claimedUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type JobStatus =
  | 'draft'
  | 'published'
  | 'screening'
  | 'mock_interview'
  | 'final_interview'
  | 'completed'
  | 'purged';

export type WorkArrangement = 'on_site' | 'hybrid' | 'remote';

export type SeniorityLevel =
  | 'intern'
  | 'entry'
  | 'junior'
  | 'mid'
  | 'senior'
  | 'lead'
  | 'manager'
  | 'director';

export type SalaryPeriod = 'monthly' | 'annual' | 'hourly' | 'project';

export type JobReviewStatus = 'draft' | 'pending_approval' | 'approved';

export interface JobPostingDetails {
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  vacancies?: number;
  applicationDeadline?: string;
  reportingTo?: string;
  workSchedule?: string;
  experienceYearsMin?: number;
  experienceYearsMax?: number;
  salaryDisclosed?: boolean;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  benefits?: string[];
  companyOverview?: string;
  aboutTheRole?: string;
  educationRequired?: string;
  educationPreferred?: string;
  preferredQualifications?: string[];
  preferredSkills?: string[];
  softSkills?: string[];
  workingEnvironment?: string;
  applicationInstructions?: string;
  reviewStatus?: JobReviewStatus;
}

export interface JobQualityIssue {
  id: string;
  severity: 'error' | 'warning' | 'tip';
  category: string;
  title: string;
  detail: string;
  suggestion: string;
  field: string;
}

export interface JobQualityReview {
  score: number;
  readyToPublish: boolean;
  summary: string;
  strengths: string[];
  issues: JobQualityIssue[];
}

export interface JobPost {
  id: string;
  companyId: string;
  companyName: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  salaryRange: string;
  summary: string;
  responsibilities: string[];
  requiredSkills: string[];
  qualifications: string[];
  semanticAliases?: string[];
  facebookPost: string;
  language: LanguageCode;
  status: JobStatus;
  postingDetails?: JobPostingDetails;
  interviewBlueprint?: JobInterviewBlueprint | null;
  completedAt?: Timestamp | null;
  purgeAfterAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface JobInterviewBlueprint {
  version: number;
  language: LanguageCode;
  questions: InterviewQuestion[];
  locked?: boolean;
  lockedAtIso?: string | null;
  updatedAtIso?: string;
}

export interface TopicFollowUpState {
  followUpUsed: boolean;
  pivotUsed: boolean;
  clarificationUsed: boolean;
}

export interface CandidateApplication {
  id: string;
  jobId: string;
  companyId: string;
  fullName: string;
  email: string;
  phone: string;
  yearsExperience: number;
  education: string;
  skills: string[];
  summary: string;
  cvText: string;
  cvFileName: string;
  status: 'submitted' | 'shortlisted' | 'interview_sent' | 'final_review' | 'invited_main' | 'rejected';
  aiScore: number;
  skillMatchScore: number;
  responsibilityMatchScore: number;
  aiRank: number;
  matchedSkills: string[];
  missingSkills: string[];
  aiReasoning: string;
  interviewId: string;
  mockScore: number;
  integrityScore: number;
  reviewerNote?: string;
  manualOverride?: 'none' | 'promoted' | 'rejected';
  screeningBucket?: 'qualified_pass' | 'near_match_review' | 'irrelevant_off_field';
  statusToken?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface InterviewQuestion {
  id: string;
  section?: 'warmup_unscored' | 'core_scored';
  scored?: boolean;
  category: string;
  targetSkillOrResp?: string;
  question: string;
  rubric: string;
  pivotGuidance?: string;
  timeLimitSec: number;
}

export interface InterviewAnswer {
  questionId: string;
  parentQuestionId?: string;
  questionText?: string;
  category?: string;
  isFollowUp?: boolean;
  turnType?: 'main' | 'followup' | 'pivot' | 'clarification';
  detectedIntent?: string;
  interviewerAck?: string;
  scored?: boolean;
  answerText: string;
  secondsSpent: number;
}

export interface SecurityTelemetry {
  tabSwitches: number;
  focusLosses: number;
  pasteAttempts: number;
  fullscreenExits: number;
  pageReloads?: number;
  totalDurationSec: number;
  userAgentSummary?: string;
  scheduledAtIso?: string | null;
  language?: LanguageCode;
  requiredSkills?: string[];
  responsibilities?: string[];
  candidateSummary?: string;
}

export interface InterviewWarmUpContext {
  summary: string;
  highlights: string[];
  notes: Array<{
    questionId: string;
    category: string;
    question: string;
    note: string;
  }>;
}

export interface InterviewAIReport {
  overallScore: number;
  technicalScore: number;
  communicationScore: number;
  integrityScore: number;
  riskLevel: 'Low Risk' | 'Moderate Risk' | 'High Risk';
  securityFlags: string[];
  verdict: 'Strong Hire' | 'Recommended' | 'Not Recommended' | 'Flagged for Review';
  summary: string;
  strengths: string[];
  concerns: string[];
  scoredCoreCount?: number;
  unscoredWarmUpCount?: number;
  coreScoringMode?: 'standardized_core_only' | 'legacy_all_scored';
  warmUpContext?: InterviewWarmUpContext;
  questionBreakdown: Array<{
    questionId: string;
    targetSkillOrResp?: string;
    scored?: boolean;
    score: number;
    feedback: string;
  }>;
}

export interface TurnTimingEntry {
  turnIndex: number;
  questionId: string;
  elapsedSec: number;
  wordCount: number;
  charsCount: number;
  wpm: number;
  suspicious: boolean;
  recordedAtIso: string;
}

export type ApplicationStatusStage =
  | 'Received'
  | 'Under Review'
  | 'Mock Interview Scheduled'
  | 'Final Stage'
  | 'Hiring Closed'
  | 'Not Selected';

export interface ApplicationStatusRecord {
  id: string;
  jobId: string;
  companyId: string;
  jobTitle: string;
  companyName: string;
  stageLabel: ApplicationStatusStage;
  updatedAt: Timestamp;
}

export interface MockInterviewSession {
  id: string;
  jobId: string;
  companyId: string;
  applicationId: string;
  candidateFirstName: string;
  jobTitle: string;
  companyName: string;
  accessMode: 'token_link';
  status: 'pending' | 'in_progress' | 'submitted' | 'evaluated';
  questions: InterviewQuestion[];
  answers: InterviewAnswer[];
  securityTelemetry: SecurityTelemetry;
  turnTimings?: TurnTimingEntry[];
  aiReport?: InterviewAIReport | null;
  scheduledAtTs?: Timestamp | null;
  expiresAt?: Timestamp | null;
  startedAt?: Timestamp | null;
  submittedAt?: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface HiringHistoryRecord {
  id: string;
  jobId: string;
  companyId: string;
  jobTitle: string;
  companyName: string;
  department: string;
  totalApplicants: number;
  shortlistedCount: number;
  interviewedCount: number;
  invitedTopCount: number;
  invitedCandidateNames: string[];
  retentionHours: number;
  retentionStatus: 'scheduled_24h' | 'purged';
  completedAt: Timestamp;
  purgeAfterAt: Timestamp;
  purgedAt?: Timestamp | null;
  createdAt: Timestamp;
}

export interface EmailDispatchRecord {
  id: string;
  jobId: string;
  companyId: string;
  jobTitle: string;
  topN: number;
  interviewDate: string;
  interviewTime: string;
  meetingLink: string;
  recipientCount: number;
  deliveryMode: 'smtp' | 'queued_ready';
  createdAt: Timestamp;
}

export type AIProviderType = 'gemini' | 'groq' | 'openai_compatible';

export interface SystemSettings {
  retentionHours: number;
  maxAppsPerJob: number;
  rotationStrategy: 'round_robin' | 'least_used' | 'failover';
  allowPublicSignups: boolean;
  aiProvider?: AIProviderType;
  aiModel?: string;
  aiBaseUrl?: string;
  updatedAt: Timestamp;
}

const DEFAULT_ADMIN_EMAILS = ['mdrimon01889@gmail.com'];
export const SUPER_ADMIN_EMAILS = Array.from(
  new Set([
    ...DEFAULT_ADMIN_EMAILS,
    ...((import.meta.env.VITE_SUPER_ADMIN_EMAIL as string | undefined) || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ])
);
export const SUPER_ADMIN_EMAIL = SUPER_ADMIN_EMAILS[0];

export function isBootstrapAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return SUPER_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}
