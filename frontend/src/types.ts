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
  verificationStatus?: 'domain_verified' | 'website_verified' | 'approved' | 'pending_review' | 'under_review' | 'rejected';
  rejectionReason?: string;
  suspensionReason?: string;
  reactivationReason?: string;
  reviewReason?: string;
  domainMatch?: boolean;
  websiteReachable?: boolean;
  lastEmailStatus?: '' | 'sent' | 'failed' | 'not_configured';
  lastEmailDecision?: string;
  lastEmailError?: string;
  lastEmailAt?: Timestamp;
  onboardingCompleted?: boolean;
  hrReplyToEmail?: string;
  emailSignature?: string;
  role: 'company' | 'moderator' | 'super_admin';
  status: 'active' | 'suspended';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type AccountActionType =
  | 'approved'
  | 'rejected'
  | 'suspended'
  | 'reactivated'
  | 'under_review'
  | 'review_cleared'
  | 'removed';

export interface AccountActionLog {
  id: string;
  userId: string;
  action: AccountActionType;
  previousStatus: string;
  nextStatus: string;
  actorUid: string;
  actorEmail: string;
  actorRole: 'super_admin' | 'moderator';
  reason: string;
  createdAt: Timestamp;
}

export type AccountNotificationStatus = 'rejected' | 'suspended' | 'reactivated' | 'under_review';

export interface AccountNotificationAck {
  userId: string;
  dismissedEventKey: string;
  dismissedStatus: AccountNotificationStatus;
  dismissedAt: Timestamp;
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

export type JobPublishingState = 'active' | 'paused' | 'closed' | 'archived';

export type EducationMode = 'mandatory' | 'preferred' | 'equivalent' | 'none' | 'custom';

export type CustomFieldType =
  | 'text'
  | 'long_text'
  | 'email'
  | 'phone'
  | 'number'
  | 'url'
  | 'dropdown'
  | 'multiple_choice'
  | 'yes_no'
  | 'file';

export interface CustomApplicationField {
  id: string;
  label: string;
  type: CustomFieldType;
  required: boolean;
  description?: string;
  placeholder?: string;
  options?: string[];
}

export interface CustomFieldResponse {
  fieldId: string;
  label: string;
  type: CustomFieldType;
  value: string;
}

export interface TechnicalSkillGroup {
  category: string;
  skills: string[];
}

export type JobPageSectionKey =
  | 'companyOverview'
  | 'roleOverview'
  | 'responsibilities'
  | 'requiredQualifications'
  | 'preferredQualifications'
  | 'skills'
  | 'compensationBenefits'
  | 'workingConditions'
  | 'careerGrowth'
  | 'aboutTheTeam'
  | 'additionalInfo';

export interface JobPageConfig {
  hiddenSections?: JobPageSectionKey[];
  sectionOrder?: JobPageSectionKey[];
  brandColor?: string;
  companyLogoUrl?: string;
  showSalary?: boolean;
  showReportingTo?: boolean;
  showDeadline?: boolean;
  showVacancies?: boolean;
}

export interface JobPostingDetails {
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  jobCategory?: string;
  postingDate?: string;
  vacancies?: number;
  applicationDeadline?: string;
  reportingTo?: string;
  workSchedule?: string;
  workingDays?: string;
  workingHours?: string;
  shiftInfo?: string;
  probationPeriod?: string;
  contractDuration?: string;
  workplaceLocation?: string;
  remoteConditions?: string;
  experienceYearsMin?: number;
  experienceYearsMax?: number;
  salaryDisclosed?: boolean;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  salaryMin?: number;
  salaryMax?: number;
  salaryNegotiable?: boolean;
  performanceBonus?: string;
  otherCompensation?: string;
  benefits?: string[];
  companyOverview?: string;
  aboutTheRole?: string;
  aboutTheTeam?: string;
  careerGrowth?: string;
  additionalInfo?: string;
  educationMode?: EducationMode;
  educationRequired?: string;
  educationPreferred?: string;
  educationNotes?: string;
  preferredQualifications?: string[];
  preferredSkills?: string[];
  softSkills?: string[];
  technicalSkillGroups?: TechnicalSkillGroup[];
  workingEnvironment?: string;
  applicationInstructions?: string;
  linkedinPost?: string;
  pageConfig?: JobPageConfig;
  applicationFields?: CustomApplicationField[];
  publishingState?: JobPublishingState;
  templateName?: string;
  reviewStatus?: JobReviewStatus;
}

/** Strictly private recruiter-only metadata stored in jobs/{jobId}/private_meta/recruiter (never public). */
export interface JobPrivateMeta {
  internalNotes?: string;
  privateSalaryNote?: string;
  privateReportingNote?: string;
  updatedAt?: Timestamp;
}

export interface JobTemplate {
  id: string;
  companyId: string;
  name: string;
  category?: string;
  roleTitle: string;
  department: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  summary: string;
  responsibilities: string[];
  requiredSkills: string[];
  qualifications: string[];
  language: LanguageCode;
  postingDetails?: Partial<JobPostingDetails>;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export type JobQualityStatus =
  | 'Complete'
  | 'Needs Review'
  | 'Missing Information'
  | 'Potential Issue';

export interface JobQualityIssue {
  id: string;
  severity: 'error' | 'warning' | 'tip';
  status?: JobQualityStatus;
  category: string;
  title: string;
  detail: string;
  suggestion: string;
  field: string;
}

export interface JobQualityReview {
  score: number;
  status?: JobQualityStatus;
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

export interface CandidateStructuredProfile {
  workExperience?: string[];
  projects?: string[];
  certifications?: string[];
  githubUrl?: string;
  portfolioUrl?: string;
  otherLinks?: string[];
  technicalSkills?: string[];
  softSkills?: string[];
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
  candidateProfile?: CandidateStructuredProfile;
  customResponses?: CustomFieldResponse[];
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
  integrityDecoupled?: boolean;
  fallbackUsed?: boolean;
  scoringSource?: 'ai' | 'ai_partial_fallback' | 'heuristic_fallback';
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

// ---------------------------------------------------------------------------
// Company Onboarding, Weighted Profile Completion & Admin Verification System
// ---------------------------------------------------------------------------

export type CompanyVerificationStatus =
  | 'incomplete'
  | 'eligible'
  | 'pending_review'
  | 'verified'
  | 'changes_requested'
  | 'rejected'
  | 'suspended';

export type CompanyWorkspaceRole = 'owner' | 'hr_manager' | 'hiring_manager';

export type CompanySectionKey =
  | 'basic'
  | 'description'
  | 'business'
  | 'contact'
  | 'location'
  | 'branding';

export interface CompanySectionCompletion {
  key: CompanySectionKey;
  label: string;
  weight: number;
  earned: number;
  percentage: number;
  requiredComplete: boolean;
  missingRequired: string[];
  missingOptional: string[];
}

export interface CompanyCompletionResult {
  overallPercentage: number;
  rawPercentage: number;
  requiredComplete: boolean;
  eligibleForVerification: boolean;
  sections: CompanySectionCompletion[];
  missingRequired: string[];
  missingOptional: string[];
  suggestedStatus: 'incomplete' | 'eligible';
}

export interface CompanyProfileFields {
  companyName: string;
  industry: string;
  companySize: '1-10' | '11-50' | '51-200' | '201-1000' | '1000+' | '';
  tagline: string;
  description: string;
  missionStatement?: string;
  companyType: string;
  foundedYear: number | null;
  website?: string;
  registrationNumber?: string; // Strictly private — never exposed in public_companies
  officialEmail: string; // Strictly private unless explicitly shown
  officialPhone?: string; // Strictly private
  contactPersonName?: string;
  contactPersonRole: string;
  country: string;
  city: string;
  headquarters: string;
  officeLocations?: string[];
  logoUrl?: string;
  brandColor?: string;
  linkedInUrl?: string;
  facebookUrl?: string;
  twitterUrl?: string;
}

export interface CompanyProfileDoc extends CompanyProfileFields {
  companyId: string;
  ownerUid: string;
  profileCompletion: number;
  requiredComplete: boolean;
  sectionCompletion: Record<CompanySectionKey, number>;
  missingFields: string[];
  companyVerificationStatus: CompanyVerificationStatus;
  verificationRequestedAt?: Timestamp | null;
  verifiedAt?: Timestamp | null;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  verificationReason?: string;
  trustedBadgeSource?: '' | 'profile_100' | 'profile_95' | 'admin_trust';
  adminNotes?: string; // Strictly private Super Admin note
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Public projection read by job pages, previews & /company/:companyId. Zero private PII or docs. */
export interface PublicCompanyProfile {
  companyId: string;
  companyName: string;
  industry: string;
  companySize?: string;
  tagline: string;
  description: string;
  missionStatement?: string;
  companyType?: string;
  foundedYear?: number | null;
  website?: string;
  country: string;
  city: string;
  headquarters?: string;
  officeLocations?: string[];
  logoUrl?: string;
  brandColor?: string;
  linkedInUrl?: string;
  facebookUrl?: string;
  twitterUrl?: string;
  profileCompletion: number;
  verificationBadgeStatus: 'verified' | 'none';
  trustedBadgeSource?: '' | 'profile_100' | 'profile_95' | 'admin_trust';
  verifiedAt?: Timestamp | null;
  updatedAt: Timestamp;
}

export interface CompanyVerificationLog {
  id: string;
  companyId: string;
  action:
    | 'requested'
    | 'verified'
    | 'changes_requested'
    | 'rejected'
    | 'suspended'
    | 'revoked';
  previousStatus: CompanyVerificationStatus;
  nextStatus: CompanyVerificationStatus;
  actorUid: string;
  actorEmail: string;
  actorRole: 'owner' | 'super_admin' | 'moderator';
  reason: string;
  createdAt: Timestamp;
}

export interface CompanyPrivateDoc {
  id: string;
  companyId: string;
  docType: 'trade_license' | 'incorporation_cert' | 'tax_id' | 'domain_proof' | 'other';
  label: string;
  referenceNote: string;
  documentUrl?: string;
  submittedByUid: string;
  createdAt: Timestamp;
}

export interface CompanyMemberRecord {
  uid: string;
  companyId: string;
  email: string;
  displayName?: string;
  role: CompanyWorkspaceRole;
  addedByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CompanyMemberInvite {
  id: string;
  companyId: string;
  email: string;
  displayName?: string;
  role: CompanyWorkspaceRole;
  invitedByUid: string;
  invitedByEmail: string;
  status: 'pending' | 'accepted';
  claimedUid?: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}


