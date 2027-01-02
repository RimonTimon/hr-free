import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Briefcase,
  Users,
  ShieldCheck,
  Mail,
  Clock,
  LayoutDashboard,
  Building2,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Share2,
  Menu,
  X,
  LogOut,
  Loader2,
  Trash2,
  SlidersHorizontal,
  Search,
  Command,
  Pencil,
  Download,
  RotateCcw,
  Eye,
  Lock,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Printer,
  Monitor,
  Smartphone,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { db, generateSafeId, getEffectiveUserEmail, isUserEmailEffectivelyVerified } from '../lib/firebase';
import {
  apiEvaluateInterview,
  apiGenerateInterview,
  apiGenerateJobPost,
  apiGetEmailTemplates,
  apiPlanRetention,
  apiReviewJobPost,
  apiScreenCandidates,
  apiSendCandidateFeedback,
  apiSendMockInvites,
  apiSendTopInvites,
  type EmailDispatchItemResult,
  type EmailTemplateId,
  type EmailTemplatePreview,
} from '../lib/api';
import { JobPostingPreview } from './JobPostingPreview';
import { JobQualityReviewPanel } from './JobQualityReviewPanel';
import { DEFAULT_JOB_SECTION_ORDER, JobPageCustomizer } from './JobPageCustomizer';
import { ApplicationFormBuilder } from './ApplicationFormBuilder';
import { JobTemplatesPanel } from './JobTemplatesPanel';
import { CompanyProfileStudio } from './CompanyProfileStudio';
import { CompanyAccountStatusCard } from './CompanyAccountStatusCard';
import { VerifiedCompanyBadge } from './VerifiedCompanyBadge';
import { VERIFICATION_STATUS_META } from '../lib/companyProfile';
import { t } from '../lib/i18n';
import {
  HIRING_WORKFLOW_STEPS,
  canCloseCvIntakeForScreening,
  canCompleteHiring,
  canCreateMockInterviews,
  canDeleteJob,
  canReopenCvIntake,
  canRunScreening,
  canSendFinalInterviewEmails,
  getJobDeadlineInfo,
  getJobStageMeta,
  getJobStageOrder,
  isJobAcceptingCvs,
  isJobDeadlineExpired,
  isJobEditable,
  isJobPipelineActive,
} from '../lib/workflow';
import {
  isBootstrapAdminEmail,
  type ApplicationStatusStage,
  type CandidateApplication,
  type EmailDispatchRecord,
  type HiringHistoryRecord,
  type InterviewQuestion,
  type JobInterviewBlueprint,
  type JobPost,
  type JobPostingDetails,
  type JobQualityReview,
  type JobReviewStatus,
  type LanguageCode,
  type MockInterviewSession,
  type CustomApplicationField,
  type EducationMode,
  type JobPageConfig,
  type JobPublishingState,
  type JobTemplate,
  type SalaryPeriod,
  type SeniorityLevel,
  type StaffRole,
  type UserProfile,
  type WorkArrangement,
  type CompanyProfileDoc,
} from '../types';

interface CompanyDashboardProps {
  user: User;
  profile: UserProfile | null;
  staffRole?: StaffRole | null;
  onProfileUpdate: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

type TabKey = 'overview' | 'profile' | 'jobs' | 'candidates' | 'interviews' | 'mailer' | 'retention';

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diff === 0) return 'Due now';
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const PurgeCountdownBadge: React.FC<{ targetMs: number }> = ({ targetMs }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span className="font-mono text-zinc-900 font-semibold tabular-nums">
      Auto-purge countdown: {formatCountdown(targetMs, nowMs)}
    </span>
  );
};

function saveLocalJobAliases(jobId: string, aliases: string[]): void {
  try {
    if (aliases.length > 0) {
      window.localStorage.setItem(`hireme_job_aliases_${jobId}`, JSON.stringify(aliases.slice(0, 25)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function loadLocalJobAliases(jobId: string): string[] {
  try {
    const raw = window.localStorage.getItem(`hireme_job_aliases_${jobId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean).slice(0, 25) : [];
  } catch {
    return [];
  }
}

function buildGmailComposeUrl(email: string, subject: string, body: string): string {
  const safeBody = body.slice(0, 1600);
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: email,
    su: subject,
    body: safeBody,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

function downloadEmlFile(res: EmailDispatchItemResult): void {
  const cleanHeader = (val: string) => val.replace(/[\r\n\0]+/g, ' ').trim();
  const body = res.bodyPreview.replace(/\r?\n/g, '\r\n');
  const emlContent = [
    `To: ${cleanHeader(res.fullName)} <${cleanHeader(res.email)}>`,
    `Subject: ${cleanHeader(res.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');

  const blob = new Blob([emlContent], { type: 'message/rfc822;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeSlug = (res.fullName || 'candidate')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  anchor.href = url;
  anchor.download = `${safeSlug || 'candidate'}-invite.eml`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatEmailStatusMeta(res: EmailDispatchItemResult): { label: string; className: string } {
  if (res.status === 'sent_smtp') {
    return {
      label: 'Sent (Gmail SMTP)',
      className: 'text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md font-semibold',
    };
  }
  if (res.status === 'queued_ready') {
    return { label: 'Ready (Browser Send)', className: 'text-zinc-700' };
  }
  return {
    label: 'Failed',
    className: 'text-red-800 bg-red-50 border border-red-200 px-2 py-0.5 rounded-md font-semibold',
  };
}

const VALID_STATUS_TOKEN_RE = /^st_[A-Za-z0-9_-]{20,60}$/;

function sanitizeCsvCell(val: unknown): string {
  const raw = String(val ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const formulaSafe = /^[=+\-@\t]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

function overrideRankWeight(override?: CandidateApplication['manualOverride']): number {
  if (override === 'promoted') return 0;
  if (override === 'rejected') return 2;
  return 1;
}

function applicationStatusToTrackerStage(status: CandidateApplication['status']): ApplicationStatusStage {
  switch (status) {
    case 'shortlisted':
      return 'Under Review';
    case 'interview_sent':
      return 'Mock Interview Scheduled';
    case 'final_review':
    case 'invited_main':
      return 'Final Stage';
    case 'rejected':
      return 'Not Selected';
    default:
      return 'Received';
  }
}

export const CompanyDashboard: React.FC<CompanyDashboardProps> = ({
  user,
  profile,
  staffRole,
  onProfileUpdate,
  onSignOut,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Command palette (Cmd+K / Ctrl+K)
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');

  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [applications, setApplications] = useState<CandidateApplication[]>([]);
  const [interviews, setInterviews] = useState<MockInterviewSession[]>([]);
  const [histories, setHistories] = useState<HiringHistoryRecord[]>([]);
  const [dispatches, setDispatches] = useState<EmailDispatchRecord[]>([]);
  const [companyDoc, setCompanyDoc] = useState<CompanyProfileDoc | null>(null);

  useEffect(() => {
    if (!user?.uid) return;
    const unsub = onSnapshot(
      doc(db, 'companies', user.uid),
      (snap) => {
        setCompanyDoc(snap.exists() ? (snap.data() as CompanyProfileDoc) : null);
      },
      () => setCompanyDoc(null)
    );
    return () => unsub();
  }, [user?.uid]);

  const [loadingData, setLoadingData] = useState(true);
  const [loadingApps, setLoadingApps] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState('');

  // Company profile & HR outbound email preferences
  const [companyNameInput, setCompanyNameInput] = useState(
    profile?.companyName || `${user.displayName || 'My'} Company`
  );
  const [hrReplyToInput, setHrReplyToInput] = useState(profile?.hrReplyToEmail || '');
  const [emailSignatureInput, setEmailSignatureInput] = useState(profile?.emailSignature || '');
  const [savingHrEmailSettings, setSavingHrEmailSettings] = useState(false);

  // Reviewer note, manual override & printable scorecard
  const [inspectedNoteInput, setInspectedNoteInput] = useState('');
  const [inspectedOverrideInput, setInspectedOverrideInput] = useState<'none' | 'promoted' | 'rejected'>('none');
  const [savingReviewerEdits, setSavingReviewerEdits] = useState(false);
  const [printScorecardOpen, setPrintScorecardOpen] = useState(false);

  // Job studio form (neutral defaults — never force tech/React onto non-tech companies)
  const [roleTitle, setRoleTitle] = useState('');
  const [department, setDepartment] = useState('');
  const [location, setLocation] = useState('');
  const [employmentType, setEmploymentType] = useState('Full-time');
  const [experienceLevel, setExperienceLevel] = useState('Mid-Level (2-4 years)');
  const [workArrangement, setWorkArrangement] = useState<WorkArrangement | ''>('hybrid');
  const [seniorityLevel, setSeniorityLevel] = useState<SeniorityLevel | ''>('mid');
  const [vacancies, setVacancies] = useState<string>('1');
  const [jobCategory, setJobCategory] = useState('');
  const [postingDate, setPostingDate] = useState('');
  const [applicationDeadline, setApplicationDeadline] = useState('');
  const [reportingTo, setReportingTo] = useState('');
  const [workSchedule, setWorkSchedule] = useState('');
  const [workingDays, setWorkingDays] = useState('');
  const [workingHours, setWorkingHours] = useState('');
  const [shiftInfo, setShiftInfo] = useState('');
  const [probationPeriod, setProbationPeriod] = useState('');
  const [contractDuration, setContractDuration] = useState('');
  const [workplaceLocation, setWorkplaceLocation] = useState('');
  const [remoteConditions, setRemoteConditions] = useState('');
  const [experienceYearsMin, setExperienceYearsMin] = useState<string>('2');
  const [experienceYearsMax, setExperienceYearsMax] = useState<string>('4');
  const [salaryDisclosed, setSalaryDisclosed] = useState(false);
  const [salaryCurrency, setSalaryCurrency] = useState('BDT');
  const [salaryPeriod, setSalaryPeriod] = useState<SalaryPeriod>('monthly');
  const [salaryRange, setSalaryRange] = useState('');
  const [salaryMin, setSalaryMin] = useState('');
  const [salaryMax, setSalaryMax] = useState('');
  const [salaryNegotiable, setSalaryNegotiable] = useState(false);
  const [performanceBonus, setPerformanceBonus] = useState('');
  const [otherCompensation, setOtherCompensation] = useState('');
  const [benefitsInput, setBenefitsInput] = useState('');
  const [educationMode, setEducationMode] = useState<EducationMode | ''>('');
  const [educationRequired, setEducationRequired] = useState('');
  const [educationPreferred, setEducationPreferred] = useState('');
  const [educationNotes, setEducationNotes] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [preferredSkillsInput, setPreferredSkillsInput] = useState('');
  const [softSkillsInput, setSoftSkillsInput] = useState('');
  const [companyOverviewInput, setCompanyOverviewInput] = useState('');
  const [aboutTheTeamInput, setAboutTheTeamInput] = useState('');
  const [careerGrowthInput, setCareerGrowthInput] = useState('');
  const [additionalInfoInput, setAdditionalInfoInput] = useState('');
  const [jobNotes, setJobNotes] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [pageConfig, setPageConfig] = useState<JobPageConfig>({
    sectionOrder: [...DEFAULT_JOB_SECTION_ORDER],
    hiddenSections: [],
    brandColor: '#09090b',
    companyLogoUrl: '',
    showSalary: true,
    showReportingTo: true,
    showDeadline: true,
    showVacancies: true,
  });
  const [applicationFields, setApplicationFields] = useState<CustomApplicationField[]>([]);
  const [jobTemplates, setJobTemplates] = useState<JobTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templatesLoaded, setTemplatesLoaded] = useState(false);
  const [showTemplatesPanel, setShowTemplatesPanel] = useState(false);
  const [appliedTemplateNotice, setAppliedTemplateNotice] = useState('');
  const [jobLanguage, setJobLanguage] = useState<LanguageCode>('en');
  const [jobTone, setJobTone] = useState<'professional' | 'startup' | 'executive'>('professional');
  const [reviewStatus, setReviewStatus] = useState<JobReviewStatus>('draft');
  const [openStudioSections, setOpenStudioSections] = useState<{
    basics: boolean;
    working: boolean;
    requirements: boolean;
    compensation: boolean;
    company: boolean;
    privacy: boolean;
  }>({ basics: true, working: false, requirements: true, compensation: false, company: false, privacy: false });
  const [refineInstruction, setRefineInstruction] = useState('');
  const [refiningJob, setRefiningJob] = useState(false);
  const [refiningSection, setRefiningSection] = useState('');
  const [jobPreviewMode, setJobPreviewMode] = useState<'edit' | 'form' | 'customize' | 'review' | 'candidate'>('edit');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [qualityReview, setQualityReview] = useState<JobQualityReview | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [showAliasesEditor, setShowAliasesEditor] = useState(false);
  const [lastStudioJobId, setLastStudioJobId] = useState('');
  const [generatedDraft, setGeneratedDraft] = useState<{
    companyOverview?: string;
    summary: string;
    aboutTheRole?: string;
    aboutTheTeam?: string;
    responsibilities: string[];
    requiredSkills: string[];
    preferredSkills?: string[];
    softSkills?: string[];
    qualifications: string[];
    preferredQualifications?: string[];
    workingEnvironment?: string;
    careerGrowth?: string;
    additionalInfo?: string;
    applicationInstructions?: string;
    semanticAliases?: string[];
    facebookPost: string;
    linkedinPost?: string;
    rotatedSlot?: string;
    fallbackUsed?: boolean;
  } | null>(null);
  const [generatingJob, setGeneratingJob] = useState(false);
  const [publishingJob, setPublishingJob] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState('');
  const [busyJobId, setBusyJobId] = useState('');
  const [jobListFilter, setJobListFilter] = useState<'active' | 'archived'>('active');

  // Candidate filtering, independent AI screening controls, multi-select & inspector drawer
  const [searchQuery, setSearchQuery] = useState('');
  const [screeningBucketFilter, setScreeningBucketFilter] = useState<
    'all' | 'qualified_pass' | 'near_match_review' | 'irrelevant_off_field'
  >('all');
  const [confirmRejectIrrelevant, setConfirmRejectIrrelevant] = useState(false);
  const [aiTopLimit, setAiTopLimit] = useState<number>(5);
  const [screenAllCvs, setScreenAllCvs] = useState<boolean>(false);
  const [shortlistThreshold, setShortlistThreshold] = useState<number>(70);
  const [strictPassGate, setStrictPassGate] = useState(true);
  const [extraFilterSkills, setExtraFilterSkills] = useState('');
  const [selectedAppIds, setSelectedAppIds] = useState<string[]>([]);
  const [bulkAppActionBusy, setBulkAppActionBusy] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState('');
  const [lastScreeningMeta, setLastScreeningMeta] = useState<{
    totalCandidates: number;
    stage1PassedCount: number;
    borderlineRescuedCount: number;
    bucketCounts?: {
      qualified_pass: number;
      near_match_review: number;
      irrelevant_off_field: number;
    };
    aiEvaluatedCount: number;
    preFilteredSkippedCount: number;
    tokensSavedPct: number;
    indexTimeMs: number;
    strictPassGate: boolean;
    failedChunksCount?: number;
  } | null>(null);
  const [screeningLoading, setScreeningLoading] = useState(false);
  const [inspectedApp, setInspectedApp] = useState<CandidateApplication | null>(null);
  const [confirmDeleteAppId, setConfirmDeleteAppId] = useState('');
  const [busyAppId, setBusyAppId] = useState('');

  // Mock interview generation, flexible batch count, scheduling & evaluation drawer
  const [creatingInterviewFor, setCreatingInterviewFor] = useState<string>('');
  const [bulkCreatingMocks, setBulkCreatingMocks] = useState(false);
  const [mockCap, setMockCap] = useState<number>(5);
  const [mockSendAll, setMockSendAll] = useState<boolean>(false);
  const [mockScheduleMode, setMockScheduleMode] = useState<'now' | '2h' | 'custom'>('now');
  const [mockCustomTime, setMockCustomTime] = useState('');
  const [mockInviteResults, setMockInviteResults] = useState<EmailDispatchItemResult[]>([]);
  const [resendingMockEmailId, setResendingMockEmailId] = useState('');
  const [bulkResendingMockEmails, setBulkResendingMockEmails] = useState(false);
  const [evaluatingInterviewId, setEvaluatingInterviewId] = useState<string>('');
  const [bulkEvaluatingMocks, setBulkEvaluatingMocks] = useState(false);
  const [failedEvaluationIds, setFailedEvaluationIds] = useState<string[]>([]);
  const [selectedInterviewReport, setSelectedInterviewReport] = useState<MockInterviewSession | null>(null);
  const [previewInterviewQuestions, setPreviewInterviewQuestions] = useState<MockInterviewSession | null>(null);
  const [blueprintBusy, setBlueprintBusy] = useState(false);
  const [confirmResetInterviewId, setConfirmResetInterviewId] = useState('');
  const [busyResetInterviewId, setBusyResetInterviewId] = useState('');

  // Final Interview Mailer, Post-Mock Not-Selected Notice & Reusable Templates
  const [topN, setTopN] = useState(5);
  const [mailerSortBy, setMailerSortBy] = useState<'combined' | 'mock' | 'cv'>('combined');
  const [autoCompleteOnFinalInvite, setAutoCompleteOnFinalInvite] = useState(false);
  const [excludedMailerIds, setExcludedMailerIds] = useState<string[]>([]);
  const [interviewDate, setInterviewDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [interviewTime, setInterviewTime] = useState('11:00 AM');
  const [finalInterviewMode, setFinalInterviewMode] = useState<'online' | 'on_location'>('online');
  const [meetingLink, setMeetingLink] = useState('');
  const [officeAddress, setOfficeAddress] = useState('');
  const [mapsLink, setMapsLink] = useState('');
  const [arrivalInstructions, setArrivalInstructions] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [dispatchingEmails, setDispatchingEmails] = useState(false);
  const [lastDispatchResults, setLastDispatchResults] = useState<EmailDispatchItemResult[]>([]);
  const [excludedNotSelectedIds, setExcludedNotSelectedIds] = useState<string[]>([]);
  const [feedbackCustomMessage, setFeedbackCustomMessage] = useState('');
  const [feedbackDispatching, setFeedbackDispatching] = useState(false);
  const [feedbackResults, setFeedbackResults] = useState<EmailDispatchItemResult[]>([]);
  const [savedTemplates, setSavedTemplates] = useState<EmailTemplatePreview[]>([]);
  const [activeTemplateTab, setActiveTemplateTab] = useState<EmailTemplateId>('final_interview_invite');
  const [showTemplatesPreview, setShowTemplatesPreview] = useState(false);

  // Retention / configurable auto-purge & platform policy sync
  const [retentionBusyJobId, setRetentionBusyJobId] = useState('');
  const [platformRetentionHours, setPlatformRetentionHours] = useState(24);
  const [platformMaxAppsPerJob, setPlatformMaxAppsPerJob] = useState(100);

  const isSuperAdmin =
    isUserEmailEffectivelyVerified(user) &&
    (Boolean(staffRole) || isBootstrapAdminEmail(getEffectiveUserEmail(user)));
  const isRejected = !isSuperAdmin && profile?.verificationStatus === 'rejected';
  const isSuspended = !isSuperAdmin && !isRejected && profile?.status === 'suspended';
  const isPendingReview =
    !isSuperAdmin && (profile?.verificationStatus === 'pending_review' || isRejected || isSuspended);

  useEffect(() => {
    const resolvedCompanyName = companyDoc?.companyName || profile?.companyName;
    if (resolvedCompanyName) {
      setCompanyNameInput(resolvedCompanyName);
    }
    setHrReplyToInput(profile?.hrReplyToEmail || '');
    setEmailSignatureInput(profile?.emailSignature || '');
  }, [companyDoc?.companyName, profile?.companyName, profile?.hrReplyToEmail, profile?.emailSignature]);

  useEffect(() => {
    setInspectedNoteInput(inspectedApp?.reviewerNote || '');
    setInspectedOverrideInput(inspectedApp?.manualOverride || 'none');
  }, [inspectedApp?.id, inspectedApp?.reviewerNote, inspectedApp?.manualOverride]);

  useEffect(() => {
    setExcludedMailerIds([]);
    setExcludedNotSelectedIds([]);
    setSelectedAppIds([]);
    setConfirmDeleteAppId('');
    setLastScreeningMeta(null);
  }, [selectedJobId]);

  // Global Cmd+K / Ctrl+K shortcut + Escape dismissal for command palette & drawers
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        setCommandQuery('');
        return;
      }
      if (e.key === 'Escape') {
        if (printScorecardOpen) {
          setPrintScorecardOpen(false);
        } else if (commandOpen) {
          setCommandOpen(false);
        } else if (previewInterviewQuestions) {
          setPreviewInterviewQuestions(null);
        } else if (inspectedApp) {
          setInspectedApp(null);
        } else if (selectedInterviewReport) {
          setSelectedInterviewReport(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandOpen, inspectedApp, selectedInterviewReport, previewInterviewQuestions, printScorecardOpen]);

  const showBanner = (text: string, type: 'info' | 'error' = 'info') => {
    setBannerMsg({ type, text });
  };

  const copyToClipboard = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {
      showBanner('Copy blocked by browser permissions. Please copy manually.', 'error');
    }
  };

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [jobsSnap, interviewsSnap, historiesSnap, dispatchesSnap, settingsSnap] = await Promise.all([
        getDocs(query(collection(db, 'jobs'), where('companyId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'interviews'), where('companyId', '==', user.uid), limit(100))),
        getDocs(query(collection(db, 'hiring_histories'), where('companyId', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'email_dispatches'), where('companyId', '==', user.uid), limit(50))),
        getDoc(doc(db, 'system_settings', 'global')).catch(() => null),
      ]);

      if (settingsSnap && settingsSnap.exists()) {
        const s = settingsSnap.data() as { retentionHours?: number; maxAppsPerJob?: number };
        if (typeof s.retentionHours === 'number') {
          setPlatformRetentionHours(Math.max(1, Math.min(168, s.retentionHours)));
        }
        if (typeof s.maxAppsPerJob === 'number') {
          setPlatformMaxAppsPerJob(Math.max(5, Math.min(500, s.maxAppsPerJob)));
        }
      }

      const jobList = jobsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setJobs(jobList);

      setSelectedJobId((prev) => {
        if (prev && jobList.some((j) => j.id === prev)) return prev;
        return jobList[0]?.id || '';
      });

      const intList = interviewsSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<MockInterviewSession, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setInterviews(intList);

      const histList = historiesSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setHistories(histList);

      const dispList = dispatchesSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<EmailDispatchRecord, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
      setDispatches(dispList);
    } catch (err) {
      console.error('Failed to load workspace data:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to load workspace data right now.', 'error');
    } finally {
      setLoadingData(false);
    }
  }, [user.uid]);

  // Real-time workspace subscriptions: jobs, interviews, archives, mail logs & global policies update live
  useEffect(() => {
    setLoadingData(true);
    const unsubJobs = onSnapshot(
      query(collection(db, 'jobs'), where('companyId', '==', user.uid), limit(50)),
      (snap) => {
        const jobList = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setJobs(jobList);
        setSelectedJobId((prev) => {
          if (prev && jobList.some((j) => j.id === prev)) return prev;
          return jobList[0]?.id || '';
        });
        setLoadingData(false);
      },
      (err) => {
        console.error('Live jobs sync failed:', err);
        showBanner(err.message || 'Unable to sync jobs live.', 'error');
        setLoadingData(false);
      }
    );

    const unsubInterviews = onSnapshot(
      query(collection(db, 'interviews'), where('companyId', '==', user.uid), limit(100)),
      (snap) => {
        const intList = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<MockInterviewSession, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setInterviews(intList);
      },
      (err) => {
        console.warn('Live interviews sync warning:', err.message);
      }
    );

    const unsubHistories = onSnapshot(
      query(collection(db, 'hiring_histories'), where('companyId', '==', user.uid), limit(50)),
      (snap) => {
        const histList = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setHistories(histList);
      },
      (err) => {
        console.warn('Live histories sync warning:', err.message);
      }
    );

    const unsubDispatches = onSnapshot(
      query(collection(db, 'email_dispatches'), where('companyId', '==', user.uid), limit(50)),
      (snap) => {
        const dispList = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<EmailDispatchRecord, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setDispatches(dispList);
      },
      (err) => {
        console.warn('Live dispatches sync warning:', err.message);
      }
    );

    const unsubSettings = onSnapshot(
      doc(db, 'system_settings', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const s = snap.data() as { retentionHours?: number; maxAppsPerJob?: number };
        if (typeof s.retentionHours === 'number') {
          setPlatformRetentionHours(Math.max(1, Math.min(168, s.retentionHours)));
        }
        if (typeof s.maxAppsPerJob === 'number') {
          setPlatformMaxAppsPerJob(Math.max(5, Math.min(500, s.maxAppsPerJob)));
        }
      },
      () => {
        // Ignore optional global settings read issues
      }
    );

    return () => {
      unsubJobs();
      unsubInterviews();
      unsubHistories();
      unsubDispatches();
      unsubSettings();
    };
  }, [user.uid]);

  // Live company account status sync so Admin decisions reflect immediately without reload
  const profileRef = React.useRef<UserProfile | null>(profile);
  const onProfileUpdateRef = React.useRef(onProfileUpdate);
  profileRef.current = profile;
  onProfileUpdateRef.current = onProfileUpdate;

  useEffect(() => {
    if (!user.uid) return;
    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (!snap.exists()) return;
        const fresh = snap.data() as UserProfile;
        const cur = profileRef.current;
        const hasStatusChange =
          !cur ||
          cur.status !== fresh.status ||
          cur.verificationStatus !== fresh.verificationStatus ||
          (cur.rejectionReason || '') !== (fresh.rejectionReason || '') ||
          (cur.suspensionReason || '') !== (fresh.suspensionReason || '') ||
          (cur.reactivationReason || '') !== (fresh.reactivationReason || '') ||
          (cur.reviewReason || '') !== (fresh.reviewReason || '');
        if (hasStatusChange) {
          onProfileUpdateRef.current(fresh);
        }
      },
      () => {
        // Ignore transient profile sync errors
      }
    );
    return () => unsubProfile();
  }, [user.uid]);

  const loadApplicationsForJob = useCallback(
    async (jobId: string, _forceRefresh = true) => {
      if (!jobId) {
        setApplications([]);
        return;
      }
      const path = `jobs/${jobId}/applications`;
      try {
        const snap = await getDocs(
          query(
            collection(db, 'jobs', jobId, 'applications'),
            where('companyId', '==', user.uid),
            limit(500)
          )
        );
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CandidateApplication, 'id'>) }))
          .sort((a, b) => {
            const ovDiff = overrideRankWeight(a.manualOverride) - overrideRankWeight(b.manualOverride);
            if (ovDiff !== 0) return ovDiff;
            if (a.aiRank > 0 && b.aiRank > 0) return a.aiRank - b.aiRank;
            if (b.aiScore !== a.aiScore) return b.aiScore - a.aiScore;
            return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
          });
        setApplications(list);
      } catch (err) {
        console.error(`Failed to load applications for ${path}:`, err);
        showBanner(err instanceof Error ? err.message : 'Unable to load candidate applications.', 'error');
      } finally {
        setLoadingApps(false);
      }
    },
    [user.uid]
  );

  // Real-time applications listener for the active job: new CVs, rankings & mock submissions appear immediately
  useEffect(() => {
    if (!selectedJobId) {
      setApplications([]);
      setLoadingApps(false);
      return;
    }
    setLoadingApps(true);
    const path = `jobs/${selectedJobId}/applications`;
    const unsubscribe = onSnapshot(
      query(
        collection(db, 'jobs', selectedJobId, 'applications'),
        where('companyId', '==', user.uid),
        limit(500)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CandidateApplication, 'id'>) }))
          .sort((a, b) => {
            const ovDiff = overrideRankWeight(a.manualOverride) - overrideRankWeight(b.manualOverride);
            if (ovDiff !== 0) return ovDiff;
            if (a.aiRank > 0 && b.aiRank > 0) return a.aiRank - b.aiRank;
            if (b.aiScore !== a.aiScore) return b.aiScore - a.aiScore;
            return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
          });
        setApplications(list);
        setLoadingApps(false);
      },
      (err) => {
        console.error(`Failed to sync applications for ${path}:`, err);
        showBanner(err.message || 'Unable to load candidate applications.', 'error');
        setLoadingApps(false);
      }
    );
    return unsubscribe;
  }, [selectedJobId, user.uid]);

  // Keep open inspector drawers dynamically synced with live Firestore snapshots
  useEffect(() => {
    if (!inspectedApp) return;
    const latest = applications.find((a) => a.id === inspectedApp.id);
    if (!latest) {
      setInspectedApp(null);
    } else if (latest !== inspectedApp) {
      setInspectedApp(latest);
    }
  }, [applications, inspectedApp]);

  useEffect(() => {
    if (!selectedInterviewReport) return;
    const latest = interviews.find((i) => i.id === selectedInterviewReport.id);
    if (!latest) {
      setSelectedInterviewReport(null);
    } else if (latest !== selectedInterviewReport) {
      setSelectedInterviewReport(latest);
    }
  }, [interviews, selectedInterviewReport]);

  useEffect(() => {
    if (!previewInterviewQuestions) return;
    const latest = interviews.find((i) => i.id === previewInterviewQuestions.id);
    if (!latest) {
      setPreviewInterviewQuestions(null);
    } else if (latest !== previewInterviewQuestions) {
      setPreviewInterviewQuestions(latest);
    }
  }, [interviews, previewInterviewQuestions]);

  // O(1) Lookup Indexes for Jobs, Interviews, Applications & Candidate Search
  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const interviewById = useMemo(() => new Map(interviews.map((i) => [i.id, i])), [interviews]);
  const applicationById = useMemo(() => new Map(applications.map((a) => [a.id, a])), [applications]);
  const appSearchIndex = useMemo(() => {
    const idx = new Map<string, string>();
    for (const a of applications) {
      idx.set(
        a.id,
        `${a.fullName} ${a.email} ${a.education} ${a.skills.join(' ')} ${a.aiReasoning}`.toLowerCase()
      );
    }
    return idx;
  }, [applications]);

  const selectedJob = useMemo(
    () => (selectedJobId ? jobById.get(selectedJobId) || null : null),
    [jobById, selectedJobId]
  );

  // Load the 3 fixed reusable email templates for live preview in the Mailer tab
  useEffect(() => {
    if (activeTab !== 'mailer') return;
    let cancelled = false;
    void apiGetEmailTemplates({
      companyName: selectedJob?.companyName || profile?.companyName || companyNameInput,
      jobTitle: selectedJob?.title || 'Open Position',
      origin: window.location.origin,
    })
      .then((res) => {
        if (!cancelled && Array.isArray(res.templates)) {
          setSavedTemplates(res.templates);
        }
      })
      .catch(() => {
        // Keep existing preview state if offline
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedJob?.companyName, selectedJob?.title, profile?.companyName, companyNameInput]);

  const jobInterviews = useMemo(
    () => interviews.filter((i) => !selectedJobId || i.jobId === selectedJobId),
    [interviews, selectedJobId]
  );

  // Active Step 3 (CV Rank) queue: strictly excludes candidates already moved to Mock Interview, Top-N Mail, or Rejected
  const cvRankStageApps = useMemo(
    () =>
      applications.filter(
        (app) => !app.interviewId && (app.status === 'submitted' || app.status === 'shortlisted')
      ),
    [applications]
  );

  const cvMovedToMockCount = useMemo(
    () =>
      applications.filter(
        (app) =>
          Boolean(app.interviewId) ||
          app.status === 'interview_sent' ||
          app.status === 'final_review' ||
          app.status === 'invited_main'
      ).length,
    [applications]
  );

  const cvRejectedCount = useMemo(
    () => applications.filter((app) => app.status === 'rejected').length,
    [applications]
  );

  const screeningBucketCounts = useMemo(() => {
    let qualified = 0;
    let nearMatch = 0;
    let irrelevant = 0;
    for (const app of cvRankStageApps) {
      if (app.screeningBucket === 'qualified_pass') qualified += 1;
      else if (app.screeningBucket === 'near_match_review') nearMatch += 1;
      else if (app.screeningBucket === 'irrelevant_off_field') irrelevant += 1;
    }
    return { qualified, nearMatch, irrelevant };
  }, [cvRankStageApps]);

  const filteredApplications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cvRankStageApps.filter((app) => {
      if (screeningBucketFilter !== 'all' && app.screeningBucket !== screeningBucketFilter) {
        return false;
      }
      if (q && !(appSearchIndex.get(app.id) || '').includes(q)) {
        return false;
      }
      return true;
    });
  }, [cvRankStageApps, searchQuery, screeningBucketFilter, appSearchIndex]);

  // Warn before accidentally closing/refreshing the tab during long bulk operations
  const isAnyBatchBusy =
    screeningLoading ||
    bulkCreatingMocks ||
    bulkEvaluatingMocks ||
    dispatchingEmails ||
    feedbackDispatching ||
    bulkAppActionBusy ||
    bulkResendingMockEmails;
  useEffect(() => {
    if (!isAnyBatchBusy) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isAnyBatchBusy]);

  // Keep row checkboxes synchronized whenever candidates advance out of CV Rank
  useEffect(() => {
    const activeIds = new Set(cvRankStageApps.map((a) => a.id));
    setSelectedAppIds((prev) => {
      const next = prev.filter((id) => activeIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [cvRankStageApps]);

  // Active Step 4 (Mock Interviews) queue: excludes sessions whose candidate already moved to Top-N Mail or Rejected
  const activeJobInterviews = useMemo(
    () =>
      jobInterviews.filter((session) => {
        const app = applicationById.get(session.applicationId);
        if (!app) return true;
        return !['final_review', 'invited_main', 'rejected'].includes(app.status);
      }),
    [jobInterviews, applicationById]
  );

  const evaluatedMockSessions = useMemo(
    () =>
      activeJobInterviews.filter((session) => {
        if (session.status !== 'evaluated') return false;
        const app = applicationById.get(session.applicationId);
        return Boolean(app && app.status !== 'final_review' && app.status !== 'invited_main' && app.status !== 'rejected');
      }),
    [activeJobInterviews, applicationById]
  );

  const movedToMailerCount = useMemo(
    () =>
      applications.filter(
        (app) => app.status === 'final_review' || app.status === 'invited_main'
      ).length,
    [applications]
  );

  const pendingMockInviteSessions = useMemo(
    () =>
      activeJobInterviews.filter(
        (item) =>
          (item.status === 'pending' || item.status === 'in_progress') &&
          Boolean(applicationById.get(item.applicationId)?.email)
      ),
    [activeJobInterviews, applicationById]
  );

  // Active Step 5 (Top-N Mail) queue: strictly candidates promoted to 'final_review' (excluding 'invited_main' & 'rejected')
  const finalReviewEligibleApps = useMemo(() => {
    const dedupedByEmail = new Map<string, CandidateApplication>();
    for (const app of applications) {
      if (app.status !== 'final_review') continue;
      const key = (app.email || '').trim().toLowerCase() || app.id;
      const existing = dedupedByEmail.get(key);
      if (
        !existing ||
        app.mockScore > existing.mockScore ||
        (app.mockScore === existing.mockScore && app.aiScore > existing.aiScore)
      ) {
        dedupedByEmail.set(key, app);
      }
    }
    return Array.from(dedupedByEmail.values()).sort((a, b) => {
      const ovDiff = overrideRankWeight(a.manualOverride) - overrideRankWeight(b.manualOverride);
      if (ovDiff !== 0) return ovDiff;
      if (mailerSortBy === 'cv') {
        if (b.aiScore !== a.aiScore) return b.aiScore - a.aiScore;
        return b.mockScore - a.mockScore;
      }
      if (mailerSortBy === 'mock') {
        const hasMockA = a.mockScore > 0;
        const hasMockB = b.mockScore > 0;
        if (hasMockA !== hasMockB) return hasMockA ? -1 : 1;
        if (b.mockScore !== a.mockScore) return b.mockScore - a.mockScore;
        return b.aiScore - a.aiScore;
      }
      const hasMockA = a.mockScore > 0;
      const hasMockB = b.mockScore > 0;
      if (hasMockA !== hasMockB) return hasMockA ? -1 : 1;
      const scoreA = hasMockA ? Math.round(a.aiScore * 0.4 + a.mockScore * 0.6) : a.aiScore;
      const scoreB = hasMockB ? Math.round(b.aiScore * 0.4 + b.mockScore * 0.6) : b.aiScore;
      if (scoreB !== scoreA) return scoreB - scoreA;
      if (b.mockScore !== a.mockScore) return b.mockScore - a.mockScore;
      return b.aiScore - a.aiScore;
    });
  }, [applications, mailerSortBy]);

  const rankedForMailer = useMemo(
    () => finalReviewEligibleApps.slice(0, Math.max(1, Math.min(50, topN))),
    [finalReviewEligibleApps, topN]
  );

  const activeMailerRecipients = useMemo(
    () => rankedForMailer.filter((c) => !excludedMailerIds.includes(c.id)),
    [rankedForMailer, excludedMailerIds]
  );

  // Remaining non-selected candidates for Polite Not-Selected Notice (excludes invited_main & rejected)
  const nonSelectedForFeedback = useMemo(() => {
    const selectedIds = new Set(activeMailerRecipients.map((c) => c.id));
    return applications.filter((a) => {
      if (selectedIds.has(a.id)) return false;
      if (a.status === 'invited_main' || a.status === 'rejected') return false;
      if (a.status === 'final_review') return true;
      const linked = a.interviewId ? interviewById.get(a.interviewId) : undefined;
      return Boolean(
        a.mockScore > 0 ||
          (linked && (linked.status === 'submitted' || linked.status === 'evaluated'))
      );
    });
  }, [applications, activeMailerRecipients, interviewById]);

  const activeNotSelectedRecipients = useMemo(
    () => nonSelectedForFeedback.filter((c) => !excludedNotSelectedIds.includes(c.id)),
    [nonSelectedForFeedback, excludedNotSelectedIds]
  );

  const shortlistedPendingMock = useMemo(() => {
    const sortByRank = (list: CandidateApplication[]) =>
      [...list].sort((a, b) => {
        const ovDiff = overrideRankWeight(a.manualOverride) - overrideRankWeight(b.manualOverride);
        if (ovDiff !== 0) return ovDiff;
        const rankA = a.aiRank > 0 ? a.aiRank : 9999;
        const rankB = b.aiRank > 0 ? b.aiRank : 9999;
        if (rankA !== rankB) return rankA - rankB;
        return b.aiScore - a.aiScore;
      });
    const explicitlyShortlisted = cvRankStageApps.filter((a) => a.status === 'shortlisted');
    if (explicitlyShortlisted.length > 0) {
      return sortByRank(explicitlyShortlisted);
    }
    const fallbackSubmitted = cvRankStageApps.filter(
      (a) => a.status === 'submitted' && a.aiScore >= shortlistThreshold
    );
    return sortByRank(fallbackSubmitted);
  }, [cvRankStageApps, shortlistThreshold]);

  const selectedPendingMockApps = useMemo(() => {
    if (selectedAppIds.length === 0) return [];
    const selectedSet = new Set(selectedAppIds);
    return cvRankStageApps.filter((a) => selectedSet.has(a.id));
  }, [cvRankStageApps, selectedAppIds]);

  const getApplyUrl = (jobId: string) => `${window.location.origin}/apply/${jobId}`;
  const getInterviewUrl = (interviewId: string) => `${window.location.origin}/interview/${interviewId}`;
  const getFacebookShareHref = (job: JobPost) => {
    const url = encodeURIComponent(getApplyUrl(job.id));
    const quote = encodeURIComponent(job.facebookPost || `We're hiring: ${job.title} at ${job.companyName}!`);
    return `https://www.facebook.com/sharer/sharer.php?u=${url}&quote=${quote}`;
  };
  const getLinkedInShareHref = (job: JobPost) =>
    `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(getApplyUrl(job.id))}`;
  const getXShareHref = (job: JobPost) => {
    const text = encodeURIComponent(`We're hiring: ${job.title} at ${job.companyName}! Drop your CV directly:`);
    const url = encodeURIComponent(getApplyUrl(job.id));
    return `https://twitter.com/intent/tweet?text=${text}&url=${url}`;
  };

  const renderDispatchResults = (
    results: EmailDispatchItemResult[],
    keyPrefix: string,
    title: string,
    variant: 'card' | 'inline' = 'card'
  ) => {
    if (results.length === 0) return null;
    const rows = results.map((res) => {
      const statusMeta = formatEmailStatusMeta(res);
      const copyKey = `${keyPrefix}-${res.candidateId || res.email}`;
      return (
        <div
          key={res.candidateId || res.email}
          className={
            variant === 'card'
              ? 'pt-3 border-t border-zinc-950/[0.07] first:border-t-0 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs'
              : 'flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs py-1'
          }
        >
          <div className="min-w-0">
            <p className="font-medium text-zinc-900 truncate">
              {res.fullName} ({res.email})
            </p>
            {variant === 'card' && <p className="text-zinc-500 truncate">{res.subject}</p>}
            {res.error && <p className="text-red-700 font-medium text-xs truncate">{res.error}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <span className={`font-medium ${statusMeta.className}`}>{statusMeta.label}</span>
            {res.status !== 'sent_smtp' && (
              <>
                <a
                  href={buildGmailComposeUrl(res.email, res.subject, res.bodyPreview)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-zinc-900 hover:text-zinc-950 hover:underline transition-colors"
                >
                  Gmail Web
                </a>
                <button
                  type="button"
                  onClick={() => downloadEmlFile(res)}
                  className="text-zinc-600 hover:text-zinc-950 transition-colors"
                >
                  .eml
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void copyToClipboard(
                      `To: ${res.email}\nSubject: ${res.subject}\n\n${res.bodyPreview}`,
                      copyKey
                    )
                  }
                  className="text-zinc-600 hover:text-zinc-950 transition-colors"
                >
                  {copiedId === copyKey ? 'Copied' : 'Copy Email'}
                </button>
                <a
                  href={`mailto:${encodeURIComponent(res.email)}?subject=${encodeURIComponent(res.subject)}&body=${encodeURIComponent(res.bodyPreview)}`}
                  className="font-medium text-zinc-900 hover:text-zinc-950 underline transition-colors"
                >
                  Open Mail
                </a>
              </>
            )}
          </div>
        </div>
      );
    });

    if (variant === 'inline') {
      return (
        <div className="pt-3 border-t border-zinc-950/[0.07] space-y-2">
          <p className="text-xs font-medium text-zinc-600">{title}</p>
          {rows}
        </div>
      );
    }

    return (
      <div className="saas-surface rounded-xl p-5 space-y-3">
        <h3 className="font-display text-sm font-semibold text-zinc-950">{title}</h3>
        {rows}
      </div>
    );
  };

  const resolveScheduledIso = (): string | null => {
    if (mockScheduleMode === '2h') {
      return new Date(Date.now() + 2 * 3600_000).toISOString();
    }
    if (mockScheduleMode === 'custom' && mockCustomTime) {
      const parsed = new Date(mockCustomTime);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
    return null;
  };

  // Auto-purge completed jobs past their 24h window: remove job, CVs, interviews & dispatches, keeping only compact history
  const executePurgeForJob = useCallback(
    async (job: JobPost) => {
      setRetentionBusyJobId(job.id);
      try {
        let deletedApps = 0;
        let deletedInterviews = 0;
        let deletedDispatches = 0;

        // Ensure compact history exists and is marked purged before removing raw job/CV records
        const histSnap = await getDocs(
          query(
            collection(db, 'hiring_histories'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(25)
          )
        );
        if (histSnap.empty) {
          const [appSnapForHist, intSnapForHist] = await Promise.all([
            getDocs(query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(500))),
            getDocs(
              query(
                collection(db, 'interviews'),
                where('companyId', '==', user.uid),
                where('jobId', '==', job.id),
                limit(500)
              )
            ),
          ]);
          const appDocs = appSnapForHist.docs.map((d) => d.data() as Record<string, unknown>);
          const shortlisted = appDocs.filter((a) =>
            ['shortlisted', 'interview_sent', 'final_review', 'invited_main'].includes(String(a.status || ''))
          );
          const invited = appDocs.filter((a) => String(a.status || '') === 'invited_main');
          const interviewedCount = intSnapForHist.docs.filter((d) =>
            ['submitted', 'evaluated'].includes(String(d.data()?.status || ''))
          ).length;

          const historyId = generateSafeId('hist');
          await setDoc(doc(db, 'hiring_histories', historyId), {
            jobId: job.id,
            companyId: user.uid,
            jobTitle: (job.title || 'Untitled Role').slice(0, 120),
            companyName: (job.companyName || 'HireMe Partner').slice(0, 100),
            department: (job.department || 'General').slice(0, 60),
            totalApplicants: appDocs.length,
            shortlistedCount: shortlisted.length,
            interviewedCount,
            invitedTopCount: invited.length,
            invitedCandidateNames: invited
              .map((a) => String(a.fullName || '').trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, 15),
            retentionHours: platformRetentionHours,
            retentionStatus: 'purged',
            completedAt: job.completedAt || serverTimestamp(),
            purgeAfterAt: job.purgeAfterAt || serverTimestamp(),
            purgedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        } else {
          for (const hDoc of histSnap.docs) {
            if (hDoc.data()?.retentionStatus !== 'purged') {
              await updateDoc(hDoc.ref, {
                retentionStatus: 'purged',
                purgedAt: serverTimestamp(),
              });
            }
          }
        }

        // Delete applications & candidate status tracker tokens BEFORE deleting parent job (required by security rules)
        while (true) {
          const appSnap = await getDocs(
            query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(100))
          );
          if (appSnap.empty) break;
          const statusTokens = appSnap.docs
            .map((d) => String(d.data()?.statusToken || ''))
            .filter((tkn) => VALID_STATUS_TOKEN_RE.test(tkn));
          const batch = writeBatch(db);
          appSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          if (statusTokens.length > 0) {
            await Promise.all(
              statusTokens.map((tkn) => deleteDoc(doc(db, 'application_statuses', tkn)).catch(() => undefined))
            );
          }
          deletedApps += appSnap.size;
        }

        while (true) {
          const intSnap = await getDocs(
            query(
              collection(db, 'interviews'),
              where('companyId', '==', user.uid),
              where('jobId', '==', job.id),
              limit(100)
            )
          );
          if (intSnap.empty) break;
          const batch = writeBatch(db);
          intSnap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          deletedInterviews += intSnap.size;
        }

        // Delete email dispatch logs for this job (filter by jobId in memory to avoid composite index requirements)
        const dispSnap = await getDocs(
          query(collection(db, 'email_dispatches'), where('companyId', '==', user.uid), limit(200))
        );
        const jobDispatches = dispSnap.docs.filter((d) => d.data()?.jobId === job.id);
        for (let i = 0; i < jobDispatches.length; i += 100) {
          const chunk = jobDispatches.slice(i, i + 100);
          const batch = writeBatch(db);
          chunk.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          deletedDispatches += chunk.length;
        }

        // Remove the job post itself from the dashboard so only the compact history remains
        await deleteDoc(doc(db, 'jobs', job.id));

        if (selectedJobId === job.id) {
          setApplications([]);
          setSelectedJobId('');
        }
        await loadWorkspaceData();
        showBanner(
          `24h cleanup complete for "${job.title}": removed job post, ${deletedApps} CV(s), ${deletedInterviews} interview(s), and ${deletedDispatches} dispatch log(s) from dashboard. Compact history kept.`
        );
      } catch (err) {
        showBanner(err instanceof Error ? err.message : 'Unable to clean up completed job data.', 'error');
      } finally {
        setRetentionBusyJobId('');
      }
    },
    [loadWorkspaceData, platformRetentionHours, selectedJobId, user.uid]
  );

  // Trigger automatic cleanup immediately once any completed job reaches its 24h timestamp
  useEffect(() => {
    const completedJobs = jobs.filter((j) => j.status === 'completed' && j.purgeAfterAt);
    if (completedJobs.length === 0 || retentionBusyJobId) return;

    const now = Date.now();
    const expiredJob = completedJobs.find((j) => j.purgeAfterAt!.toMillis() <= now);
    if (expiredJob) {
      void executePurgeForJob(expiredJob);
      return;
    }

    const earliestMs = Math.min(...completedJobs.map((j) => j.purgeAfterAt!.toMillis()));
    const delayMs = Math.min(2_147_483_647, Math.max(1000, earliestMs - now + 500));
    const timer = window.setTimeout(() => {
      const target = completedJobs.find((j) => j.purgeAfterAt!.toMillis() <= Date.now());
      if (target) {
        void executePurgeForJob(target);
      }
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [jobs, retentionBusyJobId, executePurgeForJob]);

  const syncStatusTokensForTokens = useCallback(
    async (tokens: Array<string | undefined>, stageLabel: ApplicationStatusStage) => {
      const valid = Array.from(
        new Set(tokens.filter((tkn): tkn is string => typeof tkn === 'string' && VALID_STATUS_TOKEN_RE.test(tkn)))
      );
      if (valid.length === 0) return;
      await Promise.all(
        valid.map((tkn) =>
          updateDoc(doc(db, 'application_statuses', tkn), {
            stageLabel,
            updatedAt: serverTimestamp(),
          }).catch(() => undefined)
        )
      );
    },
    []
  );

  const handleSaveHrEmailSettings = async () => {
    const cleanReplyTo = hrReplyToInput.trim().slice(0, 140);
    const cleanSig = emailSignatureInput.trim().slice(0, 300);
    if (cleanReplyTo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanReplyTo)) {
      showBanner('Enter a valid HR Reply-To email address or leave it empty.', 'error');
      return;
    }
    setSavingHrEmailSettings(true);
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        hrReplyToEmail: cleanReplyTo,
        emailSignature: cleanSig,
        updatedAt: serverTimestamp(),
      });
      if (profile) {
        onProfileUpdate({
          ...profile,
          hrReplyToEmail: cleanReplyTo,
          emailSignature: cleanSig,
        });
      }
      showBanner('HR email preferences saved for outbound candidate invitations.');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to save HR email settings.', 'error');
    } finally {
      setSavingHrEmailSettings(false);
    }
  };

  const parseCommaList = (raw: string, maxItems = 15): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of raw.split(',')) {
      const clean = part.trim();
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
      if (out.length >= maxItems) break;
    }
    return out;
  };

  const buildExperienceLabel = (): string => {
    const seniorityNames: Record<string, string> = {
      intern: 'Intern / Trainee',
      entry: 'Entry-Level',
      junior: 'Junior',
      mid: 'Mid-Level',
      senior: 'Senior',
      lead: 'Lead / Staff',
      manager: 'Manager',
      director: 'Director / Head',
    };
    const minN = experienceYearsMin.trim() !== '' ? Number(experienceYearsMin) : NaN;
    const maxN = experienceYearsMax.trim() !== '' ? Number(experienceYearsMax) : NaN;
    const sLabel = seniorityLevel ? seniorityNames[seniorityLevel] || '' : '';
    if (Number.isFinite(minN) && minN >= 0 && Number.isFinite(maxN) && maxN >= minN) {
      const range = minN === maxN ? `${minN}+ years` : `${minN}-${maxN} years`;
      return (sLabel ? `${sLabel} (${range})` : range).slice(0, 60);
    }
    if (Number.isFinite(minN) && minN >= 0) {
      return (sLabel ? `${sLabel} (${minN}+ years)` : `${minN}+ years`).slice(0, 60);
    }
    return (experienceLevel.trim() || sLabel || 'Mid-Level').slice(0, 60);
  };

  const buildEffectiveSalaryLabel = (): string => {
    if (!salaryDisclosed) return 'Not disclosed';
    const raw = salaryRange.trim();
    const minN = salaryMin.trim() !== '' ? Number(salaryMin) : NaN;
    const maxN = salaryMax.trim() !== '' ? Number(salaryMax) : NaN;
    let base = raw && raw.toLowerCase() !== 'not disclosed' ? raw : '';
    if (!base) {
      if (Number.isFinite(minN) && minN >= 0 && Number.isFinite(maxN) && maxN >= minN) {
        base = `${minN.toLocaleString()}-${maxN.toLocaleString()}`;
      } else if (Number.isFinite(minN) && minN >= 0) {
        base = `From ${minN.toLocaleString()}`;
      } else if (Number.isFinite(maxN) && maxN >= 0) {
        base = `Up to ${maxN.toLocaleString()}`;
      }
    }
    if (!base) return salaryNegotiable ? 'Negotiable' : 'Not disclosed';
    let label = base;
    const curr = salaryCurrency.trim();
    if (curr && !label.toLowerCase().includes(curr.toLowerCase())) {
      label = `${curr} ${label}`;
    }
    if (salaryPeriod && !label.toLowerCase().includes(salaryPeriod)) {
      const suffix: Record<SalaryPeriod, string> = {
        monthly: '/ month',
        annual: '/ year',
        hourly: '/ hour',
        project: '/ project',
      };
      label = `${label} ${suffix[salaryPeriod]}`;
    }
    if (salaryNegotiable && !label.toLowerCase().includes('negotiable')) {
      label = `${label} (Negotiable)`;
    }
    return label.slice(0, 80);
  };

  const buildFactualProfileOverview = (): string => {
    if (!profile) return '';
    const bits: string[] = [];
    if (profile.industry) bits.push(`operating in ${profile.industry}`);
    if (profile.companySize) bits.push(`with a team of ${profile.companySize} employees`);
    if (profile.country) bits.push(`based in ${profile.country}`);
    if (bits.length === 0) return '';
    return `${companyNameInput.trim() || profile.companyName} is an organization ${bits.join(', ')}.`;
  };

  const applyRoleTemplate = (preset: 'tech' | 'marketing' | 'sales' | 'finance' | 'hr' | 'clear') => {
    if (preset === 'clear') {
      setRoleTitle('');
      setDepartment('');
      setJobCategory('');
      setLocation('');
      setWorkArrangement('');
      setSeniorityLevel('mid');
      setEmploymentType('Full-time');
      setExperienceLevel('Mid-Level (2-4 years)');
      setExperienceYearsMin('2');
      setExperienceYearsMax('4');
      setVacancies('1');
      setPostingDate('');
      setApplicationDeadline('');
      setReportingTo('');
      setWorkSchedule('');
      setWorkingDays('');
      setWorkingHours('');
      setShiftInfo('');
      setProbationPeriod('');
      setContractDuration('');
      setWorkplaceLocation('');
      setRemoteConditions('');
      setSalaryDisclosed(false);
      setSalaryRange('');
      setSalaryMin('');
      setSalaryMax('');
      setSalaryNegotiable(false);
      setPerformanceBonus('');
      setOtherCompensation('');
      setBenefitsInput('');
      setEducationMode('');
      setEducationRequired('');
      setEducationPreferred('');
      setEducationNotes('');
      setSkillsInput('');
      setPreferredSkillsInput('');
      setSoftSkillsInput('');
      setCompanyOverviewInput('');
      setAboutTheTeamInput('');
      setCareerGrowthInput('');
      setAdditionalInfoInput('');
      setJobNotes('');
      setInternalNotes('');
      setApplicationFields([]);
      setAppliedTemplateNotice('');
      setQualityReview(null);
      return;
    }
    const templates: Record<
      Exclude<typeof preset, 'clear'>,
      {
        title: string;
        dept: string;
        loc: string;
        arr: WorkArrangement;
        sen: SeniorityLevel;
        minY: string;
        maxY: string;
        exp: string;
        skills: string;
        prefSkills: string;
        soft: string;
        notes: string;
      }
    > = {
      tech: {
        title: 'Full-Stack Software Engineer',
        dept: 'Engineering',
        loc: 'Dhaka',
        arr: 'hybrid',
        sen: 'mid',
        minY: '2',
        maxY: '4',
        exp: 'Mid-Level (2-4 years)',
        skills: 'TypeScript, React, Node.js, REST API, SQL',
        prefSkills: 'Docker, Redis, Automated Testing',
        soft: 'Problem Solving, Clear Documentation, Ownership',
        notes: 'Own feature delivery end-to-end with clean tests and reliable production deployments.',
      },
      marketing: {
        title: 'Digital Marketing Executive',
        dept: 'Marketing & Growth',
        loc: 'Dhaka',
        arr: 'hybrid',
        sen: 'mid',
        minY: '1',
        maxY: '3',
        exp: 'Mid-Level (1-3 years)',
        skills: 'Meta Ads, Google Ads, SEO, Content Strategy, Analytics',
        prefSkills: 'Email Marketing, GA4, Copywriting',
        soft: 'Analytical Thinking, Creativity, Collaboration',
        notes: 'Drive qualified customer leads, manage monthly ad budgets, and optimize landing conversions.',
      },
      sales: {
        title: 'Business Development Executive',
        dept: 'Sales & Partnerships',
        loc: 'Dhaka',
        arr: 'on_site',
        sen: 'mid',
        minY: '2',
        maxY: '4',
        exp: 'Mid-Level (2-4 years)',
        skills: 'B2B Sales, Client Negotiation, CRM, Lead Generation, Pipeline Management',
        prefSkills: 'Enterprise Proposals, LinkedIn Sales Navigator',
        soft: 'Persuasive Communication, Relationship Building, Goal Orientation',
        notes: 'Close new corporate accounts, run discovery meetings, and achieve quarterly revenue targets.',
      },
      finance: {
        title: 'Accounts & Finance Executive',
        dept: 'Finance & Compliance',
        loc: 'Dhaka',
        arr: 'on_site',
        sen: 'mid',
        minY: '2',
        maxY: '5',
        exp: 'Mid-Level (2-5 years)',
        skills: 'Financial Reporting, Reconciliation, Excel, Tax & VAT, Budgeting',
        prefSkills: 'ERP Software, Cash-Flow Modeling',
        soft: 'Attention to Detail, Integrity, Time Management',
        notes: 'Handle monthly closing, vendor payments, statutory compliance, and cash-flow reporting.',
      },
      hr: {
        title: 'HR & Talent Coordinator',
        dept: 'People & Operations',
        loc: 'Dhaka',
        arr: 'hybrid',
        sen: 'junior',
        minY: '1',
        maxY: '3',
        exp: 'Junior (1-3 years)',
        skills: 'Talent Acquisition, Candidate Screening, Onboarding, Employee Relations, HR Policies',
        prefSkills: 'ATS Tools, Employer Branding',
        soft: 'Empathy, Confidentiality, Structured Communication',
        notes: 'Coordinate hiring pipelines, manage employee onboarding, and support workplace operations.',
      },
    };
    const tpl = templates[preset];
    setRoleTitle(tpl.title);
    setDepartment(tpl.dept);
    setLocation(tpl.loc);
    setWorkArrangement(tpl.arr);
    setSeniorityLevel(tpl.sen);
    setExperienceYearsMin(tpl.minY);
    setExperienceYearsMax(tpl.maxY);
    setExperienceLevel(tpl.exp);
    setSkillsInput(tpl.skills);
    setPreferredSkillsInput(tpl.prefSkills);
    setSoftSkillsInput(tpl.soft);
    setJobNotes(tpl.notes);
    if (!companyOverviewInput.trim()) {
      setCompanyOverviewInput(buildFactualProfileOverview());
    }
    setQualityReview(null);
  };

  const loadJobTemplates = useCallback(async () => {
    if (!user?.uid) return;
    setTemplatesLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'job_templates'), where('companyId', '==', user.uid), limit(50))
      );
      const rows: JobTemplate[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<JobTemplate, 'id'>),
      }));
      setJobTemplates(rows);
      setTemplatesLoaded(true);
    } catch (err) {
      console.error('Failed to load job templates:', err);
    } finally {
      setTemplatesLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    if (activeTab === 'jobs' && !templatesLoaded && !templatesLoading && user?.uid) {
      void loadJobTemplates();
    }
  }, [activeTab, templatesLoaded, templatesLoading, user?.uid, loadJobTemplates]);

  const buildStudioRequestPayload = () => {
    const expLabel = buildExperienceLabel();
    const minN = experienceYearsMin.trim() !== '' ? Number(experienceYearsMin) : null;
    const maxN = experienceYearsMax.trim() !== '' ? Number(experienceYearsMax) : null;
    const vacN = vacancies.trim() !== '' ? Math.max(1, Math.min(500, Number(vacancies) || 1)) : null;
    const salMinN = salaryMin.trim() !== '' ? Number(salaryMin) : null;
    const salMaxN = salaryMax.trim() !== '' ? Number(salaryMax) : null;
    return {
      companyName: companyNameInput.trim() || companyDoc?.companyName || 'Hiring Company',
      companyOverview:
        companyOverviewInput.trim() ||
        companyDoc?.description ||
        companyDoc?.tagline ||
        buildFactualProfileOverview(),
      companyIndustry: companyDoc?.industry || profile?.industry || '',
      companySize: companyDoc?.companySize || profile?.companySize || '',
      companyCountry: companyDoc?.country || profile?.country || '',
      companyWebsite: companyDoc?.website || profile?.companyWebsite || '',
      roleTitle: roleTitle.trim(),
      department: department.trim() || 'General',
      jobCategory: jobCategory.trim(),
      location: location.trim() || 'Unspecified',
      workArrangement,
      seniorityLevel,
      employmentType,
      experienceLevel: expLabel,
      experienceYearsMin: minN !== null && Number.isFinite(minN) ? minN : null,
      experienceYearsMax: maxN !== null && Number.isFinite(maxN) ? maxN : null,
      vacancies: vacN,
      postingDate: postingDate.trim(),
      applicationDeadline: applicationDeadline.trim(),
      reportingTo: reportingTo.trim(),
      workSchedule: workSchedule.trim(),
      workingDays: workingDays.trim(),
      workingHours: workingHours.trim(),
      shiftInfo: shiftInfo.trim(),
      probationPeriod: probationPeriod.trim(),
      contractDuration: contractDuration.trim(),
      workplaceLocation: workplaceLocation.trim(),
      remoteConditions: remoteConditions.trim(),
      salaryDisclosed,
      salaryRange: buildEffectiveSalaryLabel(),
      salaryMin: salMinN !== null && Number.isFinite(salMinN) ? salMinN : null,
      salaryMax: salMaxN !== null && Number.isFinite(salMaxN) ? salMaxN : null,
      salaryNegotiable,
      salaryCurrency: salaryCurrency.trim(),
      salaryPeriod,
      performanceBonus: performanceBonus.trim(),
      otherCompensation: otherCompensation.trim(),
      benefits: parseCommaList(benefitsInput, 15),
      educationMode,
      educationRequired: educationRequired.trim(),
      educationPreferred: educationPreferred.trim(),
      educationNotes: educationNotes.trim(),
      aboutTheTeam: aboutTheTeamInput.trim(),
      careerGrowth: careerGrowthInput.trim(),
      additionalInfo: additionalInfoInput.trim(),
      keySkills: parseCommaList(skillsInput, 15),
      preferredSkills: parseCommaList(preferredSkillsInput, 15),
      softSkills: parseCommaList(softSkillsInput, 10),
      notes: jobNotes.trim(),
      language: jobLanguage,
      tone: jobTone,
    };
  };

  const handleStartManualDraft = () => {
    setLastStudioJobId('');
    const cleanTitle = roleTitle.trim() || 'Open Position';
    if (!roleTitle.trim()) setRoleTitle(cleanTitle);
    const parsedSkills = parseCommaList(skillsInput, 15);
    const parsedPrefSkills = parseCommaList(preferredSkillsInput, 15);
    const parsedSoftSkills = parseCommaList(softSkillsInput, 10);
    const expLabel = buildExperienceLabel();
    const salaryLabel = buildEffectiveSalaryLabel();
    const reqQuals = [`Relevant experience in ${cleanTitle} (${expLabel}).`];
    if (educationMode === 'none') {
      reqQuals.push('No specific academic degree required — relevant capability matters most.');
    } else if (educationMode === 'equivalent') {
      reqQuals.push(
        educationRequired.trim()
          ? `${educationRequired.trim()} (equivalent practical experience accepted).`
          : 'Relevant degree or equivalent practical experience accepted.'
      );
    } else if (educationRequired.trim()) {
      reqQuals.push(`Mandatory education: ${educationRequired.trim()}.`);
    }
    const prefQuals: string[] = [];
    if (educationPreferred.trim()) prefQuals.push(`Preferred education: ${educationPreferred.trim()}.`);
    const socialSummaryLines = [
      `Location: ${location.trim() || 'Unspecified'} · Experience: ${expLabel}`,
      salaryDisclosed && salaryLabel !== 'Not disclosed' ? `Compensation: ${salaryLabel}` : '',
      applicationDeadline.trim() ? `Deadline: ${applicationDeadline.trim()}` : '',
    ].filter(Boolean);
    setGeneratedDraft({
      companyOverview: companyOverviewInput.trim() || buildFactualProfileOverview(),
      summary: `${companyNameInput.trim() || 'Our Company'} is hiring a ${cleanTitle} (${expLabel}) in ${location.trim() || 'Unspecified'}.`,
      aboutTheRole: jobNotes.trim() || '',
      aboutTheTeam: aboutTheTeamInput.trim(),
      responsibilities: [
        `Lead core ${department.trim() || cleanTitle} workflows with clear, measurable outcomes.`,
        'Collaborate with cross-functional team members to deliver quarterly priorities on schedule.',
        'Maintain clear documentation and share concise progress updates with stakeholders.',
      ],
      requiredSkills: parsedSkills.length > 0 ? parsedSkills : [cleanTitle],
      preferredSkills: parsedPrefSkills,
      softSkills: parsedSoftSkills,
      qualifications: reqQuals,
      preferredQualifications: prefQuals,
      workingEnvironment: [
        workArrangement ? `Work arrangement: ${workArrangement.replace('_', '-')}.` : '',
        workingDays.trim() || workSchedule.trim() ? `Schedule: ${[workingDays.trim(), workingHours.trim() || workSchedule.trim()].filter(Boolean).join(', ')}.` : '',
        reportingTo.trim() ? `Reports to: ${reportingTo.trim()}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      careerGrowth: careerGrowthInput.trim(),
      additionalInfo: additionalInfoInput.trim(),
      applicationInstructions:
        'Upload your latest resume using the application form on this page — no account required.' +
        (applicationDeadline.trim() ? ` Application deadline: ${applicationDeadline.trim()}.` : ''),
      semanticAliases: [],
      facebookPost: [
        `We're Hiring: ${cleanTitle} at ${companyNameInput.trim() || 'Our Company'}`,
        '',
        ...socialSummaryLines,
        '',
        'Apply directly with your CV:',
        '{{APPLY_LINK}}',
        '',
        '#Hiring #Careers #HireMe',
      ].join('\n'),
      linkedinPost: [
        `We are hiring a ${cleanTitle} to join ${companyNameInput.trim() || 'our team'} (${department.trim() || 'General'}).`,
        '',
        ...socialSummaryLines,
        parsedSkills.length > 0 ? `Core skills: ${parsedSkills.slice(0, 6).join(', ')}` : '',
        '',
        'Review full details and submit your CV:',
        '{{APPLY_LINK}}',
        '',
        '#Hiring #Careers #Opportunities',
      ]
        .filter((line, i, arr) => !(line === '' && arr[i - 1] === ''))
        .join('\n'),
    });
    setQualityReview(null);
    setJobPreviewMode('edit');
  };

  // Generate AI Job Post via Python + Active AI Key Pool
  const handleGenerateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Job generation unlocks after admin verification.', 'error');
      return;
    }
    if (!roleTitle.trim()) {
      showBanner('Enter a role title to generate a job post.', 'error');
      return;
    }
    setGeneratingJob(true);
    setBannerMsg(null);
    setLastStudioJobId('');
    setQualityReview(null);
    try {
      const reqPayload = buildStudioRequestPayload();
      const data = await apiGenerateJobPost({
        ...reqPayload,
        applyUrl: `${window.location.origin}/apply/{{JOB_ID}}`,
      });
      setGeneratedDraft({
        companyOverview: data.companyOverview ?? reqPayload.companyOverview ?? '',
        summary: data.summary,
        aboutTheRole: data.aboutTheRole || '',
        aboutTheTeam: data.aboutTheTeam ?? reqPayload.aboutTheTeam ?? '',
        responsibilities: data.responsibilities,
        requiredSkills: data.requiredSkills,
        preferredSkills: data.preferredSkills || reqPayload.preferredSkills || [],
        softSkills: data.softSkills || reqPayload.softSkills || [],
        qualifications: data.qualifications,
        preferredQualifications: data.preferredQualifications || [],
        workingEnvironment: data.workingEnvironment || '',
        careerGrowth: data.careerGrowth ?? reqPayload.careerGrowth ?? '',
        additionalInfo: data.additionalInfo ?? reqPayload.additionalInfo ?? '',
        applicationInstructions: data.applicationInstructions || '',
        semanticAliases: data.semanticAliases || [],
        facebookPost: data.facebookPost,
        linkedinPost: data.linkedinPost || '',
        rotatedSlot: data.meta?.rotatedSlot,
        fallbackUsed: data.meta?.fallbackUsed,
      });
      setExperienceLevel(reqPayload.experienceLevel);
      setJobPreviewMode('edit');
      showBanner(
        data.meta?.fallbackUsed
          ? 'Structured role draft ready (configure an AI key in Super Admin for custom LLM copy).'
          : `Professional job ad drafted with AI (${data.meta?.model || data.meta?.rotatedSlot || 'active model'}).`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to generate job post.', 'error');
    } finally {
      setGeneratingJob(false);
    }
  };

  const handleRefineJobDraft = async (instructionOverride?: string, targetSection = 'all') => {
    if (!generatedDraft || isPendingReview) return;
    const instruction = (instructionOverride || refineInstruction).trim();
    if (!instruction && targetSection === 'all') {
      showBanner('Enter a short instruction to refine this draft (e.g. "Make it more concise").', 'error');
      return;
    }
    setRefiningJob(true);
    setRefiningSection(targetSection);
    setBannerMsg(null);
    try {
      const reqPayload = buildStudioRequestPayload();
      const data = await apiGenerateJobPost({
        ...reqPayload,
        keySkills: generatedDraft.requiredSkills,
        preferredSkills: generatedDraft.preferredSkills || [],
        softSkills: generatedDraft.softSkills || [],
        targetSection,
        refineInstruction:
          instruction || `Improve clarity, specificity, and professional quality for ${targetSection}.`,
        existingDraft: {
          companyOverview: generatedDraft.companyOverview || '',
          summary: generatedDraft.summary,
          aboutTheRole: generatedDraft.aboutTheRole || '',
          aboutTheTeam: generatedDraft.aboutTheTeam || '',
          responsibilities: generatedDraft.responsibilities,
          requiredSkills: generatedDraft.requiredSkills,
          preferredSkills: generatedDraft.preferredSkills || [],
          softSkills: generatedDraft.softSkills || [],
          qualifications: generatedDraft.qualifications,
          preferredQualifications: generatedDraft.preferredQualifications || [],
          workingEnvironment: generatedDraft.workingEnvironment || '',
          careerGrowth: generatedDraft.careerGrowth || '',
          additionalInfo: generatedDraft.additionalInfo || '',
          applicationInstructions: generatedDraft.applicationInstructions || '',
          semanticAliases: generatedDraft.semanticAliases || [],
          facebookPost: generatedDraft.facebookPost,
          linkedinPost: generatedDraft.linkedinPost || '',
        },
        applyUrl: `${window.location.origin}/apply/{{JOB_ID}}`,
      });
      setGeneratedDraft({
        companyOverview: data.companyOverview ?? generatedDraft.companyOverview ?? '',
        summary: data.summary,
        aboutTheRole: data.aboutTheRole ?? generatedDraft.aboutTheRole ?? '',
        aboutTheTeam: data.aboutTheTeam ?? generatedDraft.aboutTheTeam ?? '',
        responsibilities: data.responsibilities,
        requiredSkills: data.requiredSkills,
        preferredSkills: data.preferredSkills ?? generatedDraft.preferredSkills ?? [],
        softSkills: data.softSkills ?? generatedDraft.softSkills ?? [],
        qualifications: data.qualifications,
        preferredQualifications:
          data.preferredQualifications ?? generatedDraft.preferredQualifications ?? [],
        workingEnvironment: data.workingEnvironment ?? generatedDraft.workingEnvironment ?? '',
        careerGrowth: data.careerGrowth ?? generatedDraft.careerGrowth ?? '',
        additionalInfo: data.additionalInfo ?? generatedDraft.additionalInfo ?? '',
        applicationInstructions:
          data.applicationInstructions ?? generatedDraft.applicationInstructions ?? '',
        semanticAliases: data.semanticAliases || generatedDraft.semanticAliases || [],
        facebookPost: data.facebookPost,
        linkedinPost: data.linkedinPost ?? generatedDraft.linkedinPost ?? '',
        rotatedSlot: data.meta?.rotatedSlot,
        fallbackUsed: data.meta?.fallbackUsed,
      });
      if (!instructionOverride) setRefineInstruction('');
      setQualityReview(null);
      showBanner(
        data.meta?.fallbackUsed
          ? 'Section updated from structured template (add an active AI key in Super Admin for custom rewrites).'
          : targetSection !== 'all'
            ? `Refined ${targetSection} section — other sections preserved.`
            : `Refined job draft using AI (${data.meta?.model || 'active model'}).`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to refine job draft.', 'error');
    } finally {
      setRefiningJob(false);
      setRefiningSection('');
    }
  };

  const handleRunQualityReview = async (switchTab = true) => {
    if (!generatedDraft || isPendingReview) return;
    setReviewLoading(true);
    if (switchTab) setJobPreviewMode('review');
    try {
      const reqPayload = buildStudioRequestPayload();
      const report = await apiReviewJobPost({
        ...reqPayload,
        companyOverview: generatedDraft.companyOverview || '',
        summary: generatedDraft.summary,
        aboutTheRole: generatedDraft.aboutTheRole || '',
        aboutTheTeam: generatedDraft.aboutTheTeam || '',
        responsibilities: generatedDraft.responsibilities,
        qualifications: generatedDraft.qualifications,
        preferredQualifications: generatedDraft.preferredQualifications || [],
        requiredSkills: generatedDraft.requiredSkills,
        preferredSkills: generatedDraft.preferredSkills || [],
        softSkills: generatedDraft.softSkills || [],
        workingEnvironment: generatedDraft.workingEnvironment || '',
        careerGrowth: generatedDraft.careerGrowth || '',
        additionalInfo: generatedDraft.additionalInfo || '',
        applicationInstructions: generatedDraft.applicationInstructions || '',
        facebookPost: generatedDraft.facebookPost,
        linkedinPost: generatedDraft.linkedinPost || '',
      });
      setQualityReview(report);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to run quality review.', 'error');
    } finally {
      setReviewLoading(false);
    }
  };

  const buildCurrentPostingDetails = (publishingStateOverride?: JobPublishingState): JobPostingDetails => {
    const vacN = vacancies.trim() !== '' ? Math.max(1, Math.min(500, Math.round(Number(vacancies) || 1))) : undefined;
    const minN = experienceYearsMin.trim() !== '' ? Math.max(0, Math.min(40, Number(experienceYearsMin))) : undefined;
    const maxN = experienceYearsMax.trim() !== '' ? Math.max(0, Math.min(40, Number(experienceYearsMax))) : undefined;
    const salMinN = salaryMin.trim() !== '' ? Math.max(0, Number(salaryMin)) : undefined;
    const salMaxN = salaryMax.trim() !== '' ? Math.max(0, Number(salaryMax)) : undefined;
    const benefits = parseCommaList(benefitsInput, 15);
    const reqSkillsLower = new Set(
      (generatedDraft?.requiredSkills || []).map((s) => s.trim().toLowerCase()).filter(Boolean)
    );
    const prefSkills = (generatedDraft?.preferredSkills || [])
      .map((s) => s.trim())
      .filter((s) => s && !reqSkillsLower.has(s.toLowerCase()))
      .slice(0, 15);
    const softSkills = (generatedDraft?.softSkills || []).map((s) => s.trim()).filter(Boolean).slice(0, 10);
    const prefQuals = (generatedDraft?.preferredQualifications || [])
      .map((q) => q.trim())
      .filter(Boolean)
      .slice(0, 10);
    const safePageConfig: JobPageConfig = {
      ...(pageConfig.sectionOrder?.length ? { sectionOrder: pageConfig.sectionOrder } : {}),
      ...(pageConfig.hiddenSections?.length ? { hiddenSections: pageConfig.hiddenSections } : {}),
      ...(pageConfig.brandColor ? { brandColor: pageConfig.brandColor.slice(0, 20) } : {}),
      ...(pageConfig.companyLogoUrl?.trim() ? { companyLogoUrl: pageConfig.companyLogoUrl.trim().slice(0, 500) } : {}),
      showSalary: pageConfig.showSalary !== false,
      showReportingTo: pageConfig.showReportingTo !== false,
      showDeadline: pageConfig.showDeadline !== false,
      showVacancies: pageConfig.showVacancies !== false,
    };
    const safeFields = applicationFields.slice(0, 15).map((f) => ({
      id: f.id.slice(0, 40),
      label: f.label.trim().slice(0, 120),
      type: f.type,
      required: Boolean(f.required),
      ...(f.description?.trim() ? { description: f.description.trim().slice(0, 240) } : {}),
      ...(f.placeholder?.trim() ? { placeholder: f.placeholder.trim().slice(0, 120) } : {}),
      ...(f.options?.length ? { options: f.options.map((o) => o.trim().slice(0, 80)).filter(Boolean).slice(0, 20) } : {}),
    }));

    const details: JobPostingDetails = {
      salaryDisclosed,
      salaryCurrency: salaryCurrency.trim().slice(0, 10),
      salaryPeriod,
      salaryNegotiable,
      reviewStatus,
      ...(publishingStateOverride ? { publishingState: publishingStateOverride } : {}),
      ...(workArrangement ? { workArrangement } : {}),
      ...(seniorityLevel ? { seniorityLevel } : {}),
      ...(jobCategory.trim() ? { jobCategory: jobCategory.trim().slice(0, 80) } : {}),
      ...(postingDate.trim() ? { postingDate: postingDate.trim().slice(0, 20) } : {}),
      ...(vacN !== undefined ? { vacancies: vacN } : {}),
      ...(applicationDeadline.trim() ? { applicationDeadline: applicationDeadline.trim().slice(0, 20) } : {}),
      ...(reportingTo.trim() ? { reportingTo: reportingTo.trim().slice(0, 100) } : {}),
      ...(workSchedule.trim() ? { workSchedule: workSchedule.trim().slice(0, 140) } : {}),
      ...(workingDays.trim() ? { workingDays: workingDays.trim().slice(0, 80) } : {}),
      ...(workingHours.trim() ? { workingHours: workingHours.trim().slice(0, 80) } : {}),
      ...(shiftInfo.trim() ? { shiftInfo: shiftInfo.trim().slice(0, 80) } : {}),
      ...(probationPeriod.trim() ? { probationPeriod: probationPeriod.trim().slice(0, 80) } : {}),
      ...(contractDuration.trim() ? { contractDuration: contractDuration.trim().slice(0, 80) } : {}),
      ...(workplaceLocation.trim() ? { workplaceLocation: workplaceLocation.trim().slice(0, 160) } : {}),
      ...(remoteConditions.trim() ? { remoteConditions: remoteConditions.trim().slice(0, 200) } : {}),
      ...(minN !== undefined && Number.isFinite(minN) ? { experienceYearsMin: minN } : {}),
      ...(maxN !== undefined && Number.isFinite(maxN) ? { experienceYearsMax: maxN } : {}),
      ...(salMinN !== undefined && Number.isFinite(salMinN) ? { salaryMin: salMinN } : {}),
      ...(salMaxN !== undefined && Number.isFinite(salMaxN) ? { salaryMax: salMaxN } : {}),
      ...(performanceBonus.trim() ? { performanceBonus: performanceBonus.trim().slice(0, 160) } : {}),
      ...(otherCompensation.trim() ? { otherCompensation: otherCompensation.trim().slice(0, 240) } : {}),
      ...(benefits.length > 0 ? { benefits } : {}),
      ...(generatedDraft?.companyOverview?.trim()
        ? { companyOverview: generatedDraft.companyOverview.trim().slice(0, 1200) }
        : {}),
      ...(generatedDraft?.aboutTheRole?.trim()
        ? { aboutTheRole: generatedDraft.aboutTheRole.trim().slice(0, 1200) }
        : {}),
      ...((generatedDraft?.aboutTheTeam ?? aboutTheTeamInput).trim()
        ? { aboutTheTeam: (generatedDraft?.aboutTheTeam ?? aboutTheTeamInput).trim().slice(0, 800) }
        : {}),
      ...((generatedDraft?.careerGrowth ?? careerGrowthInput).trim()
        ? { careerGrowth: (generatedDraft?.careerGrowth ?? careerGrowthInput).trim().slice(0, 800) }
        : {}),
      ...((generatedDraft?.additionalInfo ?? additionalInfoInput).trim()
        ? { additionalInfo: (generatedDraft?.additionalInfo ?? additionalInfoInput).trim().slice(0, 800) }
        : {}),
      ...(educationMode ? { educationMode } : {}),
      ...(educationRequired.trim() ? { educationRequired: educationRequired.trim().slice(0, 240) } : {}),
      ...(educationPreferred.trim() ? { educationPreferred: educationPreferred.trim().slice(0, 240) } : {}),
      ...(educationNotes.trim() ? { educationNotes: educationNotes.trim().slice(0, 300) } : {}),
      ...(prefQuals.length > 0 ? { preferredQualifications: prefQuals } : {}),
      ...(prefSkills.length > 0 ? { preferredSkills: prefSkills } : {}),
      ...(softSkills.length > 0 ? { softSkills } : {}),
      ...(generatedDraft?.workingEnvironment?.trim()
        ? { workingEnvironment: generatedDraft.workingEnvironment.trim().slice(0, 600) }
        : {}),
      ...(generatedDraft?.applicationInstructions?.trim()
        ? { applicationInstructions: generatedDraft.applicationInstructions.trim().slice(0, 600) }
        : {}),
      ...(generatedDraft?.linkedinPost?.trim()
        ? { linkedinPost: generatedDraft.linkedinPost.trim().slice(0, 3000) }
        : {}),
      pageConfig: safePageConfig,
      ...(safeFields.length > 0 ? { applicationFields: safeFields } : {}),
    };
    return details;
  };

  // Save Draft or Publish Job (supports creating new jobs or updating existing jobs/drafts)
  const handleSaveOrPublishJob = async (targetStatus: 'draft' | 'published') => {
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Job actions unlock once verified.', 'error');
      return;
    }
    if (!generatedDraft || roleTitle.trim().length < 2) {
      showBanner('Role title (at least 2 characters) and draft content are required.', 'error');
      return;
    }
    setPublishingJob(true);
    const jobId = editingJobId || generateSafeId('job');
    const applyUrl = getApplyUrl(jobId);
    const finalFbPost = generatedDraft.facebookPost
      .replace(/\{\{JOB_ID\}\}/g, jobId)
      .replace(/\{\{APPLY_LINK\}\}/g, applyUrl);
    const finalLiPost = (generatedDraft.linkedinPost || '')
      .replace(/\{\{JOB_ID\}\}/g, jobId)
      .replace(/\{\{APPLY_LINK\}\}/g, applyUrl);

    const safeResponsibilities =
      generatedDraft.responsibilities.map((r) => r.trim()).filter(Boolean).slice(0, 12);
    const safeSkills =
      generatedDraft.requiredSkills.map((s) => s.trim()).filter(Boolean).slice(0, 15);
    const safeQualifications =
      generatedDraft.qualifications.map((q) => q.trim()).filter(Boolean).slice(0, 10);
    const safeSemanticAliases = (generatedDraft.semanticAliases || [])
      .map((a) => a.trim().slice(0, 180))
      .filter(Boolean)
      .slice(0, 25);

    saveLocalJobAliases(jobId, safeSemanticAliases);

    const effectiveExp = buildExperienceLabel();
    const effectiveSalary = buildEffectiveSalaryLabel();
    const postingDetails = buildCurrentPostingDetails(
      targetStatus === 'published' ? 'active' : 'paused'
    );
    if (finalLiPost.trim()) {
      postingDetails.linkedinPost = finalLiPost.trim().slice(0, 3000);
    } else {
      delete postingDetails.linkedinPost;
    }

    const basePayload = {
      companyName: (companyNameInput.trim() || 'Hiring Company').slice(0, 120),
      title: roleTitle.trim().slice(0, 140),
      department: (department.trim() || 'General').slice(0, 80),
      location: (location.trim() || 'Unspecified').slice(0, 120),
      employmentType: (employmentType.trim() || 'Full-time').slice(0, 40),
      experienceLevel: effectiveExp,
      salaryRange: effectiveSalary,
      summary: (generatedDraft.summary.trim() || `${roleTitle.trim()} role`).slice(0, 1500),
      responsibilities:
        safeResponsibilities.length > 0 ? safeResponsibilities : [`Deliver core ${roleTitle.trim()} outcomes.`],
      requiredSkills: safeSkills.length > 0 ? safeSkills : [roleTitle.trim()],
      qualifications:
        safeQualifications.length > 0 ? safeQualifications : ['Relevant practical or domain experience.'],
      facebookPost: finalFbPost.slice(0, 3000),
      language: jobLanguage,
      status: targetStatus,
      updatedAt: serverTimestamp(),
    };
    const payloadWithAliases =
      safeSemanticAliases.length > 0 ? { ...basePayload, semanticAliases: safeSemanticAliases } : basePayload;
    const fullPayload = { ...payloadWithAliases, postingDetails };

    const writeJobDoc = async (docPayload: Record<string, unknown>) => {
      if (editingJobId) {
        await updateDoc(doc(db, 'jobs', editingJobId), docPayload);
      } else {
        await setDoc(doc(db, 'jobs', jobId), {
          ...docPayload,
          companyId: user.uid,
          completedAt: null,
          purgeAfterAt: null,
          createdAt: serverTimestamp(),
        });
      }
    };

    try {
      try {
        await writeJobDoc(fullPayload);
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('permission') || msg.includes('missing or insufficient')) {
          try {
            await writeJobDoc(payloadWithAliases);
          } catch (innerErr) {
            const innerMsg = innerErr instanceof Error ? innerErr.message.toLowerCase() : '';
            if (safeSemanticAliases.length > 0 && (innerMsg.includes('permission') || innerMsg.includes('missing or insufficient'))) {
              await writeJobDoc(basePayload);
            } else {
              throw innerErr;
            }
          }
        } else {
          throw err;
        }
      }

      // Strictly private internal recruiter notes — NEVER stored in public jobs/{jobId}
      if (internalNotes.trim() || editingJobId) {
        try {
          await setDoc(
            doc(db, 'jobs', jobId, 'private_meta', 'recruiter'),
            {
              internalNotes: internalNotes.trim().slice(0, 1500),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch (metaErr) {
          console.warn('Could not save private recruiter meta:', metaErr);
        }
      }

      const wasEditing = Boolean(editingJobId);
      setGeneratedDraft(null);
      setEditingJobId(null);
      setRoleTitle('');
      setJobNotes('');
      setInternalNotes('');
      setAppliedTemplateNotice('');
      setRefineInstruction('');
      setQualityReview(null);
      setReviewStatus('draft');
      await loadWorkspaceData();
      setSelectedJobId(jobId);
      setLastStudioJobId(jobId);
      showBanner(
        targetStatus === 'draft'
          ? wasEditing
            ? 'Job draft updated.'
            : 'Job saved as draft.'
          : wasEditing
            ? 'Job updated and live — share links ready below.'
            : 'Job published! Share your CV drop link or preview the candidate page below.'
      );
    } catch (err) {
      console.error('Failed to save/publish job:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to save job post.', 'error');
    } finally {
      setPublishingJob(false);
    }
  };

  const handleStartEditJob = (job: JobPost) => {
    const pd = job.postingDetails || {};
    setEditingJobId(job.id);
    setLastStudioJobId('');
    setRoleTitle(job.title);
    setDepartment(job.department);
    setJobCategory(pd.jobCategory || '');
    setLocation(job.location);
    setEmploymentType(job.employmentType);
    setExperienceLevel(job.experienceLevel);
    setWorkArrangement(pd.workArrangement || '');
    setSeniorityLevel(pd.seniorityLevel || '');
    setVacancies(pd.vacancies ? String(pd.vacancies) : '1');
    setPostingDate(pd.postingDate || '');
    setApplicationDeadline(pd.applicationDeadline || '');
    setReportingTo(pd.reportingTo || '');
    setWorkSchedule(pd.workSchedule || '');
    setWorkingDays(pd.workingDays || '');
    setWorkingHours(pd.workingHours || '');
    setShiftInfo(pd.shiftInfo || '');
    setProbationPeriod(pd.probationPeriod || '');
    setContractDuration(pd.contractDuration || '');
    setWorkplaceLocation(pd.workplaceLocation || '');
    setRemoteConditions(pd.remoteConditions || '');
    setExperienceYearsMin(
      typeof pd.experienceYearsMin === 'number' ? String(pd.experienceYearsMin) : ''
    );
    setExperienceYearsMax(
      typeof pd.experienceYearsMax === 'number' ? String(pd.experienceYearsMax) : ''
    );
    const undisclosed =
      pd.salaryDisclosed === false ||
      !job.salaryRange ||
      ['not disclosed', 'undisclosed'].includes(job.salaryRange.trim().toLowerCase());
    setSalaryDisclosed(!undisclosed);
    setSalaryCurrency(pd.salaryCurrency || 'BDT');
    setSalaryPeriod(pd.salaryPeriod || 'monthly');
    setSalaryRange(undisclosed ? '' : job.salaryRange);
    setSalaryMin(typeof pd.salaryMin === 'number' ? String(pd.salaryMin) : '');
    setSalaryMax(typeof pd.salaryMax === 'number' ? String(pd.salaryMax) : '');
    setSalaryNegotiable(Boolean(pd.salaryNegotiable));
    setPerformanceBonus(pd.performanceBonus || '');
    setOtherCompensation(pd.otherCompensation || '');
    setBenefitsInput((pd.benefits || []).join(', '));
    setEducationMode(pd.educationMode || '');
    setEducationRequired(pd.educationRequired || '');
    setEducationPreferred(pd.educationPreferred || '');
    setEducationNotes(pd.educationNotes || '');
    setSkillsInput(job.requiredSkills.join(', '));
    setPreferredSkillsInput((pd.preferredSkills || []).join(', '));
    setSoftSkillsInput((pd.softSkills || []).join(', '));
    setCompanyOverviewInput(pd.companyOverview || '');
    setAboutTheTeamInput(pd.aboutTheTeam || '');
    setCareerGrowthInput(pd.careerGrowth || '');
    setAdditionalInfoInput(pd.additionalInfo || '');
    setPageConfig({
      sectionOrder: pd.pageConfig?.sectionOrder?.length
        ? [...pd.pageConfig.sectionOrder]
        : [...DEFAULT_JOB_SECTION_ORDER],
      hiddenSections: pd.pageConfig?.hiddenSections ? [...pd.pageConfig.hiddenSections] : [],
      brandColor: pd.pageConfig?.brandColor || '#09090b',
      companyLogoUrl: pd.pageConfig?.companyLogoUrl || '',
      showSalary: pd.pageConfig?.showSalary !== false,
      showReportingTo: pd.pageConfig?.showReportingTo !== false,
      showDeadline: pd.pageConfig?.showDeadline !== false,
      showVacancies: pd.pageConfig?.showVacancies !== false,
    });
    setApplicationFields(pd.applicationFields ? pd.applicationFields.map((f) => ({ ...f })) : []);
    setInternalNotes('');
    setAppliedTemplateNotice('');
    setJobLanguage(job.language || 'en');
    setReviewStatus(pd.reviewStatus || 'draft');
    setJobNotes(pd.aboutTheRole || '');
    setQualityReview(null);
    setJobPreviewMode('edit');
    const mergedAliases = job.semanticAliases?.length ? job.semanticAliases : loadLocalJobAliases(job.id);
    setGeneratedDraft({
      companyOverview: pd.companyOverview || '',
      summary: job.summary,
      aboutTheRole: pd.aboutTheRole || '',
      aboutTheTeam: pd.aboutTheTeam || '',
      responsibilities: [...job.responsibilities],
      requiredSkills: [...job.requiredSkills],
      preferredSkills: [...(pd.preferredSkills || [])],
      softSkills: [...(pd.softSkills || [])],
      qualifications: [...job.qualifications],
      preferredQualifications: [...(pd.preferredQualifications || [])],
      workingEnvironment: pd.workingEnvironment || '',
      careerGrowth: pd.careerGrowth || '',
      additionalInfo: pd.additionalInfo || '',
      applicationInstructions: pd.applicationInstructions || '',
      semanticAliases: [...mergedAliases],
      facebookPost: job.facebookPost,
      linkedinPost: pd.linkedinPost || '',
    });
    // Best-effort load of strictly private internal recruiter notes
    void getDoc(doc(db, 'jobs', job.id, 'private_meta', 'recruiter'))
      .then((snap) => {
        if (snap.exists()) {
          const data = snap.data() as { internalNotes?: string };
          if (typeof data.internalNotes === 'string') {
            setInternalNotes(data.internalNotes);
          }
        }
      })
      .catch(() => {
        // Ignore gracefully if no private meta exists yet
      });
    setActiveTab('jobs');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelEditJob = () => {
    setEditingJobId(null);
    setLastStudioJobId('');
    setGeneratedDraft(null);
    setRoleTitle('');
    setJobNotes('');
    setInternalNotes('');
    setAppliedTemplateNotice('');
    setRefineInstruction('');
    setQualityReview(null);
    setReviewStatus('draft');
  };

  const handleSaveJobTemplate = async (templateName: string) => {
    if (!user?.uid) return;
    if (!roleTitle.trim() && !generatedDraft) {
      showBanner('Enter a role title or draft content before saving a template.', 'error');
      return;
    }
    const tplId = generateSafeId('tpl');
    const cleanPd = buildCurrentPostingDetails();
    // Never bake stale time-sensitive fields into reusable templates
    delete cleanPd.applicationDeadline;
    delete cleanPd.postingDate;
    delete cleanPd.salaryMin;
    delete cleanPd.salaryMax;
    delete cleanPd.publishingState;
    try {
      await setDoc(doc(db, 'job_templates', tplId), {
        companyId: user.uid,
        name: templateName.slice(0, 80),
        category: jobCategory.trim().slice(0, 80),
        roleTitle: (roleTitle.trim() || 'Untitled Template').slice(0, 140),
        department: (department.trim() || 'General').slice(0, 80),
        location: (location.trim() || 'Unspecified').slice(0, 120),
        employmentType: (employmentType.trim() || 'Full-time').slice(0, 40),
        experienceLevel: buildExperienceLabel(),
        summary: (generatedDraft?.summary || '').slice(0, 1500),
        responsibilities: (generatedDraft?.responsibilities || []).map((r) => r.trim()).filter(Boolean).slice(0, 12),
        requiredSkills: (generatedDraft?.requiredSkills?.length ? generatedDraft.requiredSkills : parseCommaList(skillsInput, 15)).slice(0, 15),
        qualifications: (generatedDraft?.qualifications || []).map((q) => q.trim()).filter(Boolean).slice(0, 10),
        language: jobLanguage,
        postingDetails: cleanPd,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await loadJobTemplates();
      showBanner(`Saved reusable template "${templateName}".`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to save template.', 'error');
    }
  };

  const handleApplyJobTemplate = (tpl: JobTemplate) => {
    const pd = tpl.postingDetails || {};
    setEditingJobId(null);
    setLastStudioJobId('');
    setRoleTitle(tpl.roleTitle || '');
    setDepartment(tpl.department || '');
    setJobCategory(tpl.category || pd.jobCategory || '');
    setLocation(tpl.location || '');
    setEmploymentType(tpl.employmentType || 'Full-time');
    setExperienceLevel(tpl.experienceLevel || 'Mid-Level (2-4 years)');
    setWorkArrangement(pd.workArrangement || '');
    setSeniorityLevel(pd.seniorityLevel || '');
    setWorkingDays(pd.workingDays || '');
    setWorkingHours(pd.workingHours || '');
    setWorkSchedule(pd.workSchedule || '');
    setShiftInfo(pd.shiftInfo || '');
    setProbationPeriod(pd.probationPeriod || '');
    setContractDuration(pd.contractDuration || '');
    setWorkplaceLocation(pd.workplaceLocation || '');
    setRemoteConditions(pd.remoteConditions || '');
    setReportingTo(pd.reportingTo || '');
    setBenefitsInput((pd.benefits || []).join(', '));
    setPerformanceBonus(pd.performanceBonus || '');
    setOtherCompensation(pd.otherCompensation || '');
    setEducationMode(pd.educationMode || '');
    setEducationRequired(pd.educationRequired || '');
    setEducationPreferred(pd.educationPreferred || '');
    setEducationNotes(pd.educationNotes || '');
    setSkillsInput((tpl.requiredSkills || []).join(', '));
    setPreferredSkillsInput((pd.preferredSkills || []).join(', '));
    setSoftSkillsInput((pd.softSkills || []).join(', '));
    setCompanyOverviewInput(pd.companyOverview || '');
    setAboutTheTeamInput(pd.aboutTheTeam || '');
    setCareerGrowthInput(pd.careerGrowth || '');
    setAdditionalInfoInput(pd.additionalInfo || '');
    if (pd.pageConfig) {
      setPageConfig({
        sectionOrder: pd.pageConfig.sectionOrder?.length
          ? [...pd.pageConfig.sectionOrder]
          : [...DEFAULT_JOB_SECTION_ORDER],
        hiddenSections: pd.pageConfig.hiddenSections ? [...pd.pageConfig.hiddenSections] : [],
        brandColor: pd.pageConfig.brandColor || '#09090b',
        companyLogoUrl: pd.pageConfig.companyLogoUrl || '',
        showSalary: pd.pageConfig.showSalary !== false,
        showReportingTo: pd.pageConfig.showReportingTo !== false,
        showDeadline: pd.pageConfig.showDeadline !== false,
        showVacancies: pd.pageConfig.showVacancies !== false,
      });
    }
    setApplicationFields(pd.applicationFields ? pd.applicationFields.map((f) => ({ ...f })) : []);
    setJobLanguage(tpl.language || 'en');
    // Explicitly clear stale time-sensitive fields so outdated numbers are never published by mistake
    setSalaryDisclosed(false);
    setSalaryRange('');
    setSalaryMin('');
    setSalaryMax('');
    setSalaryNegotiable(false);
    setApplicationDeadline('');
    setPostingDate('');
    setVacancies('1');
    setInternalNotes('');
    setQualityReview(null);
    setAppliedTemplateNotice(
      `Applied "${tpl.name}". Salary range, application deadline, and vacancies were cleared — please verify before publishing.`
    );
    showBanner(`Template "${tpl.name}" applied. Verify salary, deadline, and vacancies before publishing.`);
    if (tpl.summary || tpl.responsibilities?.length) {
      setGeneratedDraft({
        companyOverview: pd.companyOverview || '',
        summary: tpl.summary || `${tpl.roleTitle} opening.`,
        aboutTheRole: pd.aboutTheRole || '',
        aboutTheTeam: pd.aboutTheTeam || '',
        responsibilities: tpl.responsibilities?.length ? [...tpl.responsibilities] : [],
        requiredSkills: tpl.requiredSkills?.length ? [...tpl.requiredSkills] : [],
        preferredSkills: pd.preferredSkills ? [...pd.preferredSkills] : [],
        softSkills: pd.softSkills ? [...pd.softSkills] : [],
        qualifications: tpl.qualifications?.length ? [...tpl.qualifications] : [],
        preferredQualifications: pd.preferredQualifications ? [...pd.preferredQualifications] : [],
        workingEnvironment: pd.workingEnvironment || '',
        careerGrowth: pd.careerGrowth || '',
        additionalInfo: pd.additionalInfo || '',
        applicationInstructions: pd.applicationInstructions || '',
        semanticAliases: [],
        facebookPost: `We're Hiring: ${tpl.roleTitle}\n\nApply with your CV:\n{{APPLY_LINK}}`,
        linkedinPost: pd.linkedinPost || '',
      });
      setJobPreviewMode('edit');
    }
    setShowTemplatesPanel(false);
  };

  const handleDeleteJobTemplate = async (templateId: string) => {
    try {
      await deleteDoc(doc(db, 'job_templates', templateId));
      await loadJobTemplates();
      showBanner('Template deleted.');
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to delete template.', 'error');
    }
  };

  const handleToggleJobPublish = async (job: JobPost) => {
    if (!isJobEditable(job.status)) return;
    const nextStatus = job.status === 'published' ? 'draft' : 'published';
    const nextState: JobPublishingState = nextStatus === 'published' ? 'active' : 'paused';
    const deadlineExpired = isJobDeadlineExpired(job.postingDetails?.applicationDeadline);
    if (nextStatus === 'published' && deadlineExpired) {
      showBanner(
        `Cannot open applications: the deadline (${job.postingDetails?.applicationDeadline}) has already passed. Click Edit to extend or clear the deadline first.`,
        'error'
      );
      return;
    }
    setBusyJobId(job.id);
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: nextStatus,
        'postingDetails.publishingState': nextState,
        updatedAt: serverTimestamp(),
      });
      await loadWorkspaceData();
      showBanner(
        nextStatus === 'published'
          ? `"${job.title}" is now live and accepting applications.`
          : `"${job.title}" is paused — public application intake is closed.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to change job visibility.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  const handleDuplicateJob = async (source: JobPost) => {
    if (isPendingReview) {
      showBanner('Your workspace is pending review. Job actions unlock once verified.', 'error');
      return;
    }
    setBusyJobId(source.id);
    try {
      const newJobId = generateSafeId('job');
      const applyUrl = getApplyUrl(newJobId);
      const srcPd = source.postingDetails || {};
      const clonedPd: JobPostingDetails = {
        ...srcPd,
        salaryDisclosed: false,
        salaryNegotiable: false,
        vacancies: 1,
        reviewStatus: 'draft',
        publishingState: 'paused',
      };
      delete clonedPd.applicationDeadline;
      delete clonedPd.postingDate;
      delete clonedPd.salaryMin;
      delete clonedPd.salaryMax;
      if (clonedPd.linkedinPost) {
        clonedPd.linkedinPost = clonedPd.linkedinPost
          .replace(/\/apply\/[a-zA-Z0-9_-]+/g, `/apply/${newJobId}`)
          .replace(/\{\{JOB_ID\}\}/g, newJobId)
          .replace(/\{\{APPLY_LINK\}\}/g, applyUrl)
          .slice(0, 3000);
      }

      const clonedTitle = `${source.title.replace(/\s*\(Copy\)$/i, '').slice(0, 130)} (Copy)`;
      const clonedFbPost = (source.facebookPost || `We're Hiring: ${clonedTitle}\n\n${applyUrl}`)
        .replace(/\/apply\/[a-zA-Z0-9_-]+/g, `/apply/${newJobId}`)
        .replace(/\{\{JOB_ID\}\}/g, newJobId)
        .replace(/\{\{APPLY_LINK\}\}/g, applyUrl)
        .slice(0, 3000);

      const newDoc: Record<string, unknown> = {
        companyId: user.uid,
        companyName: source.companyName,
        title: clonedTitle,
        department: source.department,
        location: source.location,
        employmentType: source.employmentType,
        experienceLevel: source.experienceLevel,
        salaryRange: 'Not disclosed',
        summary: source.summary,
        responsibilities: source.responsibilities.slice(0, 12),
        requiredSkills: source.requiredSkills.slice(0, 15),
        qualifications: source.qualifications.slice(0, 10),
        facebookPost: clonedFbPost,
        language: source.language || 'en',
        status: 'draft',
        postingDetails: clonedPd,
        completedAt: null,
        purgeAfterAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (source.semanticAliases?.length) {
        newDoc.semanticAliases = source.semanticAliases.slice(0, 25);
      }

      await setDoc(doc(db, 'jobs', newJobId), newDoc);
      await loadWorkspaceData();
      setJobListFilter('active');
      handleStartEditJob({
        ...source,
        id: newJobId,
        title: clonedTitle,
        salaryRange: 'Not disclosed',
        facebookPost: clonedFbPost,
        status: 'draft',
        postingDetails: clonedPd,
        completedAt: null,
        purgeAfterAt: null,
      });
      setAppliedTemplateNotice(
        `Cloned from "${source.title}". Salary, deadline, and vacancies were cleared — verify details before publishing.`
      );
      showBanner(`Duplicated "${source.title}" as a new draft. Verify salary, deadline, and vacancies before publishing.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to duplicate job post.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  const handleArchiveJob = async (job: JobPost) => {
    if (job.status === 'purged') return;
    setBusyJobId(job.id);
    try {
      const updates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (job.postingDetails) {
        updates['postingDetails.publishingState'] = 'archived';
      } else {
        updates.postingDetails = { publishingState: 'archived' };
      }
      if (job.status === 'published') {
        updates.status = 'draft';
      }
      await updateDoc(doc(db, 'jobs', job.id), updates);
      await loadWorkspaceData();
      showBanner(
        job.status === 'published'
          ? `"${job.title}" archived and removed from public applications.`
          : `"${job.title}" moved to Archived roles.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to archive job.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  const handleRestoreJob = async (job: JobPost) => {
    if (job.status === 'purged') return;
    setBusyJobId(job.id);
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        'postingDetails.publishingState': 'paused',
        updatedAt: serverTimestamp(),
      });
      await loadWorkspaceData();
      setJobListFilter('active');
      showBanner(
        `"${job.title}" restored to Active roles${job.status === 'draft' ? ' as a draft — click Edit or Publish when ready.' : '.'}`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to restore job.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  // Step 2 -> Step 3: Close CV Intake Portal & Begin AI Screening
  const handleCloseCvIntakeForScreening = async (job: JobPost) => {
    if (!canCloseCvIntakeForScreening(job.status)) return;
    setBusyJobId(job.id);
    setBannerMsg(null);
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'screening',
        updatedAt: serverTimestamp(),
      });
      await loadWorkspaceData();
      showBanner(
        `CV intake closed for "${job.title}" (Step 3: Screening). New CVs are now blocked — run AI Screening and shortlist candidates.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to close CV intake.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  // Optional Step 3 -> Step 2 Reopen (strictly allowed ONLY before any mock interview is created)
  const handleReopenCvIntake = async (job: JobPost) => {
    const existingMocksForJob = interviews.filter((i) => i.jobId === job.id).length;
    if (!canReopenCvIntake(job.status, existingMocksForJob)) {
      showBanner('CV intake cannot be reopened once mock interviews have started.', 'error');
      return;
    }
    setBusyJobId(job.id);
    setBannerMsg(null);
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'published',
        updatedAt: serverTimestamp(),
      });
      await loadWorkspaceData();
      showBanner(`Reopened CV intake portal for "${job.title}" (Step 2: Accepting CVs).`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to reopen CV intake.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  // Step 4 -> Step 5: Advance from Mock Interviews to Final Interview Invites & Polite Notices
  const handleAdvanceToFinalInterview = async (job: JobPost) => {
    if (job.status !== 'mock_interview') return;
    setBusyJobId(job.id);
    setBannerMsg(null);
    try {
      // Automatically promote evaluated mock-stage candidates into the active Top-N Mail queue in <=400-op batches
      const evaluatedIds = new Set<string>();
      for (const s of evaluatedMockSessions) {
        if (s.jobId === job.id) {
          evaluatedIds.add(s.applicationId);
        }
      }
      const evaluatedList = Array.from(evaluatedIds);
      const firstBatch = writeBatch(db);
      firstBatch.update(doc(db, 'jobs', job.id), {
        status: 'final_interview',
        updatedAt: serverTimestamp(),
      });
      for (const appId of evaluatedList.slice(0, 399)) {
        firstBatch.update(doc(db, 'jobs', job.id, 'applications', appId), {
          status: 'final_review',
          updatedAt: serverTimestamp(),
        });
      }
      await firstBatch.commit();
      for (let i = 399; i < evaluatedList.length; i += 400) {
        const chunk = evaluatedList.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const appId of chunk) {
          batch.update(doc(db, 'jobs', job.id, 'applications', appId), {
            status: 'final_review',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(
        evaluatedList.map((id) => applicationById.get(id)?.statusToken),
        'Final Stage'
      );
      await Promise.all([
        loadWorkspaceData(),
        job.id !== selectedJobId ? loadApplicationsForJob(job.id, true) : Promise.resolve(),
      ]);
      setActiveTab('mailer');
      showBanner(
        evaluatedIds.size > 0
          ? `Moved ${evaluatedIds.size} evaluated candidate(s) to Top-N Mail and removed them from Mock Interviews.`
          : `Moved "${job.title}" to Step 5 (Final Interview & Notices).`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to advance to Final Interview stage.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  const handleDeleteJob = async (job: JobPost) => {
    setBusyJobId(job.id);
    try {
      while (true) {
        const appSnap = await getDocs(
          query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(100))
        );
        if (appSnap.empty) break;
        const statusTokens = appSnap.docs
          .map((d) => String(d.data()?.statusToken || ''))
          .filter((tkn) => VALID_STATUS_TOKEN_RE.test(tkn));
        const batch = writeBatch(db);
        appSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        if (statusTokens.length > 0) {
          await Promise.all(
            statusTokens.map((tkn) => deleteDoc(doc(db, 'application_statuses', tkn)).catch(() => undefined))
          );
        }
      }
      while (true) {
        const intSnap = await getDocs(
          query(
            collection(db, 'interviews'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(100)
          )
        );
        if (intSnap.empty) break;
        const batch = writeBatch(db);
        intSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, 'jobs', job.id));
      if (editingJobId === job.id) {
        handleCancelEditJob();
      }
      setConfirmDeleteJobId('');
      await loadWorkspaceData();
      showBanner(`Deleted job "${job.title}".`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to delete job.', 'error');
    } finally {
      setBusyJobId('');
    }
  };

  // Two-Stage Token-Saving AI Screening:
  // Stage 1 (0 AI tokens): Python pre-filters ALL CVs by skills, additional role skills, and experience
  // Stage 2: Company independently picks exact Top-K count (1..200 or All) + custom pass threshold
  const handleRunAiScreening = async () => {
    if (!selectedJob || cvRankStageApps.length === 0) return;
    if (!canRunScreening(selectedJob.status)) {
      showBanner(
        `AI Screening is locked in "${getJobStageMeta(selectedJob.status).shortLabel}" stage.`,
        'error'
      );
      return;
    }
    setScreeningLoading(true);
    setBannerMsg(null);
    try {
      // Step-by-step enforcement: Close CV intake automatically before ranking so no new CVs arrive mid-screening
      let closedIntakeNow = false;
      if (selectedJob.status === 'published') {
        await updateDoc(doc(db, 'jobs', selectedJob.id), {
          status: 'screening',
          updatedAt: serverTimestamp(),
        });
        closedIntakeNow = true;
      }

      const additionalSkills = extraFilterSkills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);

      const safeLimit = screenAllCvs
        ? cvRankStageApps.length
        : Math.max(1, Math.min(200, Math.round(aiTopLimit || 5)));
      const safeThreshold = Math.max(30, Math.min(95, Math.round(shortlistThreshold || 70)));

      const result = await apiScreenCandidates({
        job: {
          title: selectedJob.title,
          department: selectedJob.department,
          experienceLevel: selectedJob.experienceLevel,
          responsibilities: selectedJob.responsibilities,
          requiredSkills: selectedJob.requiredSkills,
          qualifications: selectedJob.qualifications,
          semanticAliases:
            selectedJob.semanticAliases && selectedJob.semanticAliases.length > 0
              ? selectedJob.semanticAliases
              : loadLocalJobAliases(selectedJob.id),
        },
        candidates: cvRankStageApps.map((a) => ({
          id: a.id,
          fullName: a.fullName,
          yearsExperience: a.yearsExperience,
          education: a.education,
          skills: a.skills,
          summary: a.summary,
          cvText: a.cvText,
        })),
        shortlistThreshold: safeThreshold,
        aiTopLimit: safeLimit,
        screenAll: screenAllCvs,
        additionalSkills,
        strictPassGate,
      });

      const appById = new Map(cvRankStageApps.map((a) => [a.id, a]));
      const dirtyUpdates: Array<{ id: string; data: Record<string, unknown> }> = [];
      for (const item of result.rankedCandidates) {
        const existingApp = appById.get(item.candidateId);
        if (!existingApp) continue;
        // Re-running screening should update submitted/shortlisted statuses cleanly without touching already-interviewed/rejected records
        const nextStatus =
          existingApp.status === 'submitted' || existingApp.status === 'shortlisted'
            ? item.recommendedShortlist
              ? 'shortlisted'
              : 'submitted'
            : existingApp.status;
        const nextMatched = item.matchedSkills.slice(0, 15);
        const nextMissing = item.missingSkills.slice(0, 15);
        const nextReason = item.aiReasoning.slice(0, 800);
        const nextBucket =
          item.screeningBucket === 'qualified_pass' ||
          item.screeningBucket === 'near_match_review' ||
          item.screeningBucket === 'irrelevant_off_field'
            ? item.screeningBucket
            : undefined;
        if (
          existingApp.aiScore === item.aiScore &&
          existingApp.skillMatchScore === item.skillMatchScore &&
          existingApp.responsibilityMatchScore === item.responsibilityMatchScore &&
          existingApp.aiRank === item.aiRank &&
          existingApp.status === nextStatus &&
          existingApp.aiReasoning === nextReason &&
          existingApp.screeningBucket === nextBucket
        ) {
          continue;
        }
        const patchData: Record<string, unknown> = {
          aiScore: item.aiScore,
          skillMatchScore: item.skillMatchScore,
          responsibilityMatchScore: item.responsibilityMatchScore,
          aiRank: item.aiRank,
          matchedSkills: nextMatched,
          missingSkills: nextMissing,
          aiReasoning: nextReason,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        };
        if (nextBucket) {
          patchData.screeningBucket = nextBucket;
        }
        dirtyUpdates.push({
          id: item.candidateId,
          data: patchData,
        });
      }

      const shortlistedStatusTokens: string[] = [];
      for (let i = 0; i < dirtyUpdates.length; i += 400) {
        const chunk = dirtyUpdates.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const upd of chunk) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', upd.id), upd.data);
          if (upd.data.status === 'shortlisted') {
            const st = appById.get(upd.id)?.statusToken;
            if (st) shortlistedStatusTokens.push(st);
          }
        }
        await batch.commit();
      }
      if (shortlistedStatusTokens.length > 0) {
        await syncStatusTokensForTokens(shortlistedStatusTokens, 'Under Review');
      }
      if (closedIntakeNow) {
        await loadWorkspaceData();
      }

      const total = result.meta?.totalCandidates ?? result.rankedCandidates.length;
      const stage1PassedCount = result.meta?.stage1PassedCount ?? 0;
      const borderlineRescuedCount = result.meta?.borderlineRescuedCount ?? 0;
      const aiCount = result.meta?.aiEvaluatedCount ?? 0;
      const skipped = result.meta?.preFilteredSkippedCount ?? 0;
      const savedPct = result.meta?.tokensSavedPct ?? 0;
      const indexTimeMs = result.meta?.indexTimeMs ?? 0;
      const usedStrict = result.meta?.strictPassGate ?? strictPassGate;
      const failedChunksCount = result.meta?.failedChunksCount ?? 0;
      setLastScreeningMeta({
        totalCandidates: total,
        stage1PassedCount,
        borderlineRescuedCount,
        bucketCounts: result.meta?.bucketCounts,
        aiEvaluatedCount: aiCount,
        preFilteredSkippedCount: skipped,
        tokensSavedPct: savedPct,
        indexTimeMs,
        strictPassGate: usedStrict,
        failedChunksCount,
      });

      const intakeNote = closedIntakeNow ? 'CV intake closed · ' : '';
      const fallbackNote =
        failedChunksCount > 0 ? ` · ${failedChunksCount} chunk(s) used Python fallback` : '';
      if (usedStrict && stage1PassedCount === 0 && borderlineRescuedCount === 0) {
        showBanner(
          `${intakeNote}0 of ${total} CVs met 100% of all 5 strict Stage-1 criteria (${indexTimeMs}ms indexed) — 0 AI tokens spent. Switch to Flexible Top-K or select candidates manually.`
        );
      } else if (aiCount > 0) {
        const rescueNote = borderlineRescuedCount > 0 ? ` (+${borderlineRescuedCount} semantic borderline)` : '';
        showBanner(
          `${intakeNote}Stage-1 PASS: ${stage1PassedCount}/${total} CVs${rescueNote} → AI ranked Top ${aiCount} finalists at ${safeThreshold}% threshold (${savedPct}% AI tokens saved, ${indexTimeMs}ms indexed)${fallbackNote}.`
        );
      } else {
        showBanner(
          `${intakeNote}Stage-1 PASS: ${stage1PassedCount} of ${total} CVs ranked deterministically at ${safeThreshold}% threshold (${result.meta?.rotatedSlot || 'python-fallback'})${fallbackNote}.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'AI screening failed.', 'error');
    } finally {
      setScreeningLoading(false);
    }
  };

  const handleUpdateAppStatus = async (app: CandidateApplication, status: CandidateApplication['status']) => {
    if (!selectedJob) return;
    try {
      await updateDoc(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      await syncStatusTokensForTokens([app.statusToken], applicationStatusToTrackerStage(status));
      if (status === 'rejected' || status === 'final_review' || status === 'invited_main') {
        if (inspectedApp?.id === app.id) {
          setInspectedApp(null);
        }
        if (status === 'rejected') {
          showBanner(`Removed ${app.fullName} from active pipeline (marked rejected).`);
        }
      } else if (inspectedApp?.id === app.id) {
        setInspectedApp({ ...app, status });
      }
    } catch (err) {
      console.error('Failed to update candidate status:', err);
      showBanner(err instanceof Error ? err.message : 'Unable to update candidate status.', 'error');
    }
  };

  const handleBulkUpdateAppStatus = async (status: 'shortlisted' | 'rejected' | 'submitted') => {
    if (!selectedJob || selectedAppIds.length === 0) return;
    setBulkAppActionBusy(true);
    try {
      const targetIds = [...selectedAppIds];
      const tokens = targetIds.map((id) => applicationById.get(id)?.statusToken);
      for (let i = 0; i < targetIds.length; i += 400) {
        const chunk = targetIds.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const id of chunk) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', id), {
            status,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(tokens, applicationStatusToTrackerStage(status));
      setSelectedAppIds([]);
      showBanner(`Updated ${targetIds.length} candidate(s) to "${status.replace('_', ' ')}".`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to update selected candidates.', 'error');
    } finally {
      setBulkAppActionBusy(false);
    }
  };

  const handleRejectIrrelevantApps = async () => {
    if (!selectedJob) return;
    const irrelevantApps = cvRankStageApps.filter(
      (a) => a.screeningBucket === 'irrelevant_off_field'
    );
    if (irrelevantApps.length === 0) {
      setConfirmRejectIrrelevant(false);
      return;
    }
    setBulkAppActionBusy(true);
    try {
      const tokens = irrelevantApps.map((a) => a.statusToken);
      for (let i = 0; i < irrelevantApps.length; i += 400) {
        const chunk = irrelevantApps.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const app of chunk) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
            status: 'rejected',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(tokens, 'Not Selected');
      setConfirmRejectIrrelevant(false);
      setScreeningBucketFilter('all');
      setSelectedAppIds([]);
      showBanner(
        `Removed ${irrelevantApps.length} irrelevant/off-field CV(s) from the active screening queue.`
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'Unable to remove irrelevant CVs.',
        'error'
      );
    } finally {
      setBulkAppActionBusy(false);
    }
  };

  const handleSaveReviewerFeedback = async (
    app: CandidateApplication,
    nextNote: string,
    nextOverride: 'none' | 'promoted' | 'rejected'
  ) => {
    if (!selectedJob) return;
    setSavingReviewerEdits(true);
    try {
      const cleanNote = nextNote.trim().slice(0, 600);
      const nextStatus: CandidateApplication['status'] =
        nextOverride === 'rejected'
          ? 'rejected'
          : nextOverride === 'promoted' && app.status === 'submitted'
            ? 'shortlisted'
            : app.status;
      await updateDoc(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
        reviewerNote: cleanNote,
        manualOverride: nextOverride,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (nextStatus !== app.status) {
        await syncStatusTokensForTokens([app.statusToken], applicationStatusToTrackerStage(nextStatus));
      }
      if (nextStatus === 'rejected') {
        setInspectedApp(null);
      } else {
        setInspectedApp({
          ...app,
          reviewerNote: cleanNote,
          manualOverride: nextOverride,
          status: nextStatus,
        });
      }
      await loadApplicationsForJob(selectedJob.id, true);
      showBanner(`Saved reviewer note & override for ${app.fullName}.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to save reviewer feedback.', 'error');
    } finally {
      setSavingReviewerEdits(false);
    }
  };

  const handleExportApplicationsCsv = () => {
    if (!selectedJob || applications.length === 0) return;
    const headers = [
      'Rank',
      'Full Name',
      'Email',
      'Phone',
      'Experience (Yrs)',
      'Education',
      'Pipeline Status',
      'Manual Override',
      'AI Match (%)',
      'Skills Match (%)',
      'Scope Match (%)',
      'Mock Score (%)',
      'Integrity Score (%)',
      'Matched Skills',
      'Missing Skills',
      'Private Reviewer Note',
      'Status Token',
    ];
    const rows = applications.map((app, index) =>
      [
        app.aiRank > 0 ? `#${app.aiRank}` : `#${index + 1}`,
        app.fullName,
        app.email,
        app.phone || '',
        app.yearsExperience,
        app.education || '',
        app.status,
        app.manualOverride || 'none',
        app.aiScore,
        app.skillMatchScore,
        app.responsibilityMatchScore,
        app.mockScore,
        app.integrityScore,
        (app.matchedSkills || []).join(', '),
        (app.missingSkills || []).join(', '),
        app.reviewerNote || '',
        app.statusToken || '',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const csvContent = `\uFEFF${[headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const slug = (selectedJob.title || 'candidates')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    anchor.href = url;
    anchor.download = `${slug || 'candidates'}-export.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner(`Exported ${applications.length} candidate(s) to CSV.`);
  };

  const handleDeleteApplication = async (app: CandidateApplication) => {
    setBusyAppId(app.id);
    try {
      await deleteDoc(doc(db, 'jobs', app.jobId, 'applications', app.id));
      if (app.interviewId) {
        // Delete private rubrics subdoc before parent so Firestore rule exists() check passes
        await deleteDoc(doc(db, 'interviews', app.interviewId, 'private_meta', 'rubrics')).catch(() => undefined);
        await deleteDoc(doc(db, 'interviews', app.interviewId)).catch(() => undefined);
      }
      if (app.statusToken && VALID_STATUS_TOKEN_RE.test(app.statusToken)) {
        await deleteDoc(doc(db, 'application_statuses', app.statusToken)).catch(() => undefined);
      }
      if (inspectedApp?.id === app.id) {
        setInspectedApp(null);
      }
      setConfirmDeleteAppId('');
      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(app.jobId)]);
      showBanner(`Removed CV submission for ${app.fullName}.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to remove application.', 'error');
    } finally {
      setBusyAppId('');
    }
  };

  const handleDownloadCvTxt = (app: CandidateApplication) => {
    const content = [
      `Candidate: ${app.fullName}`,
      `Email: ${app.email}`,
      `Phone: ${app.phone || 'N/A'}`,
      `Experience: ${app.yearsExperience} years`,
      `Education: ${app.education || 'N/A'}`,
      `Skills: ${app.skills.join(', ') || 'N/A'}`,
      app.aiScore > 0 ? `AI Match Score: ${app.aiScore}% (Rank #${app.aiRank || '-'})` : '',
      app.aiReasoning ? `AI Assessment: ${app.aiReasoning}` : '',
      '',
      '--- EXTRACTED CV ---',
      app.cvText || app.summary,
    ]
      .filter(Boolean)
      .join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(app.fullName || 'candidate').replace(/[^a-zA-Z0-9_-]+/g, '_')}_CV.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const handleResetInterview = async (session: MockInterviewSession) => {
    setBusyResetInterviewId(session.id);
    try {
      await deleteDoc(doc(db, 'interviews', session.id, 'private_meta', 'rubrics')).catch(() => undefined);
      await deleteDoc(doc(db, 'interviews', session.id));
      await updateDoc(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
        interviewId: '',
        status: 'shortlisted',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
      setConfirmResetInterviewId('');
      if (previewInterviewQuestions?.id === session.id) {
        setPreviewInterviewQuestions(null);
      }
      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(session.jobId)]);
      showBanner(`Reset mock interview room for ${session.candidateFirstName}. You can issue a new exam anytime.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to reset mock interview.', 'error');
    } finally {
      setBusyResetInterviewId('');
    }
  };

  const toggleMailerCandidate = (id: string) => {
    setExcludedMailerIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleNotSelectedCandidate = (id: string) => {
    setExcludedNotSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // Send / Resend Mock Interview Invitation Email (Template #2: Link + Do-Not Rules)
  const handleSendExistingMockInvite = async (session: MockInterviewSession) => {
    const app = applicationById.get(session.applicationId);
    if (!app || !app.email) {
      showBanner('Candidate email not available for this mock session. Select the matching job first.', 'error');
      return;
    }
    setResendingMockEmailId(session.id);
    setBannerMsg(null);
    try {
      const scheduledIso = session.securityTelemetry?.scheduledAtIso;
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      const inviteRes = await apiSendMockInvites({
        jobId: session.jobId,
        companyName: session.companyName,
        jobTitle: session.jobTitle,
        scheduledAtText: scheduledIso ? new Date(scheduledIso).toLocaleString() : '',
        replyToEmail,
        emailSignature,
        recipients: [
          {
            id: app.id,
            fullName: app.fullName,
            email: app.email,
            interviewUrl: getInterviewUrl(session.id),
          },
        ],
      });
      setMockInviteResults(inviteRes.results);
      const sentCount = inviteRes.results.filter((r) => r.status === 'sent_smtp').length;
      const failedItem = inviteRes.results.find((r) => r.status === 'failed');
      if (failedItem && sentCount === 0) {
        showBanner(
          failedItem.error || `Unable to send mock interview invitation to ${app.fullName}.`,
          'error'
        );
      } else {
        showBanner(
          sentCount > 0
            ? `Sent Mock Interview Invitation email (with link & rules) to ${app.fullName} via Gmail SMTP.`
            : `Prepared Mock Interview Invitation email for ${app.fullName}. Send via Gmail Web, .eml, or Open Mail below.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to send mock interview invitation email.', 'error');
    } finally {
      setResendingMockEmailId('');
    }
  };

  const handleSendAllPendingMockInvites = async () => {
    if (!selectedJob || pendingMockInviteSessions.length === 0) return;
    setBulkResendingMockEmails(true);
    setBannerMsg(null);
    try {
      const recipients = pendingMockInviteSessions
        .map((session) => {
          const app = applicationById.get(session.applicationId);
          if (!app?.email) return null;
          return {
            id: app.id,
            fullName: app.fullName,
            email: app.email,
            interviewUrl: getInterviewUrl(session.id),
          };
        })
        .filter((x): x is { id: string; fullName: string; email: string; interviewUrl: string } => Boolean(x));

      if (recipients.length === 0) return;
      const firstScheduled = pendingMockInviteSessions[0]?.securityTelemetry?.scheduledAtIso;
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      const inviteRes = await apiSendMockInvites({
        jobId: selectedJob.id,
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        scheduledAtText: firstScheduled ? new Date(firstScheduled).toLocaleString() : '',
        replyToEmail,
        emailSignature,
        recipients,
      });
      setMockInviteResults(inviteRes.results);
      const sentCount = inviteRes.results.filter((r) => r.status === 'sent_smtp').length;
      const failedCount = inviteRes.results.filter((r) => r.status === 'failed').length;
      const firstErr = inviteRes.results.find((r) => r.status === 'failed')?.error;
      if (failedCount > 0 && sentCount === 0) {
        showBanner(firstErr || 'Gmail SMTP failed to send mock interview invitations.', 'error');
      } else {
        showBanner(
          sentCount > 0
            ? `Sent Mock Interview Invitation emails to ${sentCount} candidate(s) via Gmail SMTP${failedCount > 0 ? ` (${failedCount} failed)` : ''}.`
            : `Prepared ${inviteRes.dispatchedCount} Mock Interview Invitation email(s). Use Gmail Web, .eml, or Open Mail below.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to send mock interview emails.', 'error');
    } finally {
      setBulkResendingMockEmails(false);
    }
  };

  // Ensure every candidate for a job receives the exact same locked core questions (5 for new blueprints; legacy 6-core preserved)
  const resolveJobCoreBlueprint = async (
    job: JobPost,
    opts?: { forceRegenerate?: boolean; lockNow?: boolean }
  ): Promise<{ blueprint: JobInterviewBlueprint; shouldWrite: boolean }> => {
    const existingBp = job.interviewBlueprint;
    const isAlreadyLocked = Boolean(existingBp?.locked);
    const hasCore = Boolean(
      existingBp &&
        Array.isArray(existingBp.questions) &&
        existingBp.questions.length >= 4 &&
        existingBp.language === job.language
    );

    const nowIso = new Date().toISOString();
    if (hasCore && existingBp && (!opts?.forceRegenerate || isAlreadyLocked)) {
      if (opts?.lockNow && !isAlreadyLocked) {
        return {
          blueprint: {
            ...existingBp,
            locked: true,
            lockedAtIso: nowIso,
            updatedAtIso: nowIso,
          },
          shouldWrite: true,
        };
      }
      return { blueprint: existingBp, shouldWrite: false };
    }

    const genCore = await apiGenerateInterview({
      jobTitle: job.title,
      department: job.department,
      experienceLevel: job.experienceLevel,
      responsibilities: job.responsibilities,
      requiredSkills: job.requiredSkills,
      mode: 'core_only',
      language: job.language,
    });
    const rawCore =
      Array.isArray(genCore.coreQuestions) && genCore.coreQuestions.length > 0
        ? genCore.coreQuestions
        : genCore.questions.filter((q) => q.section !== 'warmup_unscored' && q.scored !== false);
    const coreQuestions: InterviewQuestion[] = rawCore.slice(0, 5).map((q, idx) => ({
      ...q,
      id: `core-${idx + 1}`,
      section: 'core_scored',
      scored: true,
    }));
    const shouldLock = Boolean(opts?.lockNow);
    return {
      blueprint: {
        version: existingBp?.version ? Math.min(10, existingBp.version + 1) : 1,
        language: job.language,
        questions: coreQuestions,
        locked: shouldLock,
        lockedAtIso: shouldLock ? nowIso : null,
        updatedAtIso: nowIso,
      },
      shouldWrite: true,
    };
  };

  const handleGenerateOrRegenerateBlueprint = async (forceRegenerate = false) => {
    if (!selectedJob) return;
    const isLocked =
      Boolean(selectedJob.interviewBlueprint?.locked) ||
      jobInterviews.length > 0 ||
      !['draft', 'published', 'screening'].includes(selectedJob.status);
    if (isLocked && forceRegenerate) {
      showBanner('Core technical questions are locked for fairness once interviews start.', 'error');
      return;
    }
    setBlueprintBusy(true);
    setBannerMsg(null);
    try {
      const { blueprint, shouldWrite } = await resolveJobCoreBlueprint(selectedJob, {
        forceRegenerate,
        lockNow: false,
      });
      if (shouldWrite) {
        await updateDoc(doc(db, 'jobs', selectedJob.id), {
          interviewBlueprint: blueprint,
          updatedAt: serverTimestamp(),
        });
        await loadWorkspaceData();
        showBanner(
          forceRegenerate
            ? `Regenerated ${blueprint.questions.length} standardized core question(s).`
            : `Prepared ${blueprint.questions.length} standardized core question(s) for fairness.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to generate core blueprint.', 'error');
    } finally {
      setBlueprintBusy(false);
    }
  };

  // Instant universal unscored warm-up (zero per-candidate AI calls during invite creation)
  const buildCandidateSessionQuestions = (
    job: JobPost,
    coreQuestions: InterviewQuestion[]
  ): InterviewQuestion[] => {
    const isJunior = /(intern|trainee|fresher|entry|junior|jr\.?|graduate|0\s*[-–]\s*[12])/i.test(
      `${job.experienceLevel || ''} ${job.title || ''}`
    );
    const title = (job.title || 'this role').trim().slice(0, 120);
    const warmUp: InterviewQuestion =
      job.language === 'bn'
        ? {
            id: 'warmup-1',
            section: 'warmup_unscored',
            scored: false,
            category: 'Warm-Up',
            targetSkillOrResp: 'Background & Motivation',
            question: isJunior
              ? `স্বাগতম! এই ওয়ার্ম-আপটি আপনার স্কোরে যোগ হবে না। সংক্ষেপে নিজের পরিচয় দিন, আপনার গর্বের একটি একাডেমিক বা পার্সোনাল প্রজেক্টের কথা বলুন এবং কেন এই ${title} পদটি আপনাকে আগ্রহী করেছে তা জানান।`
              : `স্বাগতম! এই ওয়ার্ম-আপটি আপনার স্কোরে যোগ হবে না। সংক্ষেপে নিজের পরিচয় দিন, সাম্প্রতিক কোন কাজ বা প্রজেক্ট নিয়ে আপনি গর্বিত তা বলুন এবং কেন এই ${title} পদটি আপনাকে আগ্রহী করেছে তা জানান।`,
            rubric: 'অমূল্যায়িত (Unscored): শুধু ব্যক্তিগত প্রেক্ষাপট ও আগ্রহ বোঝার জন্য।',
            pivotGuidance: 'সহজভাবে আপনার বর্তমান পড়াশোনা বা সাম্প্রতিক কাজের অভিজ্ঞতা নিয়ে ২-৩ লাইন বলুন।',
            timeLimitSec: 150,
          }
        : {
            id: 'warmup-1',
            section: 'warmup_unscored',
            scored: false,
            category: 'Warm-Up',
            targetSkillOrResp: 'Background & Motivation',
            question: isJunior
              ? `Welcome! This quick warm-up is not scored. Please briefly introduce yourself, share one project or coursework you are proud of, and tell us what excites you about the ${title} role.`
              : `Welcome! This quick warm-up is not scored. Please briefly introduce yourself, share one recent project or achievement you are proud of, and tell us what excites you about the ${title} role.`,
            rubric: 'Unscored warm-up: gathers background context and motivation only.',
            pivotGuidance: 'Feel free to share just 2-3 lines about what you have been working on or learning recently.',
            timeLimitSec: 150,
          };
    return [warmUp, ...coreQuestions];
  };

  // Strip grading rubrics & pivot guidance out of candidate-readable interview docs
  const splitInterviewQuestionsForPrivacy = (
    questions: InterviewQuestion[],
    interviewId: string,
    companyId: string
  ) => {
    const publicQuestions: InterviewQuestion[] = questions.map((q) => {
      const { pivotGuidance: _pg, rubric: _r, ...rest } = q;
      return { ...rest, rubric: '' };
    });
    const privateRubricDoc = {
      interviewId,
      companyId,
      rubrics: questions.slice(0, 12).map((q) => ({
        id: q.id,
        rubric: (q.rubric || '').slice(0, 1200),
        pivotGuidance: (q.pivotGuidance || '').slice(0, 800),
      })),
      updatedAt: serverTimestamp(),
    };
    return { publicQuestions, privateRubricDoc };
  };

  // Merge private rubrics back onto questions for company-initiated evaluation (legacy-safe fallback)
  const loadInterviewQuestionsWithRubrics = async (
    session: MockInterviewSession
  ): Promise<Array<Record<string, unknown>>> => {
    try {
      const privSnap = await getDoc(doc(db, 'interviews', session.id, 'private_meta', 'rubrics'));
      if (privSnap.exists()) {
        const data = privSnap.data() as { rubrics?: Array<{ id?: string; rubric?: string; pivotGuidance?: string }> };
        if (Array.isArray(data?.rubrics)) {
          const byId = new Map<string, { rubric?: string; pivotGuidance?: string }>();
          for (const entry of data.rubrics) {
            if (entry?.id) byId.set(entry.id, entry);
          }
          return session.questions.map((q) => {
            const priv = byId.get(q.id);
            return priv
              ? ({
                  ...q,
                  rubric: typeof priv.rubric === 'string' && priv.rubric ? priv.rubric : q.rubric || '',
                  pivotGuidance:
                    typeof priv.pivotGuidance === 'string' && priv.pivotGuidance
                      ? priv.pivotGuidance
                      : q.pivotGuidance || '',
                } as unknown as Record<string, unknown>)
              : (q as unknown as Record<string, unknown>);
          });
        }
      }
    } catch {
      // Fall back to inline questions for legacy interviews or transient read errors
    }
    return session.questions as unknown as Array<Record<string, unknown>>;
  };

  // Generate Dedicated AI Mock Interview Link for a single candidate (Atomic CV-Lock + Blueprint-Lock Batch)
  const handleCreateMockInterview = async (app: CandidateApplication) => {
    if (!selectedJob) return;
    if (!canCreateMockInterviews(selectedJob.status)) {
      showBanner(
        selectedJob.status === 'published'
          ? 'Close CV intake and complete Step 3 (Screening) before sending mock interviews.'
          : `Mock interviews cannot be issued in "${getJobStageMeta(selectedJob.status).shortLabel}" stage.`,
        'error'
      );
      return;
    }
    setCreatingInterviewFor(app.id);
    setBannerMsg(null);
    try {
      const { blueprint, shouldWrite: shouldWriteBlueprint } = await resolveJobCoreBlueprint(selectedJob, {
        lockNow: true,
      });
      const sessionQuestions = buildCandidateSessionQuestions(selectedJob, blueprint.questions);

      const scheduledAtIso = resolveScheduledIso();
      const scheduledAtTs = scheduledAtIso ? Timestamp.fromDate(new Date(scheduledAtIso)) : null;
      const expiresAt = Timestamp.fromMillis(Date.now() + 72 * 3600_000);
      const interviewId = generateSafeId('int');
      const batch = writeBatch(db);

      // Atomically lock job into Step 4 (mock_interview) and/or lock the shared core blueprint
      const jobPatch: Record<string, unknown> = {};
      if (selectedJob.status !== 'mock_interview') {
        jobPatch.status = 'mock_interview';
      }
      if (shouldWriteBlueprint) {
        jobPatch.interviewBlueprint = blueprint;
      }
      if (Object.keys(jobPatch).length > 0) {
        batch.update(doc(db, 'jobs', selectedJob.id), {
          ...jobPatch,
          updatedAt: serverTimestamp(),
        });
      }

      const { publicQuestions, privateRubricDoc } = splitInterviewQuestionsForPrivacy(
        sessionQuestions,
        interviewId,
        user.uid
      );

      batch.set(doc(db, 'interviews', interviewId), {
        jobId: selectedJob.id,
        companyId: user.uid,
        applicationId: app.id,
        candidateFirstName: app.fullName.split(' ')[0].slice(0, 80) || app.fullName.slice(0, 80),
        jobTitle: selectedJob.title,
        companyName: selectedJob.companyName,
        accessMode: 'token_link',
        status: 'pending',
        questions: publicQuestions,
        answers: [],
        scheduledAtTs,
        expiresAt,
        securityTelemetry: {
          tabSwitches: 0,
          focusLosses: 0,
          pasteAttempts: 0,
          fullscreenExits: 0,
          pageReloads: 0,
          totalDurationSec: 0,
          scheduledAtIso,
          language: selectedJob.language,
          requiredSkills: selectedJob.requiredSkills.slice(0, 15),
          responsibilities: selectedJob.responsibilities.slice(0, 12),
          candidateSummary: (app.summary || '').slice(0, 320),
        },
        aiReport: null,
        startedAt: null,
        submittedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'interviews', interviewId, 'private_meta', 'rubrics'), privateRubricDoc);

      batch.update(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
        interviewId,
        status: 'interview_sent',
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      await syncStatusTokensForTokens([app.statusToken], 'Mock Interview Scheduled');

      let inviteRes: Awaited<ReturnType<typeof apiSendMockInvites>> | null = null;
      let emailDispatchError = '';
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      try {
        inviteRes = await apiSendMockInvites({
          jobId: selectedJob.id,
          companyName: selectedJob.companyName,
          jobTitle: selectedJob.title,
          scheduledAtText: scheduledAtIso ? new Date(scheduledAtIso).toLocaleString() : '',
          replyToEmail,
          emailSignature,
          recipients: [
            {
              id: app.id,
              fullName: app.fullName,
              email: app.email,
              interviewUrl: getInterviewUrl(interviewId),
            },
          ],
        });
      } catch (emailErr) {
        emailDispatchError = emailErr instanceof Error ? emailErr.message : 'Email dispatch failed';
      }

      if (inviteRes?.results) {
        setMockInviteResults(inviteRes.results);
      }

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(selectedJob.id, true)]);
      setInspectedApp(null);

      const firstItem = inviteRes?.results?.[0];
      if (emailDispatchError || firstItem?.status === 'failed') {
        showBanner(
          `Moved ${app.fullName} to Mock Interviews, but email failed: ${firstItem?.error || emailDispatchError}`,
          'error'
        );
      } else if (firstItem?.status === 'sent_smtp') {
        showBanner(
          `Moved ${app.fullName} to Mock Interviews (removed from CV Rank) & sent invitation via Gmail SMTP.`
        );
      } else {
        showBanner(
          `Moved ${app.fullName} to Mock Interviews (removed from CV Rank). Open Mock Interviews tab to copy or send the exam link.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to create mock interview.', 'error');
    } finally {
      setCreatingInterviewFor('');
    }
  };

  // 1-Click Bulk Mock Interview Creator + Email Dispatch (Supports Selected Rows OR Custom Batch Count / All)
  const handleBulkCreateMockInterviews = async (explicitSelection?: CandidateApplication[]) => {
    const sourcePool = explicitSelection && explicitSelection.length > 0
      ? explicitSelection
      : shortlistedPendingMock;
    if (!selectedJob || sourcePool.length === 0) return;
    if (!canCreateMockInterviews(selectedJob.status)) {
      showBanner(
        selectedJob.status === 'published'
          ? 'Close CV intake and complete Step 3 (Screening) before sending bulk mock interviews.'
          : `Mock interviews cannot be issued in "${getJobStageMeta(selectedJob.status).shortLabel}" stage.`,
        'error'
      );
      return;
    }
    setBulkCreatingMocks(true);
    setBannerMsg(null);
    try {
      const { blueprint, shouldWrite: shouldWriteBlueprint } = await resolveJobCoreBlueprint(selectedJob, {
        lockNow: true,
      });

      const scheduledAtIso = resolveScheduledIso();
      const scheduledAtTs = scheduledAtIso ? Timestamp.fromDate(new Date(scheduledAtIso)) : null;
      const expiresAt = Timestamp.fromMillis(Date.now() + 72 * 3600_000);
      const recipients: Array<{ id: string; fullName: string; email: string; interviewUrl: string }> = [];

      // Atomically lock job into Step 4 (mock_interview) and/or lock the shared core blueprint
      const jobPatch: Record<string, unknown> = {};
      if (selectedJob.status !== 'mock_interview') {
        jobPatch.status = 'mock_interview';
      }
      if (shouldWriteBlueprint) {
        jobPatch.interviewBlueprint = blueprint;
      }

      const seenEmails = new Set<string>(
        applications
          .filter((a) => Boolean(a.interviewId) && a.email)
          .map((a) => a.email.trim().toLowerCase())
      );
      const effectiveCap = explicitSelection && explicitSelection.length > 0
        ? explicitSelection.length
        : mockSendAll
          ? sourcePool.length
          : Math.max(1, Math.min(100, Math.round(mockCap || 5)));

      const targetBatch: CandidateApplication[] = [];
      for (const app of sourcePool) {
        const normEmail = (app.email || '').trim().toLowerCase();
        if (normEmail && seenEmails.has(normEmail)) continue;
        if (normEmail) seenEmails.add(normEmail);
        targetBatch.push(app);
        if (targetBatch.length >= effectiveCap) break;
      }

      if (targetBatch.length === 0) {
        showBanner('Selected candidates already have active mock interview links.', 'error');
        setBulkCreatingMocks(false);
        return;
      }

      const preparedSessions: Array<{
        app: CandidateApplication;
        interviewId: string;
        sessionQuestions: InterviewQuestion[];
      }> = [];
      for (let i = 0; i < targetBatch.length; i += 1) {
        const app = targetBatch[i];
        const interviewId = generateSafeId('int');
        const sessionQuestions = buildCandidateSessionQuestions(selectedJob, blueprint.questions);
        preparedSessions.push({ app, interviewId, sessionQuestions });
        recipients.push({
          id: app.id,
          fullName: app.fullName,
          email: app.email,
          interviewUrl: getInterviewUrl(interviewId),
        });
      }
      setBatchProgressText(`Saving ${preparedSessions.length} invite(s)...`);

      // Commit in <=400-op Firestore chunks (3 ops/candidate: interview + private_meta/rubrics + app update). Job status lock goes in chunk 0.
      const CANDIDATES_PER_BATCH = 120;
      for (let i = 0; i < preparedSessions.length; i += CANDIDATES_PER_BATCH) {
        const chunk = preparedSessions.slice(i, i + CANDIDATES_PER_BATCH);
        const batch = writeBatch(db);
        if (i === 0 && Object.keys(jobPatch).length > 0) {
          batch.update(doc(db, 'jobs', selectedJob.id), {
            ...jobPatch,
            updatedAt: serverTimestamp(),
          });
        }
        for (const { app, interviewId, sessionQuestions } of chunk) {
          const { publicQuestions, privateRubricDoc } = splitInterviewQuestionsForPrivacy(
            sessionQuestions,
            interviewId,
            user.uid
          );
          batch.set(doc(db, 'interviews', interviewId), {
            jobId: selectedJob.id,
            companyId: user.uid,
            applicationId: app.id,
            candidateFirstName:
              app.fullName.trim().split(/\s+/)[0]?.slice(0, 80) ||
              app.fullName.trim().slice(0, 80) ||
              'Candidate',
            jobTitle: selectedJob.title,
            companyName: selectedJob.companyName,
            accessMode: 'token_link',
            status: 'pending',
            questions: publicQuestions,
            answers: [],
            scheduledAtTs,
            expiresAt,
            securityTelemetry: {
              tabSwitches: 0,
              focusLosses: 0,
              pasteAttempts: 0,
              fullscreenExits: 0,
              pageReloads: 0,
              totalDurationSec: 0,
              scheduledAtIso,
              language: selectedJob.language,
              requiredSkills: selectedJob.requiredSkills.slice(0, 15),
              responsibilities: selectedJob.responsibilities.slice(0, 12),
              candidateSummary: (app.summary || '').slice(0, 320),
            },
            aiReport: null,
            startedAt: null,
            submittedAt: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'interviews', interviewId, 'private_meta', 'rubrics'), privateRubricDoc);
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', app.id), {
            interviewId,
            status: 'interview_sent',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(
        targetBatch.map((a) => a.statusToken),
        'Mock Interview Scheduled'
      );

      let inviteRes: Awaited<ReturnType<typeof apiSendMockInvites>> | null = null;
      let emailDispatchError = '';
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      try {
        setBatchProgressText(`Emailing 0 / ${recipients.length}...`);
        inviteRes = await apiSendMockInvites({
          jobId: selectedJob.id,
          companyName: selectedJob.companyName,
          jobTitle: selectedJob.title,
          scheduledAtText: scheduledAtIso ? new Date(scheduledAtIso).toLocaleString() : '',
          replyToEmail,
          emailSignature,
          recipients,
          onProgress: (done, total) => setBatchProgressText(`Emailing ${done} / ${total}...`),
        });
      } catch (emailErr) {
        emailDispatchError = emailErr instanceof Error ? emailErr.message : 'Email dispatch failed';
      }

      if (inviteRes?.results) {
        setMockInviteResults(inviteRes.results);
      }
      setSelectedAppIds([]);

      await loadWorkspaceData();
      setActiveTab('interviews');
      const results = inviteRes?.results || [];
      const sentCount = results.filter((r) => r.status === 'sent_smtp').length;
      const failedCount = results.filter((r) => r.status === 'failed').length;
      const firstErr = results.find((r) => r.status === 'failed')?.error || emailDispatchError;
      if (emailDispatchError || (failedCount > 0 && sentCount === 0)) {
        showBanner(
          `Created ${recipients.length} mock interview room(s), but Gmail SMTP failed: ${firstErr || 'Check Gmail App Password config.'}`,
          'error'
        );
      } else if (sentCount > 0) {
        showBanner(
          `CV intake permanently locked · Created & emailed ${sentCount} mock interview room(s) via Gmail SMTP${failedCount > 0 ? ` (${failedCount} failed)` : ''}.`
        );
      } else {
        showBanner(
          `CV intake permanently locked · Created ${recipients.length} mock interview room(s). Send invite emails below via Gmail Web, .eml, or Open Mail.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to send bulk mock interviews.', 'error');
    } finally {
      setBatchProgressText('');
      setBulkCreatingMocks(false);
    }
  };

  // Evaluate submitted Mock Interview + Security Proctoring Report
  const handleEvaluateInterview = async (session: MockInterviewSession) => {
    setEvaluatingInterviewId(session.id);
    setBannerMsg(null);
    try {
      const sessionJob = jobs.find((j) => j.id === session.jobId) || selectedJob;
      const questionsWithRubrics = await loadInterviewQuestionsWithRubrics(session);
      const { report, meta } = await apiEvaluateInterview({
        interviewId: session.id,
        jobId: session.jobId,
        jobTitle: session.jobTitle,
        department: sessionJob?.department,
        experienceLevel: sessionJob?.experienceLevel,
        questions: questionsWithRubrics,
        answers: session.answers as unknown as Array<Record<string, unknown>>,
        securityTelemetry: session.securityTelemetry as unknown as Record<string, unknown>,
        turnTimings: session.turnTimings,
        requiredSkills: session.securityTelemetry?.requiredSkills || sessionJob?.requiredSkills || [],
        responsibilities: session.securityTelemetry?.responsibilities || sessionJob?.responsibilities || [],
      });

      await updateDoc(doc(db, 'interviews', session.id), {
        aiReport: report,
        status: 'evaluated',
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
        mockScore: report.overallScore,
        integrityScore: report.integrityScore,
        updatedAt: serverTimestamp(),
      });

      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(session.jobId)]);
      setSelectedInterviewReport({ ...session, status: 'evaluated', aiReport: report });
      const fallbackNote = meta?.fallbackUsed
        ? ' — Note: AI was unavailable or incomplete, so fallback heuristic scoring was used for part or all of this report.'
        : '';
      showBanner(
        `Evaluated ${session.candidateFirstName}'s exam: ${report.overallScore}/100 (${report.verdict})${fallbackNote}.`,
        meta?.fallbackUsed ? 'error' : 'info'
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to evaluate interview.', 'error');
    } finally {
      setEvaluatingInterviewId('');
    }
  };

  // Step 4 -> Step 5: Move evaluated mock interview candidate into Top-N Mail (and remove from Mock Interviews)
  const handleAdvanceSessionToMailer = async (session: MockInterviewSession) => {
    setEvaluatingInterviewId(session.id);
    setBannerMsg(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
        status: 'final_review',
        updatedAt: serverTimestamp(),
      });
      if (selectedJob && selectedJob.id === session.jobId && selectedJob.status === 'mock_interview') {
        batch.update(doc(db, 'jobs', session.jobId), {
          status: 'final_interview',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await syncStatusTokensForTokens(
        [applicationById.get(session.applicationId)?.statusToken],
        'Final Stage'
      );
      if (selectedInterviewReport?.id === session.id) {
        setSelectedInterviewReport(null);
      }
      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(session.jobId, true)]);
      showBanner(
        `Moved ${session.candidateFirstName} to Finalist Invitations and removed from active Mock Assessments.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to move candidate to Finalist Invitations.', 'error');
    } finally {
      setEvaluatingInterviewId('');
    }
  };

  const handleBulkAdvanceEvaluatedToMailer = async () => {
    if (!selectedJob || evaluatedMockSessions.length === 0) return;
    setBulkEvaluatingMocks(true);
    setBannerMsg(null);
    try {
      const batch = writeBatch(db);
      if (selectedJob.status === 'mock_interview') {
        batch.update(doc(db, 'jobs', selectedJob.id), {
          status: 'final_interview',
          updatedAt: serverTimestamp(),
        });
      }
      for (const session of evaluatedMockSessions) {
        batch.update(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
          status: 'final_review',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      await syncStatusTokensForTokens(
        evaluatedMockSessions.map((s) => applicationById.get(s.applicationId)?.statusToken),
        'Final Stage'
      );
      await Promise.all([loadWorkspaceData(), loadApplicationsForJob(selectedJob.id, true)]);
      setActiveTab('mailer');
      showBanner(
        `Moved ${evaluatedMockSessions.length} evaluated candidate(s) to Finalist Invitations and cleared them from Mock Assessments.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to advance evaluated candidates.', 'error');
    } finally {
      setBulkEvaluatingMocks(false);
    }
  };

  const handleRejectFromMock = async (session: MockInterviewSession) => {
    setEvaluatingInterviewId(session.id);
    setBannerMsg(null);
    try {
      await updateDoc(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      await syncStatusTokensForTokens(
        [applicationById.get(session.applicationId)?.statusToken],
        'Not Selected'
      );
      if (selectedInterviewReport?.id === session.id) {
        setSelectedInterviewReport(null);
      }
      await loadApplicationsForJob(session.jobId, true);
      showBanner(`Marked ${session.candidateFirstName} as rejected and removed from Mock Interviews.`);
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Unable to reject candidate.', 'error');
    } finally {
      setEvaluatingInterviewId('');
    }
  };

  // Batch-evaluate all submitted mock interviews (or retry only previously failed sessions)
  const handleBulkEvaluateSubmittedInterviews = async (onlyIds?: string[]) => {
    const allowedSet = onlyIds && onlyIds.length > 0 ? new Set(onlyIds) : null;
    const submitted = activeJobInterviews.filter(
      (i) => i.status === 'submitted' && (!allowedSet || allowedSet.has(i.id))
    );
    if (submitted.length === 0) return;
    setBulkEvaluatingMocks(true);
    setBannerMsg(null);
    let graded = 0;
    let fallbackGraded = 0;
    const nextFailedIds: string[] = [];
    let firstError = '';
    try {
      for (let i = 0; i < submitted.length; i += 1) {
        const session = submitted[i];
        setBatchProgressText(`Grading ${i + 1} / ${submitted.length}...`);
        try {
          const sessionJob = jobs.find((j) => j.id === session.jobId) || selectedJob;
          const questionsWithRubrics = await loadInterviewQuestionsWithRubrics(session);
          const { report, meta } = await apiEvaluateInterview({
            interviewId: session.id,
            jobId: session.jobId,
            jobTitle: session.jobTitle,
            department: sessionJob?.department,
            experienceLevel: sessionJob?.experienceLevel,
            questions: questionsWithRubrics,
            answers: session.answers as unknown as Array<Record<string, unknown>>,
            securityTelemetry: session.securityTelemetry as unknown as Record<string, unknown>,
            turnTimings: session.turnTimings,
            requiredSkills: session.securityTelemetry?.requiredSkills || sessionJob?.requiredSkills || [],
            responsibilities: session.securityTelemetry?.responsibilities || sessionJob?.responsibilities || [],
          });
          await updateDoc(doc(db, 'interviews', session.id), {
            aiReport: report,
            status: 'evaluated',
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'jobs', session.jobId, 'applications', session.applicationId), {
            mockScore: report.overallScore,
            integrityScore: report.integrityScore,
            updatedAt: serverTimestamp(),
          });
          graded += 1;
          if (meta?.fallbackUsed) {
            fallbackGraded += 1;
          }
        } catch (sessionErr) {
          nextFailedIds.push(session.id);
          if (!firstError) {
            firstError = sessionErr instanceof Error ? sessionErr.message : 'Evaluation failed';
          }
        }
      }
      setFailedEvaluationIds(nextFailedIds);
      await loadWorkspaceData();
      const fallbackNote =
        fallbackGraded > 0
          ? ` · ${fallbackGraded} used fallback heuristic (consider re-grading when AI keys recover)`
          : '';
      if (nextFailedIds.length > 0) {
        showBanner(
          `Graded ${graded} of ${submitted.length} exam(s)${fallbackNote}; ${nextFailedIds.length} failed (${firstError}). Click "Retry Failed" to try again.`,
          graded === 0 ? 'error' : 'info'
        );
      } else {
        showBanner(
          `Graded ${graded} submitted assessment(s)${fallbackNote}. Advance evaluated candidates to Finalist Invitations.`,
          fallbackGraded > 0 ? 'error' : 'info'
        );
      }
    } finally {
      setBatchProgressText('');
      setBulkEvaluatingMocks(false);
    }
  };

  // Send short, polite post-mock not-selected notice (Template #3)
  const handleDispatchFeedback = async () => {
    if (!selectedJob || activeNotSelectedRecipients.length === 0) return;
    if (!canSendFinalInterviewEmails(selectedJob.status)) {
      showBanner(
        'Complete Screening & Mock Interviews first before sending post-mock updates.',
        'error'
      );
      return;
    }
    setFeedbackDispatching(true);
    setBannerMsg(null);
    try {
      const targetBatch = activeNotSelectedRecipients;
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      setBatchProgressText(`Sending 0 / ${targetBatch.length}...`);
      const res = await apiSendCandidateFeedback({
        jobId: selectedJob.id,
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        customMessage: feedbackCustomMessage,
        hadMockInterview: true,
        replyToEmail,
        emailSignature,
        recipients: targetBatch.map((c) => {
          const linked = c.interviewId ? interviewById.get(c.interviewId) : undefined;
          const completedMock =
            c.mockScore > 0 ||
            Boolean(linked && (linked.status === 'submitted' || linked.status === 'evaluated'));
          return {
            id: c.id,
            fullName: c.fullName,
            email: c.email,
            hadMockInterview: completedMock,
          };
        }),
        onProgress: (done, total) => setBatchProgressText(`Sending ${done} / ${total}...`),
      });
      setFeedbackResults(res.results);

      if (res.dispatchedCount === 0) {
        const firstErr = res.results.find((r) => r.status === 'failed')?.error;
        showBanner(
          firstErr || 'No polite update emails could be dispatched. Check recipient email addresses or Gmail SMTP setup.',
          'error'
        );
        return;
      }

      const successfulItems = res.results.filter((item) => item.status !== 'failed' && item.candidateId);
      const rejectedTokens: Array<string | undefined> = [];
      for (let i = 0; i < successfulItems.length; i += 400) {
        const chunk = successfulItems.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
            status: 'rejected',
            updatedAt: serverTimestamp(),
          });
          rejectedTokens.push(applicationById.get(item.candidateId)?.statusToken);
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(rejectedTokens, 'Not Selected');

      const sentCount = res.results.filter((r) => r.status === 'sent_smtp').length;
      const failedCount = res.results.filter((r) => r.status === 'failed').length;
      showBanner(
        sentCount > 0
          ? `Sent polite update emails to ${sentCount} candidate(s) via Gmail SMTP${failedCount > 0 ? ` (${failedCount} failed)` : ''} and cleared them from the pending list.`
          : `Prepared ${res.dispatchedCount} polite update email(s) and cleared them from the pending list. Send via Gmail Web or .eml below.`
      );
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to prepare candidate update emails.', 'error');
    } finally {
      setBatchProgressText('');
      setFeedbackDispatching(false);
    }
  };

  // Top-N Main Interview Mailer (Step 5: Atomic Stage Transition + Dispatch Audit)
  const handleDispatchTopN = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedJob || activeMailerRecipients.length === 0) return;
    if (!canSendFinalInterviewEmails(selectedJob.status)) {
      showBanner(
        'Complete Screening & Mock Interviews (Step 4) first before sending Final Interview invitations.',
        'error'
      );
      return;
    }
    setDispatchingEmails(true);
    setBannerMsg(null);
    try {
      const targetRecipients = activeMailerRecipients;
      const recipientPayloads = targetRecipients.map((c) => {
        const linked = c.interviewId ? interviewById.get(c.interviewId) : undefined;
        const completedMock =
          c.mockScore > 0 ||
          Boolean(linked && (linked.status === 'submitted' || linked.status === 'evaluated'));
        return {
          id: c.id,
          fullName: c.fullName,
          email: c.email,
          hadMockInterview: completedMock,
        };
      });
      const replyToEmail = (hrReplyToInput || profile?.hrReplyToEmail || '').trim() || undefined;
      const emailSignature = (emailSignatureInput || profile?.emailSignature || '').trim() || undefined;
      const venueSummary =
        finalInterviewMode === 'on_location'
          ? (officeAddress.trim() || meetingLink.trim()).slice(0, 300)
          : meetingLink.trim().slice(0, 300);
      setBatchProgressText(`Sending 0 / ${recipientPayloads.length}...`);
      const res = await apiSendTopInvites({
        jobId: selectedJob.id,
        companyName: selectedJob.companyName,
        jobTitle: selectedJob.title,
        interviewDate,
        interviewTime,
        meetingLink: venueSummary,
        interviewMode: finalInterviewMode,
        officeAddress: finalInterviewMode === 'on_location' ? officeAddress.trim() : undefined,
        mapsLink: finalInterviewMode === 'on_location' ? mapsLink.trim() : undefined,
        arrivalInstructions:
          finalInterviewMode === 'on_location' ? arrivalInstructions.trim() : undefined,
        customMessage,
        hadMockInterview: recipientPayloads.some((r) => r.hadMockInterview),
        replyToEmail,
        emailSignature,
        recipients: recipientPayloads,
        onProgress: (done, total) => setBatchProgressText(`Sending ${done} / ${total}...`),
      });

      setLastDispatchResults(res.results);

      if (res.dispatchedCount === 0) {
        const firstErr = res.results.find((r) => r.status === 'failed')?.error;
        showBanner(
          firstErr || 'No final interview invites could be dispatched. Check email addresses or Gmail SMTP configuration.',
          'error'
        );
        return;
      }

      const nextJobStatus =
        selectedJob.status === 'mock_interview' ? 'final_interview' : selectedJob.status;
      const invitedItems = res.results.filter((item) => item.status !== 'failed' && item.candidateId);
      const invitedIds = new Set<string>(invitedItems.map((i) => i.candidateId));
      const invitedTokens: Array<string | undefined> = invitedItems.map(
        (i) => applicationById.get(i.candidateId)?.statusToken
      );
      const dispatchId = generateSafeId('mail');
      const sentCount = res.results.filter((r) => r.status === 'sent_smtp').length;
      const failedCount = res.results.filter((r) => r.status === 'failed').length;

      const firstBatch = writeBatch(db);
      if (selectedJob.status === 'mock_interview') {
        firstBatch.update(doc(db, 'jobs', selectedJob.id), {
          status: 'final_interview',
          updatedAt: serverTimestamp(),
        });
      }
      firstBatch.set(doc(db, 'email_dispatches', dispatchId), {
        jobId: selectedJob.id,
        companyId: user.uid,
        jobTitle: selectedJob.title,
        topN: Math.max(1, Math.min(100, res.dispatchedCount || topN)),
        interviewDate: interviewDate.slice(0, 60),
        interviewTime: interviewTime.slice(0, 60),
        meetingLink: venueSummary,
        recipientCount: Math.min(100, res.dispatchedCount),
        deliveryMode: sentCount > 0 ? 'smtp' : 'queued_ready',
        createdAt: serverTimestamp(),
      });
      for (const item of invitedItems.slice(0, 395)) {
        firstBatch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
          status: 'invited_main',
          updatedAt: serverTimestamp(),
        });
      }
      await firstBatch.commit();
      for (let i = 395; i < invitedItems.length; i += 400) {
        const chunk = invitedItems.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.update(doc(db, 'jobs', selectedJob.id, 'applications', item.candidateId), {
            status: 'invited_main',
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      await syncStatusTokensForTokens(invitedTokens, 'Final Stage');

      // Exclude remaining un-invited final_review candidates from Top-N auto-selection so they wait in Polite Notices instead of auto-promoting
      const remainingFinalIds = finalReviewEligibleApps
        .filter((a) => !invitedIds.has(a.id))
        .map((a) => a.id);
      if (remainingFinalIds.length > 0) {
        setExcludedMailerIds((prev) => Array.from(new Set([...prev, ...remainingFinalIds])));
      }

      await loadWorkspaceData();

      // Optionally auto-complete hiring cycle & start 24h cleanup (controlled by company preference)
      if (autoCompleteOnFinalInvite && res.dispatchedCount > 0 && canCompleteHiring(nextJobStatus)) {
        await handleCompleteHiringProcess(
          { ...selectedJob, status: nextJobStatus },
          { silentTabSwitch: true }
        );
        showBanner(
          sentCount > 0
            ? `Sent ${sentCount} final interview invite(s) via Gmail SMTP${failedCount > 0 ? ` (${failedCount} failed)` : ''} and closed hiring cycle — dashboard clears in ${platformRetentionHours}h.`
            : `Prepared ${res.dispatchedCount} final interview invite(s) and closed hiring cycle — send below via Gmail Web or .eml.`
        );
      } else {
        showBanner(
          sentCount > 0
            ? `Sent ${sentCount} final interview invite(s) via Gmail SMTP${failedCount > 0 ? ` (${failedCount} failed)` : ''} and removed them from the pending Top-N list.`
            : `Prepared ${res.dispatchedCount} final interview invite(s) and removed them from the pending Top-N list.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to send invitations.', 'error');
    } finally {
      setBatchProgressText('');
      setDispatchingEmails(false);
    }
  };

  // Complete Hiring Process -> Save Compact Permanent History + Start 24h Full Dashboard Cleanup Countdown
  const handleCompleteHiringProcess = useCallback(async (
    job: JobPost,
    options?: { silentTabSwitch?: boolean }
  ) => {
    setRetentionBusyJobId(job.id);
    if (!options?.silentTabSwitch) {
      setBannerMsg(null);
    }
    try {
      const [appSnap, intSnap, existingHistSnap] = await Promise.all([
        getDocs(query(collection(db, 'jobs', job.id, 'applications'), where('companyId', '==', user.uid), limit(500))),
        getDocs(
          query(
            collection(db, 'interviews'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(500)
          )
        ),
        getDocs(
          query(
            collection(db, 'hiring_histories'),
            where('companyId', '==', user.uid),
            where('jobId', '==', job.id),
            limit(1)
          )
        ),
      ]);

      const jobApps = appSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as Array<Record<string, unknown> & { id: string }>;
      const jobInts = intSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      const plan = await apiPlanRetention({
        job: {
          id: job.id,
          title: job.title,
          companyName: job.companyName,
          department: job.department,
        },
        applications: jobApps,
        interviews: jobInts,
        retentionHours: platformRetentionHours,
      });

      const purgeAfterDate = new Date(plan.compactHistory.purgeAfterIso);
      const purgeTimestamp = Timestamp.fromDate(purgeAfterDate);

      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'completed',
        completedAt: serverTimestamp(),
        purgeAfterAt: purgeTimestamp,
        updatedAt: serverTimestamp(),
      });

      if (existingHistSnap.empty) {
        const historyId = generateSafeId('hist');
        await setDoc(doc(db, 'hiring_histories', historyId), {
          jobId: job.id,
          companyId: user.uid,
          jobTitle: plan.compactHistory.jobTitle,
          companyName: plan.compactHistory.companyName,
          department: plan.compactHistory.department,
          totalApplicants: plan.compactHistory.totalApplicants,
          shortlistedCount: plan.compactHistory.shortlistedCount,
          interviewedCount: plan.compactHistory.interviewedCount,
          invitedTopCount: plan.compactHistory.invitedTopCount,
          invitedCandidateNames: plan.compactHistory.invitedCandidateNames,
          retentionHours: plan.compactHistory.retentionHours,
          retentionStatus: 'scheduled_24h',
          completedAt: serverTimestamp(),
          purgeAfterAt: purgeTimestamp,
          purgedAt: null,
          createdAt: serverTimestamp(),
        });
      }

      await syncStatusTokensForTokens(
        jobApps
          .filter((a) => String(a.status || '') !== 'rejected')
          .map((a) => (typeof a.statusToken === 'string' ? a.statusToken : undefined)),
        'Hiring Closed'
      );

      await loadWorkspaceData();
      if (!options?.silentTabSwitch) {
        setActiveTab('retention');
        showBanner(
          `Hiring cycle completed for "${job.title}". Compact summary saved; all dashboard data for this job will clear automatically in ${plan.compactHistory.retentionHours}h.`
        );
      }
    } catch (err) {
      showBanner(err instanceof Error ? err.message : 'Failed to complete hiring process.', 'error');
    } finally {
      setRetentionBusyJobId('');
    }
  }, [loadWorkspaceData, platformRetentionHours, syncStatusTokensForTokens, user.uid]);

  const navItems: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { key: 'overview', label: t('overview'), icon: LayoutDashboard },
    {
      key: 'profile',
      label: companyDoc ? `Profile (${companyDoc.profileCompletion}%)` : 'Company Profile',
      icon: Building2,
    },
    { key: 'jobs', label: t('jobStudio'), icon: Briefcase },
    { key: 'candidates', label: t('applicants'), icon: Users },
    { key: 'interviews', label: t('interviews'), icon: ShieldCheck },
    { key: 'mailer', label: t('mailer'), icon: Mail },
    { key: 'retention', label: t('retention'), icon: Clock },
  ];

  const activeJobsCount = jobs.filter((j) => isJobPipelineActive(j.status)).length;
  const scheduledPurgeCount = jobs.filter((j) => j.status === 'completed').length;
  const shortlistedCount = applications.filter((a) =>
    ['shortlisted', 'interview_sent', 'final_review', 'invited_main'].includes(a.status)
  ).length;

  // Filtered entries for Cmd+K Command Palette
  const cmdMatches = useMemo(() => {
    const q = commandQuery.trim().toLowerCase();
    const views = navItems.filter((item) => !q || item.label.toLowerCase().includes(q));
    const jobMatches = jobs
      .filter((j) => !q || j.title.toLowerCase().includes(q) || j.department.toLowerCase().includes(q))
      .slice(0, 5);
    const appMatches = applications
      .filter(
        (a) =>
          !q ||
          a.fullName.toLowerCase().includes(q) ||
          a.skills.some((s) => s.toLowerCase().includes(q))
      )
      .slice(0, 5);
    return { views, jobMatches, appMatches };
  }, [commandQuery, navItems, jobs, applications]);

  return (
    <>
    <div className={printScorecardOpen ? 'min-h-screen bg-[#F7F8FA] text-zinc-900 flex no-print' : 'min-h-screen bg-[#F7F8FA] text-zinc-900 flex'}>
      {/* Desktop Sidebar (252px SaaS rail) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[252px] bg-white border-r border-zinc-200/80 shrink-0">
        <div className="h-14 px-4 flex items-center justify-between border-b border-zinc-200/80">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-zinc-950 whitespace-nowrap"
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-blue-700 shadow-xs text-xs font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </button>
        </div>

        {/* Cmd+K Quick Jump Trigger */}
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => {
              setCommandQuery('');
              setCommandOpen(true);
            }}
            className="w-full flex items-center justify-between px-2.5 py-2 text-xs text-zinc-500 bg-zinc-50/80 border border-zinc-200/80 rounded-lg hover:border-zinc-300 hover:text-zinc-950 transition-colors"
          >
            <span className="flex items-center gap-2">
              <Search className="w-3.5 h-3.5 text-zinc-500" />
              <span>{t('quickJump')}</span>
            </span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-xs font-mono text-zinc-500 bg-white rounded border border-zinc-200/80">
              <Command className="w-2.5 h-2.5" />K
            </kbd>
          </button>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-0.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50/90 text-blue-800 font-semibold'
                    : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-50 font-medium'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-zinc-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          {isSuperAdmin && (
            <div className="pt-3 mt-3 border-t border-zinc-200/80">
              <button
                type="button"
                onClick={() => onNavigate('/admin')}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0 text-zinc-700" />
                <span>{t('superAdmin')}</span>
              </button>
            </div>
          )}
        </nav>

        <div className="p-3 border-t border-zinc-200/80 space-y-2.5">
          <div className="px-1 min-w-0">
            <p className="text-xs font-semibold text-zinc-950 truncate">{profile?.companyName || companyNameInput}</p>
            <p className="text-xs text-zinc-500 truncate">{getEffectiveUserEmail(user) || profile?.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="w-full saas-btn-secondary px-3 py-1.5 text-xs"
          >
            <LogOut className="w-3.5 h-3.5 text-zinc-500" />
            <span>{t('signOut')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col z-10 border-r border-zinc-200/80">
            <div className="h-14 px-4 flex items-center justify-between border-b border-zinc-200/80">
              <span className="font-display text-sm font-bold text-zinc-950">HireMe</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-zinc-500 hover:text-zinc-950"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg ${
                      active ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-600 hover:bg-zinc-50'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-zinc-950' : 'text-zinc-500'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onNavigate('/admin');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50 rounded-lg mt-2"
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0 text-zinc-700" />
                  <span>{t('superAdmin')}</span>
                </button>
              )}
            </nav>
            <div className="p-4 border-t border-zinc-200/80">
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full saas-btn-secondary px-3 py-2 text-xs"
              >
                <LogOut className="w-3.5 h-3.5 text-zinc-500" />
                <span>{t('signOut')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Translucent Breadcrumb Header */}
        <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-md border-b border-zinc-200/80 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-zinc-600 hover:text-zinc-950"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-[13px] truncate">
              <span className="text-zinc-500 hidden sm:inline">{t('workspace')}</span>
              <span className="text-zinc-300 hidden sm:inline">/</span>
              <span className="font-display font-bold text-zinc-950 truncate">
                {navItems.find((n) => n.key === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {jobs.length > 0 && activeTab !== 'jobs' && (
              <select
                value={selectedJobId}
                onChange={(e) => setSelectedJobId(e.target.value)}
                aria-label="Select active job pipeline"
                className="max-w-[180px] sm:max-w-[260px] rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800 focus:outline-none focus:border-zinc-950 truncate"
              >
                {jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} · {getJobStageMeta(j.status).shortLabel}
                  </option>
                ))}
              </select>
            )}
            {activeTab !== 'jobs' && (
              <button
                type="button"
                onClick={() => {
                  if (editingJobId) handleCancelEditJob();
                  setActiveTab('jobs');
                }}
                className="saas-btn-primary px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('createJob')}</span>
                <span className="sm:hidden">{t('newJobShort')}</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto space-y-6">
          <CompanyAccountStatusCard
            userId={user.uid}
            userEmail={getEffectiveUserEmail(user) || profile?.email || ''}
            profile={profile}
            isSuperAdmin={isSuperAdmin}
          />

          {bannerMsg && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-4 text-xs font-medium ${
                bannerMsg.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{bannerMsg.text}</span>
              <button
                type="button"
                onClick={() => setBannerMsg(null)}
                className={`underline shrink-0 ${
                  bannerMsg.type === 'error'
                    ? 'text-red-700 hover:text-red-950'
                    : 'text-emerald-700 hover:text-emerald-950'
                }`}
              >
                {t('dismiss')}
              </button>
            </div>
          )}

          {loadingData ? (
            <div className="saas-surface rounded-xl p-12 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-3" />
              <p className="text-xs text-zinc-500">Loading HireMe workspace...</p>
            </div>
          ) : (
            <>
              {/* STEP-BY-STEP HIRING WORKFLOW STEPPER (Candidates, Mock Interviews, Final Mailer) */}
              {selectedJob &&
                (activeTab === 'candidates' || activeTab === 'interviews' || activeTab === 'mailer') && (() => {
                  const stageMeta = getJobStageMeta(selectedJob.status);
                  const currentStepNum = getJobStageOrder(selectedJob.status);
                  const cvOpen = isJobAcceptingCvs(selectedJob.status);
                  const busy = busyJobId === selectedJob.id || retentionBusyJobId === selectedJob.id;
                  const visibleSteps = HIRING_WORKFLOW_STEPS.slice(0, 6);
                  const ungradedSubmittedMocks = activeJobInterviews.filter((i) => i.status === 'submitted').length;
                  return (
                    <div className="saas-surface rounded-xl p-4 sm:p-5 space-y-3.5">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono font-medium text-zinc-500">
                              Stage {Math.min(currentStepNum, 6)} of 6
                            </span>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span className={`text-xs font-semibold ${stageMeta.toneClass}`}>
                              {stageMeta.label}
                            </span>
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span
                              className={`inline-flex items-center gap-1 text-xs ${
                                cvOpen ? 'text-zinc-950 font-semibold' : 'text-zinc-500 font-medium'
                              }`}
                            >
                              {!cvOpen && <Lock className="w-3 h-3" />}
                              <span>{cvOpen ? 'Applications Open' : 'Intake Closed'}</span>
                            </span>
                          </div>
                          <p className="text-xs text-zinc-500 mt-1">{stageMeta.description}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {selectedJob.status === 'draft' && (
                            <button
                              type="button"
                              disabled={busy || isPendingReview}
                              onClick={() => void handleToggleJobPublish(selectedJob)}
                              className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap"
                            >
                              <span>Publish &amp; Open Applications</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canCloseCvIntakeForScreening(selectedJob.status) && (
                            <button
                              type="button"
                              disabled={busy || applications.length === 0}
                              title={
                                applications.length === 0
                                  ? 'Receive at least 1 resume before closing intake'
                                  : 'Close public application portal and start AI screening'
                              }
                              onClick={() => void handleCloseCvIntakeForScreening(selectedJob)}
                              className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              <span>
                                {busy
                                  ? 'Closing Intake...'
                                  : applications.length === 0
                                    ? 'Waiting for Applications'
                                    : 'Close Intake & Screen'}
                              </span>
                            </button>
                          )}

                          {canReopenCvIntake(selectedJob.status, jobInterviews.length) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleReopenCvIntake(selectedJob)}
                              className="saas-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
                            >
                              Reopen Applications
                            </button>
                          )}

                          {selectedJob.status === 'mock_interview' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleAdvanceToFinalInterview(selectedJob)}
                              className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap"
                            >
                              <span>
                                {ungradedSubmittedMocks > 0
                                  ? `Proceed to Finalists (${ungradedSubmittedMocks} ungraded)`
                                  : 'Proceed to Finalist Invitations'}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {selectedJob.status === 'final_interview' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCompleteHiringProcess(selectedJob)}
                              className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{busy ? 'Closing...' : 'Close Hiring Cycle'}</span>
                            </button>
                          )}

                          {selectedJob.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('retention')}
                              className="px-3 py-2 text-xs font-semibold text-zinc-900 bg-zinc-100 border border-zinc-950/15 rounded-lg hover:bg-zinc-200 whitespace-nowrap"
                            >
                              View Archive &amp; 24h Timer
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5 pt-2.5 border-t border-zinc-200/70">
                        {visibleSteps.map((st) => {
                          const isDone = currentStepNum > st.step;
                          const isCurrent = currentStepNum === st.step;
                          return (
                            <div
                              key={st.status}
                              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 truncate border ${
                                isCurrent
                                  ? 'bg-zinc-100 text-zinc-950 border-zinc-300 font-semibold'
                                  : isDone
                                    ? 'bg-emerald-50/70 text-emerald-800 border-emerald-200/60 font-medium'
                                    : 'bg-zinc-50 text-zinc-500 border-transparent'
                              }`}
                            >
                              <span className="font-mono text-xs shrink-0">
                                {isDone ? '✓' : `${st.step}.`}
                              </span>
                              <span className="truncate">{st.shortLabel}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Unified 4-Column Symmetrical Hairline KPI Bar */}
                  <div className="saas-grid-frame rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
                    <div className="bg-white p-5">
                      <p className="text-xs font-medium text-zinc-500">
                        {t('publishedJobsKpi')}
                      </p>
                      <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 tabular-nums">
                        {activeJobsCount}
                      </p>
                    </div>
                    <div className="bg-white p-5">
                      <p className="text-xs font-medium text-zinc-500">
                        {t('cvsSelectedKpi')}
                      </p>
                      <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 tabular-nums">
                        {applications.length}
                      </p>
                    </div>
                    <div className="bg-white p-5">
                      <p className="text-xs font-medium text-zinc-500">
                        {t('shortlistedKpi')}
                      </p>
                      <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 tabular-nums">
                        {shortlistedCount}
                      </p>
                    </div>
                    <div className="bg-white p-5">
                      <p className="text-xs font-medium text-zinc-500">
                        {t('pendingPurgeKpi')}
                      </p>
                      <p className="mt-2 font-mono text-2xl font-bold text-zinc-950 tabular-nums">
                        {scheduledPurgeCount}
                      </p>
                    </div>
                  </div>

                  {/* Compact Read-Only Workspace Identity Strip (Edit inside Company Profile tab) */}
                  <div className="saas-surface rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-zinc-950 truncate">
                          {companyDoc?.companyName || profile?.companyName || companyNameInput}
                        </span>
                        {companyDoc?.companyVerificationStatus === 'verified' ? (
                          <VerifiedCompanyBadge size="sm" />
                        ) : companyDoc?.companyVerificationStatus ? (
                          <span
                            className={`inline-flex items-center border px-2 py-0.5 text-xs font-medium ${VERIFICATION_STATUS_META[companyDoc.companyVerificationStatus].toneClass}`}
                          >
                            {VERIFICATION_STATUS_META[companyDoc.companyVerificationStatus].label}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-zinc-600">
                            {profile?.verificationStatus === 'domain_verified'
                              ? 'Domain Verified'
                              : profile?.verificationStatus === 'approved' ||
                                  profile?.verificationStatus === 'website_verified'
                                ? 'Approved'
                                : profile?.verificationStatus === 'under_review'
                                  ? 'Under Review'
                                  : profile?.verificationStatus === 'pending_review'
                                    ? 'Pending Review'
                                    : 'Profile Setup Needed'}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-500">
                        <span>{companyDoc ? `Profile ${companyDoc.profileCompletion}% complete` : 'Profile not started'}</span>
                        {(companyDoc?.country || profile?.country) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{companyDoc?.country || profile?.country}</span>
                          </>
                        )}
                        {(companyDoc?.industry || profile?.industry) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{companyDoc?.industry || profile?.industry}</span>
                          </>
                        )}
                        {(companyDoc?.companySize || profile?.companySize) && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{companyDoc?.companySize || profile?.companySize} employees</span>
                          </>
                        )}
                        {(companyDoc?.website || profile?.companyWebsite) &&
                          /^https?:\/\//i.test((companyDoc?.website || profile?.companyWebsite) as string) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <a
                                href={(companyDoc?.website || profile?.companyWebsite) as string}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950 transition-colors"
                              >
                                <span className="truncate max-w-[200px]">
                                  {((companyDoc?.website || profile?.companyWebsite) as string).replace(/^https?:\/\//i, '')}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            </>
                          )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('profile')}
                      className="saas-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      Manage Company Profile
                    </button>
                  </div>

                  {/* Jobs Ledger Table */}
                  {(() => {
                    const archivedJobs = jobs.filter((j) => j.postingDetails?.publishingState === 'archived');
                    const activeJobsList = jobs.filter((j) => j.postingDetails?.publishingState !== 'archived');
                    const visibleJobs = jobListFilter === 'archived' ? archivedJobs : activeJobsList;
                    return (
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <h2 className="font-display text-sm font-bold text-zinc-950">
                          {t('hiringPipelines')}
                        </h2>
                        <div className="inline-flex items-center p-0.5 bg-zinc-100 rounded-lg text-xs">
                          <button
                            type="button"
                            onClick={() => setJobListFilter('active')}
                            className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                              jobListFilter === 'active'
                                ? 'bg-white text-zinc-950 shadow-2xs'
                                : 'text-zinc-500 hover:text-zinc-900'
                            }`}
                          >
                            Active ({activeJobsList.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setJobListFilter('archived')}
                            className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                              jobListFilter === 'archived'
                                ? 'bg-white text-zinc-950 shadow-2xs'
                                : 'text-zinc-500 hover:text-zinc-900'
                            }`}
                          >
                            Archived ({archivedJobs.length})
                          </button>
                        </div>
                      </div>
                      <span className="text-xs text-zinc-500 font-mono tabular-nums">
                        {jobs.length} total
                      </span>
                    </div>

                    {jobs.length === 0 ? (
                      <div className="p-12 text-center">
                        <p className="text-sm font-semibold text-zinc-900">{t('noJobsYet')}</p>
                        <p className="mt-1 text-xs text-zinc-500">
                          {t('noJobsHint')}
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('jobs')}
                          className="mt-5 saas-btn-primary px-4 py-2 text-xs"
                        >
                          {t('createJob')}
                        </button>
                      </div>
                    ) : visibleJobs.length === 0 ? (
                      <div className="p-10 text-center">
                        <p className="text-sm font-medium text-zinc-700">
                          {jobListFilter === 'archived'
                            ? 'No archived roles yet.'
                            : 'No active roles — check Archived or create a new job.'}
                        </p>
                      </div>
                    ) : (
                      <div className="md:overflow-x-auto">
                        <table className="block md:table w-full text-left border-collapse">
                          <thead className="hidden md:table-header-group">
                            <tr className="border-b border-zinc-200/80 bg-zinc-50/60 text-xs font-medium text-zinc-500">
                              <th className="py-2.5 px-5">Role & Department</th>
                              <th className="py-2.5 px-4">Status</th>
                              <th className="py-2.5 px-4">Share & Application Link</th>
                              <th className="py-2.5 px-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="block md:table-row-group divide-y divide-zinc-200/70 text-sm">
                            {visibleJobs.map((job) => {
                              const jobIntCount = interviews.filter((i) => i.jobId === job.id).length;
                              const isArchived = job.postingDetails?.publishingState === 'archived';
                              const deadlineInfo = getJobDeadlineInfo(job.postingDetails?.applicationDeadline);
                              const isPortalEffectivelyOpen =
                                job.status === 'published' && !isArchived && !deadlineInfo.expired;
                              const nextTargetTab: TabKey =
                                job.status === 'mock_interview'
                                  ? 'interviews'
                                  : job.status === 'final_interview' || job.status === 'completed'
                                    ? 'mailer'
                                    : 'candidates';
                              const nextActionLabel =
                                job.status === 'mock_interview'
                                  ? `Assessments (${jobIntCount}) →`
                                  : job.status === 'final_interview' || job.status === 'completed'
                                    ? 'Finalists →'
                                    : 'Applicants →';
                              return (
                                <tr key={job.id} className="block md:table-row p-4 md:p-0 space-y-2.5 md:space-y-0 group hover:bg-slate-50/80 transition-colors">
                                  <td className="block md:table-cell md:py-3.5 md:px-5">
                                    <p className="font-semibold text-zinc-950 text-[13px]">{job.title}</p>
                                    <p className="text-xs text-zinc-500 mt-0.5">
                                      {job.department} · {job.location} · {job.salaryRange}
                                    </p>
                                    {isPortalEffectivelyOpen && (
                                      <p className="text-xs font-mono text-zinc-500 mt-0.5 truncate max-w-[260px]">
                                        /apply/{job.id}
                                      </p>
                                    )}
                                  </td>
                                  <td className="block md:table-cell md:py-3 md:px-4 whitespace-nowrap">
                                    {(() => {
                                      const meta = getJobStageMeta(job.status);
                                      return (
                                        <div className="space-y-0.5">
                                          <span className={`block text-xs font-medium ${isArchived ? 'text-zinc-500' : meta.toneClass}`}>
                                            {isArchived
                                              ? 'Archived'
                                              : job.status === 'published' && deadlineInfo.expired
                                                ? 'Deadline Closed'
                                                : job.status === 'draft' && job.postingDetails?.publishingState === 'paused'
                                                  ? 'Paused'
                                                  : meta.shortLabel}
                                          </span>
                                          {!isArchived && deadlineInfo.hasDeadline && (
                                            <span
                                              className={`block text-xs font-mono tabular-nums ${
                                                deadlineInfo.expired ? 'text-amber-700 font-medium' : 'text-zinc-500'
                                              }`}
                                            >
                                              {deadlineInfo.label}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </td>
                                  <td className="block md:table-cell md:py-3 md:px-4">
                                    {isPortalEffectivelyOpen ? (
                                      <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                                        <a
                                          href={getFacebookShareHref(job)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          <Share2 className="w-3 h-3" />
                                          <span>Facebook</span>
                                        </a>
                                        <a
                                          href={getLinkedInShareHref(job)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          LinkedIn
                                        </a>
                                        <a
                                          href={getXShareHref(job)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          X
                                        </a>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void copyToClipboard(
                                              job.facebookPost || `${job.title} at ${job.companyName}\n${getApplyUrl(job.id)}`,
                                              `post-${job.id}`
                                            )
                                          }
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          {copiedId === `post-${job.id}` ? (
                                            <Check className="w-3 h-3 text-zinc-950" />
                                          ) : (
                                            <Copy className="w-3 h-3" />
                                          )}
                                          <span>{copiedId === `post-${job.id}` ? 'Post Copied' : 'Copy Post'}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void copyToClipboard(getApplyUrl(job.id), `url-${job.id}`)}
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          {copiedId === `url-${job.id}` ? (
                                            <Check className="w-3 h-3 text-zinc-950" />
                                          ) : (
                                            <Copy className="w-3 h-3" />
                                          )}
                                          <span>{copiedId === `url-${job.id}` ? 'Copied' : t('copyApplyLink')}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => onNavigate(`/apply/${job.id}`)}
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors whitespace-nowrap"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                          <span>{t('previewPortal')}</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-xs text-zinc-500">
                                        {isArchived
                                          ? 'Archived'
                                          : job.status === 'published' && deadlineInfo.expired
                                            ? 'Closed (deadline passed)'
                                            : 'Portal closed'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="block md:table-cell pt-2.5 border-t border-zinc-100 md:border-0 md:pt-3 md:py-3 md:px-5 md:text-right md:whitespace-nowrap">
                                    <div className="flex flex-wrap md:inline-flex items-center md:justify-end gap-x-3 gap-y-2 md:gap-2.5 text-xs text-zinc-500">
                                      {!isArchived && isJobEditable(job.status) && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={busyJobId === job.id}
                                            onClick={() => handleStartEditJob(job)}
                                            className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors"
                                          >
                                            <Pencil className="w-3 h-3" />
                                            <span>Edit</span>
                                          </button>
                                          <button
                                            type="button"
                                            disabled={busyJobId === job.id}
                                            onClick={() => void handleToggleJobPublish(job)}
                                            className="hover:text-zinc-950 transition-colors"
                                          >
                                            {job.status === 'published' ? 'Pause' : job.postingDetails?.publishingState === 'paused' ? 'Reopen' : 'Publish'}
                                          </button>
                                        </>
                                      )}
                                      {job.status !== 'purged' && (
                                        <button
                                          type="button"
                                          disabled={busyJobId === job.id || isPendingReview}
                                          onClick={() => void handleDuplicateJob(job)}
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors"
                                        >
                                          <Copy className="w-3 h-3" />
                                          <span>Duplicate</span>
                                        </button>
                                      )}
                                      {job.status !== 'purged' &&
                                        (isArchived ? (
                                          <button
                                            type="button"
                                            disabled={busyJobId === job.id}
                                            onClick={() => void handleRestoreJob(job)}
                                            className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950 transition-colors"
                                          >
                                            <ArchiveRestore className="w-3 h-3" />
                                            <span>Restore</span>
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={busyJobId === job.id}
                                            onClick={() => void handleArchiveJob(job)}
                                            className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors"
                                          >
                                            <Archive className="w-3 h-3" />
                                            <span>Archive</span>
                                          </button>
                                        ))}
                                      {canDeleteJob(job.status) &&
                                        (confirmDeleteJobId === job.id ? (
                                          <span className="inline-flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={busyJobId === job.id}
                                              onClick={() => void handleDeleteJob(job)}
                                              className="font-semibold text-zinc-950 underline"
                                            >
                                              Confirm?
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteJobId('')}
                                              className="text-zinc-500 hover:text-zinc-700"
                                            >
                                              Cancel
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteJobId(job.id)}
                                            className="text-zinc-600 hover:text-zinc-950 hover:underline"
                                          >
                                            Delete
                                          </button>
                                        ))}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedJobId(job.id);
                                          setActiveTab(nextTargetTab);
                                        }}
                                        className="font-medium text-zinc-700 group-hover:text-zinc-950 hover:underline transition-colors"
                                      >
                                        {nextActionLabel}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                    );
                  })()}
                </div>
              )}

              {/* TAB 2: AI JOB STUDIO & SOCIAL PUBLISHER */}
              {activeTab === 'jobs' && (
                <div className="space-y-6">
                  {editingJobId && (
                    <div className="saas-surface rounded-xl px-5 py-3 flex items-center justify-between gap-4 border-zinc-950/15 bg-zinc-100/80">
                      <span className="text-xs font-medium text-zinc-800">
                        Editing existing job post: <span className="font-semibold">{roleTitle}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleCancelEditJob}
                        className="text-xs font-medium text-zinc-600 hover:text-zinc-950 underline shrink-0"
                      >
                        {t('cancelEdit')}
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* LEFT: Structured Job Requisition Form */}
                    <form
                      onSubmit={handleGenerateJob}
                      className="lg:col-span-5 saas-surface rounded-xl p-5 sm:p-6 space-y-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="font-display text-base font-bold text-zinc-950">
                            {t('jobStudio')}
                          </h2>
                          <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                            Only Role Title is mandatory. Add verified details so AI never invents facts.
                          </p>
                        </div>
                        <div className="flex items-center p-0.5 bg-zinc-100 rounded-lg text-xs shrink-0">
                          {(['en', 'bn'] as const).map((langCode) => (
                            <button
                              key={langCode}
                              type="button"
                              onClick={() => setJobLanguage(langCode)}
                              className={`px-2 py-1 rounded-md font-medium transition-colors ${
                                jobLanguage === langCode
                                  ? 'bg-white text-zinc-950 shadow-2xs'
                                  : 'text-zinc-500 hover:text-zinc-900'
                              }`}
                            >
                              {langCode === 'en' ? 'EN' : 'বাংলা'}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium text-zinc-500">
                            Quick Role Starters
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowTemplatesPanel((prev) => !prev)}
                            className="text-xs font-medium text-zinc-700 hover:text-zinc-950 underline"
                          >
                            {showTemplatesPanel ? 'Hide Saved Templates' : `Saved Templates (${jobTemplates.length})`}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              ['tech', 'Engineering'],
                              ['marketing', 'Marketing'],
                              ['sales', 'Sales & BD'],
                              ['finance', 'Finance'],
                              ['hr', 'HR & Ops'],
                              ['clear', 'Clear'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => applyRoleTemplate(key)}
                              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                                key === 'clear'
                                  ? 'border-zinc-200/80 text-zinc-500 hover:text-zinc-950 bg-zinc-50'
                                  : 'border-zinc-200 text-zinc-700 hover:bg-zinc-100 bg-white'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        {showTemplatesPanel && (
                          <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5">
                            <JobTemplatesPanel
                              templates={jobTemplates}
                              loading={templatesLoading}
                              canSaveCurrent={Boolean(roleTitle.trim() || generatedDraft)}
                              onSaveTemplate={handleSaveJobTemplate}
                              onApplyTemplate={handleApplyJobTemplate}
                              onDeleteTemplate={handleDeleteJobTemplate}
                            />
                          </div>
                        )}
                        {appliedTemplateNotice && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start justify-between gap-2">
                            <span>{appliedTemplateNotice}</span>
                            <button
                              type="button"
                              onClick={() => setAppliedTemplateNotice('')}
                              className="font-semibold underline shrink-0"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Section 1: Role Basics */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, basics: !s.basics }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950">1. Role Basics</p>
                            <p className="text-xs text-zinc-500">Title, department, seniority, location &amp; deadline</p>
                          </div>
                          {openStudioSections.basics ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.basics && (
                          <div className="space-y-3 pt-1">
                            <div>
                              <label className="block text-xs font-medium text-zinc-700 mb-1">
                                Role Title <span className="text-zinc-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                maxLength={140}
                                value={roleTitle}
                                onChange={(e) => setRoleTitle(e.target.value)}
                                placeholder="e.g. Senior Backend Engineer or Accounts Executive"
                                className="saas-input"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Department</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={department}
                                  onChange={(e) => setDepartment(e.target.value)}
                                  placeholder="e.g. Engineering, Sales"
                                  className="saas-input"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Seniority</label>
                                <select
                                  value={seniorityLevel}
                                  onChange={(e) => setSeniorityLevel(e.target.value as SeniorityLevel | '')}
                                  className="saas-input"
                                >
                                  <option value="">Unspecified</option>
                                  <option value="intern">Intern / Trainee</option>
                                  <option value="entry">Entry-Level</option>
                                  <option value="junior">Junior</option>
                                  <option value="mid">Mid-Level</option>
                                  <option value="senior">Senior</option>
                                  <option value="lead">Lead / Staff</option>
                                  <option value="manager">Manager</option>
                                  <option value="director">Director / Head</option>
                                </select>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Employment Type</label>
                                <select
                                  value={employmentType}
                                  onChange={(e) => setEmploymentType(e.target.value)}
                                  className="saas-input"
                                >
                                  <option>Full-time</option>
                                  <option>Part-time</option>
                                  <option>Contract</option>
                                  <option>Internship</option>
                                  <option>Freelance</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Work Arrangement</label>
                                <select
                                  value={workArrangement}
                                  onChange={(e) => setWorkArrangement(e.target.value as WorkArrangement | '')}
                                  className="saas-input"
                                >
                                  <option value="">Unspecified</option>
                                  <option value="on_site">On-site</option>
                                  <option value="hybrid">Hybrid</option>
                                  <option value="remote">Remote</option>
                                </select>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Location</label>
                                <input
                                  type="text"
                                  maxLength={120}
                                  value={location}
                                  onChange={(e) => setLocation(e.target.value)}
                                  placeholder="e.g. Dhaka, Bangladesh"
                                  className="saas-input"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Vacancies (optional)</label>
                                <input
                                  type="number"
                                  min={1}
                                  max={500}
                                  value={vacancies}
                                  onChange={(e) => setVacancies(e.target.value)}
                                  placeholder="1"
                                  className="saas-input font-mono tabular-nums"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Deadline (optional)</label>
                                <input
                                  type="date"
                                  value={applicationDeadline}
                                  onChange={(e) => setApplicationDeadline(e.target.value)}
                                  className="saas-input font-mono text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Writing Tone</label>
                                <select
                                  value={jobTone}
                                  onChange={(e) =>
                                    setJobTone(e.target.value as 'professional' | 'startup' | 'executive')
                                  }
                                  aria-label="Job post writing tone"
                                  className="saas-input"
                                >
                                  <option value="professional">Professional</option>
                                  <option value="startup">Dynamic / Growth</option>
                                  <option value="executive">Executive / Senior</option>
                                </select>
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Job Category (optional)</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={jobCategory}
                                  onChange={(e) => setJobCategory(e.target.value)}
                                  placeholder="e.g. Software, B2B Sales"
                                  className="saas-input"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Posting Date (optional)</label>
                                <input
                                  type="date"
                                  value={postingDate}
                                  onChange={(e) => setPostingDate(e.target.value)}
                                  className="saas-input font-mono text-xs"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section 1B: Working Conditions */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, working: !s.working }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950">Working Conditions (optional)</p>
                            <p className="text-xs text-zinc-500">Days, hours, shift, probation, contract &amp; remote terms</p>
                          </div>
                          {openStudioSections.working ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.working && (
                          <div className="space-y-3 pt-1">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Working Days</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={workingDays}
                                  onChange={(e) => setWorkingDays(e.target.value)}
                                  placeholder="e.g. Sun–Thu"
                                  className="saas-input text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Working Hours</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={workingHours}
                                  onChange={(e) => setWorkingHours(e.target.value)}
                                  placeholder="e.g. 9:00 AM–6:00 PM"
                                  className="saas-input text-xs"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Shift Info</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={shiftInfo}
                                  onChange={(e) => setShiftInfo(e.target.value)}
                                  placeholder="e.g. Day shift"
                                  className="saas-input text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Probation Period</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={probationPeriod}
                                  onChange={(e) => setProbationPeriod(e.target.value)}
                                  placeholder="e.g. 3 months"
                                  className="saas-input text-xs"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Contract Duration</label>
                                <input
                                  type="text"
                                  maxLength={80}
                                  value={contractDuration}
                                  onChange={(e) => setContractDuration(e.target.value)}
                                  placeholder="e.g. Permanent / 12 months"
                                  className="saas-input text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Workplace / Office</label>
                                <input
                                  type="text"
                                  maxLength={160}
                                  value={workplaceLocation}
                                  onChange={(e) => setWorkplaceLocation(e.target.value)}
                                  placeholder="e.g. Banani, Dhaka"
                                  className="saas-input text-xs"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">Remote Work Conditions</label>
                              <input
                                type="text"
                                maxLength={200}
                                value={remoteConditions}
                                onChange={(e) => setRemoteConditions(e.target.value)}
                                placeholder="e.g. 2 days remote/week after probation"
                                className="saas-input text-xs"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section 2: Requirements & Skills */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, requirements: !s.requirements }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950">2. Requirements &amp; Skills</p>
                            <p className="text-xs text-zinc-500">Required items feed AI CV screening; preferred items never disqualify</p>
                          </div>
                          {openStudioSections.requirements ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.requirements && (
                          <div className="space-y-3 pt-1">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Min Exp. (Years)</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={40}
                                  value={experienceYearsMin}
                                  onChange={(e) => setExperienceYearsMin(e.target.value)}
                                  placeholder="e.g. 2"
                                  className="saas-input font-mono tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Max Exp. (Years)</label>
                                <input
                                  type="number"
                                  min={0}
                                  max={40}
                                  value={experienceYearsMax}
                                  onChange={(e) => setExperienceYearsMax(e.target.value)}
                                  placeholder="e.g. 4"
                                  className="saas-input font-mono tabular-nums"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-700 mb-1">
                                Required Skills (Must-Have · AI CV Screening Gate)
                              </label>
                              <input
                                type="text"
                                value={skillsInput}
                                onChange={(e) => setSkillsInput(e.target.value)}
                                placeholder="e.g. B2B Sales, CRM, Excel (comma separated)"
                                className="saas-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Preferred Skills (Optional Bonus · Never Disqualifies)
                              </label>
                              <input
                                type="text"
                                value={preferredSkillsInput}
                                onChange={(e) => setPreferredSkillsInput(e.target.value)}
                                placeholder="e.g. Docker, HubSpot, Power BI"
                                className="saas-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Soft Skills (Optional)
                              </label>
                              <input
                                type="text"
                                value={softSkillsInput}
                                onChange={(e) => setSoftSkillsInput(e.target.value)}
                                placeholder="e.g. Communication, Ownership, Collaboration"
                                className="saas-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Education Requirement Policy
                              </label>
                              <select
                                value={educationMode}
                                onChange={(e) => setEducationMode(e.target.value as EducationMode | '')}
                                className="saas-input text-xs"
                              >
                                <option value="">Unspecified (optional)</option>
                                <option value="mandatory">Mandatory Degree</option>
                                <option value="preferred">Preferred Degree</option>
                                <option value="equivalent">Equivalent Experience Accepted</option>
                                <option value="none">No Specific Degree Required</option>
                                <option value="custom">Custom Requirement</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Mandatory Education (Optional — leave blank if open)
                              </label>
                              <input
                                type="text"
                                maxLength={240}
                                value={educationRequired}
                                onChange={(e) => setEducationRequired(e.target.value)}
                                placeholder="e.g. Bachelor's degree in Computer Science or equivalent"
                                className="saas-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Preferred Education (Optional)
                              </label>
                              <input
                                type="text"
                                maxLength={240}
                                value={educationPreferred}
                                onChange={(e) => setEducationPreferred(e.target.value)}
                                placeholder="e.g. MBA or relevant certification"
                                className="saas-input"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Education Notes (optional)
                              </label>
                              <input
                                type="text"
                                maxLength={300}
                                value={educationNotes}
                                onChange={(e) => setEducationNotes(e.target.value)}
                                placeholder="e.g. Strong portfolio or industry certification valued equally"
                                className="saas-input text-xs"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section 3: Compensation, Schedule & Benefits */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, compensation: !s.compensation }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950">3. Compensation &amp; Benefits</p>
                            <p className="text-xs text-zinc-500">Optional — AI never invents salary or perks</p>
                          </div>
                          {openStudioSections.compensation ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.compensation && (
                          <div className="space-y-3 pt-1">
                            <label className="flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={salaryDisclosed}
                                onChange={(e) => setSalaryDisclosed(e.target.checked)}
                                className="rounded border-zinc-300 text-zinc-950 focus:ring-zinc-900"
                              />
                              <span>Disclose salary publicly on job ad</span>
                            </label>
                            {salaryDisclosed && (
                              <div className="space-y-2.5">
                                <div className="grid grid-cols-3 gap-2.5">
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Currency</label>
                                    <input
                                      type="text"
                                      maxLength={10}
                                      value={salaryCurrency}
                                      onChange={(e) => setSalaryCurrency(e.target.value)}
                                      placeholder="BDT"
                                      className="saas-input font-mono text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Min Salary</label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={salaryMin}
                                      onChange={(e) => setSalaryMin(e.target.value)}
                                      placeholder="60000"
                                      className="saas-input font-mono text-xs tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Max Salary</label>
                                    <input
                                      type="number"
                                      min={0}
                                      value={salaryMax}
                                      onChange={(e) => setSalaryMax(e.target.value)}
                                      placeholder="85000"
                                      className="saas-input font-mono text-xs tabular-nums"
                                    />
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Custom Range Text (optional)</label>
                                    <input
                                      type="text"
                                      maxLength={60}
                                      value={salaryRange}
                                      onChange={(e) => setSalaryRange(e.target.value)}
                                      placeholder="60,000-85,000"
                                      className="saas-input font-mono text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Period</label>
                                    <select
                                      value={salaryPeriod}
                                      onChange={(e) => setSalaryPeriod(e.target.value as SalaryPeriod)}
                                      className="saas-input text-xs"
                                    >
                                      <option value="monthly">Monthly</option>
                                      <option value="annual">Annual</option>
                                      <option value="hourly">Hourly</option>
                                      <option value="project">Project</option>
                                    </select>
                                  </div>
                                </div>
                                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={salaryNegotiable}
                                    onChange={(e) => setSalaryNegotiable(e.target.checked)}
                                    className="rounded border-zinc-300 text-zinc-950 focus:ring-zinc-900"
                                  />
                                  <span>Salary is negotiable</span>
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Performance Bonuses</label>
                                    <input
                                      type="text"
                                      maxLength={160}
                                      value={performanceBonus}
                                      onChange={(e) => setPerformanceBonus(e.target.value)}
                                      placeholder="e.g. Quarterly KPI bonus"
                                      className="saas-input text-xs"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-zinc-600 mb-1">Other Compensation</label>
                                    <input
                                      type="text"
                                      maxLength={240}
                                      value={otherCompensation}
                                      onChange={(e) => setOtherCompensation(e.target.value)}
                                      placeholder="e.g. Equity, commission"
                                      className="saas-input text-xs"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Benefits &amp; Allowances (comma separated)
                              </label>
                              <input
                                type="text"
                                value={benefitsInput}
                                onChange={(e) => setBenefitsInput(e.target.value)}
                                placeholder="e.g. Festival bonus, Health insurance, Annual leave"
                                className="saas-input text-xs"
                              />
                              <div className="flex flex-wrap gap-1.5 mt-1.5">
                                {[
                                  'Festival Bonus',
                                  'Annual Bonus',
                                  'Health Insurance',
                                  'Provident Fund',
                                  'Paid Leave',
                                  'Transport Allowance',
                                  'Food Allowance',
                                  'Remote Work Benefits',
                                  'Professional Development',
                                ].map((perk) => (
                                  <button
                                    key={perk}
                                    type="button"
                                    onClick={() => {
                                      const existing = parseCommaList(benefitsInput, 15);
                                      if (!existing.some((x) => x.toLowerCase() === perk.toLowerCase())) {
                                        setBenefitsInput([...existing, perk].join(', '));
                                      }
                                    }}
                                    className="text-xs text-zinc-600 hover:text-zinc-950 border border-zinc-200/80 bg-zinc-50 hover:bg-zinc-100 rounded px-2 py-0.5 transition-colors"
                                  >
                                    + {perk}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Work Schedule</label>
                                <input
                                  type="text"
                                  maxLength={140}
                                  value={workSchedule}
                                  onChange={(e) => setWorkSchedule(e.target.value)}
                                  placeholder="e.g. Sun–Thu, 9 AM–6 PM"
                                  className="saas-input text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">Reports To</label>
                                <input
                                  type="text"
                                  maxLength={100}
                                  value={reportingTo}
                                  onChange={(e) => setReportingTo(e.target.value)}
                                  placeholder="e.g. Head of Engineering"
                                  className="saas-input text-xs"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section 4: Company & Context */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, company: !s.company }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950">4. Company &amp; Role Context</p>
                            <p className="text-xs text-zinc-500">Factual company intro and team goals</p>
                          </div>
                          {openStudioSections.company ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.company && (
                          <div className="space-y-3 pt-1">
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-xs font-medium text-zinc-600">
                                  Company Overview (optional)
                                </label>
                                {profile && (profile.industry || profile.companySize || profile.country) && (
                                  <button
                                    type="button"
                                    onClick={() => setCompanyOverviewInput(buildFactualProfileOverview())}
                                    className="text-xs font-medium text-zinc-700 hover:text-zinc-950 underline"
                                  >
                                    Use profile facts
                                  </button>
                                )}
                              </div>
                              <textarea
                                rows={3}
                                maxLength={1200}
                                value={companyOverviewInput}
                                onChange={(e) => setCompanyOverviewInput(e.target.value)}
                                placeholder="Share verified facts about your company, product, or team..."
                                className="saas-input text-xs leading-relaxed"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Extra Role Context &amp; Goals (optional)
                              </label>
                              <textarea
                                rows={3}
                                maxLength={1500}
                                value={jobNotes}
                                onChange={(e) => setJobNotes(e.target.value)}
                                placeholder="Key 90-day outcomes, team size, tools, or client focus..."
                                className="saas-input text-xs leading-relaxed"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                About the Team (optional)
                              </label>
                              <textarea
                                rows={2}
                                maxLength={800}
                                value={aboutTheTeamInput}
                                onChange={(e) => setAboutTheTeamInput(e.target.value)}
                                placeholder="Team size, collaboration style, or who this role works with..."
                                className="saas-input text-xs leading-relaxed"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Career Growth &amp; Learning (optional)
                              </label>
                              <textarea
                                rows={2}
                                maxLength={800}
                                value={careerGrowthInput}
                                onChange={(e) => setCareerGrowthInput(e.target.value)}
                                placeholder="Mentorship, promotion path, or training opportunities..."
                                className="saas-input text-xs leading-relaxed"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-zinc-600 mb-1">
                                Additional Public Information (optional)
                              </label>
                              <textarea
                                rows={2}
                                maxLength={800}
                                value={additionalInfoInput}
                                onChange={(e) => setAdditionalInfoInput(e.target.value)}
                                placeholder="Any extra public context candidates should know..."
                                className="saas-input text-xs leading-relaxed"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section 5: Strictly Private Internal Notes */}
                      <div className="pt-3 border-t border-zinc-200/80 space-y-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenStudioSections((s) => ({ ...s, privacy: !s.privacy }))
                          }
                          className="w-full flex items-center justify-between text-left"
                        >
                          <div>
                            <p className="text-xs font-semibold text-zinc-950 flex items-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-zinc-500" />
                              <span>Internal Recruiter Notes (Private)</span>
                            </p>
                            <p className="text-xs text-zinc-500">Stored privately — never shown on the public job page</p>
                          </div>
                          {openStudioSections.privacy ? (
                            <ChevronUp className="w-4 h-4 text-zinc-500 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-zinc-500 shrink-0" />
                          )}
                        </button>
                        {openStudioSections.privacy && (
                          <div className="pt-1">
                            <textarea
                              rows={3}
                              maxLength={1500}
                              value={internalNotes}
                              onChange={(e) => setInternalNotes(e.target.value)}
                              placeholder="Confidential hiring manager budget notes, interview panel names, or internal deadlines..."
                              className="saas-input text-xs leading-relaxed bg-zinc-50"
                            />
                            <p className="text-xs text-zinc-500 mt-1">
                              Protected by Firestore access rules: only your company account and admins can read this note.
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-zinc-200/80">
                        <button
                          type="submit"
                          disabled={generatingJob || isPendingReview}
                          className="flex-1 saas-btn-primary py-2.5 px-4 text-xs"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{generatingJob ? 'Drafting Job Ad...' : t('generateJobBtn')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isPendingReview}
                          onClick={handleStartManualDraft}
                          className="saas-btn-secondary py-2.5 px-3.5 text-xs whitespace-nowrap"
                        >
                          Write Manually
                        </button>
                      </div>
                    </form>

                    {/* RIGHT: Editor, Quality Review & Career-Page Preview */}
                    <div className="lg:col-span-7 saas-surface rounded-xl p-5 sm:p-6">
                      {!generatedDraft ? (
                        (() => {
                          const studioJob = lastStudioJobId ? jobById.get(lastStudioJobId) : null;
                          if (studioJob) {
                            const isPublished = studioJob.status === 'published';
                            return (
                              <div className="space-y-5">
                                <div className="flex items-start justify-between gap-3 pb-4 border-b border-zinc-200/80">
                                  <div>
                                    <div
                                      className={`flex items-center gap-2 text-xs font-semibold ${
                                        isPublished ? 'text-zinc-950' : 'text-zinc-700'
                                      }`}
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      <span>
                                        {isPublished
                                          ? 'Published & Accepting Applications'
                                          : 'Saved as Draft (Application Portal Paused)'}
                                      </span>
                                    </div>
                                    <h3 className="font-display text-base font-bold text-zinc-950 mt-1">
                                      {studioJob.title}
                                    </h3>
                                    <p className="text-xs text-zinc-500 mt-0.5">
                                      {studioJob.department} · {studioJob.location} · {studioJob.salaryRange}
                                    </p>
                                  </div>
                                  {isPublished ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedJobId(studioJob.id);
                                        setActiveTab('candidates');
                                      }}
                                      className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                                    >
                                      <span>Open Applicants &amp; Screening</span>
                                      <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busyJobId === studioJob.id || isPendingReview}
                                      onClick={() => void handleToggleJobPublish(studioJob)}
                                      className="saas-btn-primary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                                    >
                                      <span>Publish &amp; Open Portal</span>
                                      <ArrowRight className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>

                                {isPublished && (
                                  <div className="rounded-xl bg-zinc-50 p-4 space-y-2.5">
                                    <p className="text-xs font-medium text-zinc-600">
                                      Public Candidate Application Link
                                    </p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <code className="flex-1 min-w-[180px] text-xs font-mono text-zinc-800 bg-white border border-zinc-200/80 rounded-md px-3 py-1.5 truncate">
                                        {getApplyUrl(studioJob.id)}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() => void copyToClipboard(getApplyUrl(studioJob.id), `pub-url-${studioJob.id}`)}
                                        className="saas-btn-secondary px-3 py-1.5 text-xs"
                                      >
                                        {copiedId === `pub-url-${studioJob.id}` ? <Check className="w-3.5 h-3.5 text-zinc-950" /> : <Copy className="w-3.5 h-3.5" />}
                                        <span>{copiedId === `pub-url-${studioJob.id}` ? 'Copied Link' : 'Copy Link'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onNavigate(`/apply/${studioJob.id}`)}
                                        className="saas-btn-secondary px-3 py-1.5 text-xs"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        <span>Open Apply Page</span>
                                      </button>
                                    </div>
                                  </div>
                                )}

                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {isPublished && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void copyToClipboard(studioJob.facebookPost, `pub-post-${studioJob.id}`)}
                                          className="saas-btn-secondary px-3 py-1.5"
                                        >
                                          {copiedId === `pub-post-${studioJob.id}` ? <Check className="w-3.5 h-3.5 text-zinc-950" /> : <Copy className="w-3.5 h-3.5" />}
                                          <span>{copiedId === `pub-post-${studioJob.id}` ? 'Facebook Copied' : 'Copy Facebook Post'}</span>
                                        </button>
                                        {studioJob.postingDetails?.linkedinPost && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void copyToClipboard(
                                                studioJob.postingDetails?.linkedinPost || '',
                                                `pub-li-${studioJob.id}`
                                              )
                                            }
                                            className="saas-btn-secondary px-3 py-1.5"
                                          >
                                            {copiedId === `pub-li-${studioJob.id}` ? <Check className="w-3.5 h-3.5 text-zinc-950" /> : <Copy className="w-3.5 h-3.5" />}
                                            <span>{copiedId === `pub-li-${studioJob.id}` ? 'LinkedIn Copied' : 'Copy LinkedIn Post'}</span>
                                          </button>
                                        )}
                                        <a
                                          href={getFacebookShareHref(studioJob)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="saas-btn-secondary px-3 py-1.5"
                                        >
                                          <Share2 className="w-3.5 h-3.5" />
                                          <span>Share on Facebook</span>
                                        </a>
                                        <a
                                          href={getLinkedInShareHref(studioJob)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="saas-btn-secondary px-3 py-1.5"
                                        >
                                          LinkedIn
                                        </a>
                                        <button
                                          type="button"
                                          disabled={busyJobId === studioJob.id}
                                          onClick={() => void handleToggleJobPublish(studioJob)}
                                          className="saas-btn-secondary px-3 py-1.5"
                                        >
                                          <span>Pause Intake</span>
                                        </button>
                                      </>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditJob(studioJob)}
                                      className="saas-btn-secondary px-3 py-1.5"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>{isPublished ? 'Edit Post' : 'Resume Editing'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busyJobId === studioJob.id || isPendingReview}
                                      onClick={() => void handleDuplicateJob(studioJob)}
                                      className="saas-btn-secondary px-3 py-1.5"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Duplicate</span>
                                    </button>
                                    {studioJob.postingDetails?.publishingState !== 'archived' && (
                                      <button
                                        type="button"
                                        disabled={busyJobId === studioJob.id}
                                        onClick={() => void handleArchiveJob(studioJob)}
                                        className="saas-btn-secondary px-3 py-1.5"
                                      >
                                        <Archive className="w-3.5 h-3.5" />
                                        <span>Archive</span>
                                      </button>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setActiveTab('overview')}
                                    className="font-medium text-zinc-900 hover:underline"
                                  >
                                    Manage all roles in Overview →
                                  </button>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div className="py-20 text-center max-w-sm mx-auto">
                              <Briefcase className="w-7 h-7 text-zinc-300 mx-auto mb-3" />
                              <h3 className="font-display text-sm font-semibold text-zinc-900">
                                Job Draft &amp; Career Page Preview
                              </h3>
                              <p className="mt-1 text-xs text-zinc-500 leading-relaxed">
                                Fill the structured sections on the left or pick a starter, then click Draft Job &amp; Social Post or Write Manually to edit, run quality review, preview desktop/mobile layouts, and publish.
                              </p>
                              {jobs.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('overview')}
                                  className="mt-4 text-xs font-medium text-zinc-600 hover:text-zinc-950 underline"
                                >
                                  Edit or manage existing jobs in Overview →
                                </button>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <div className="space-y-4">
                          {/* Top Toolbar: Mode toggle, approval metadata, Save/Publish */}
                          <div className="flex flex-col gap-3 pb-4 border-b border-zinc-200/80">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="font-display text-base font-bold text-zinc-950 truncate">
                                  {roleTitle || 'Untitled Role'}
                                </h3>
                                <p className="text-xs text-zinc-500 mt-0.5 truncate">
                                  {[
                                    companyNameInput || 'Company',
                                    department.trim() || 'General',
                                    workArrangement ? workArrangement.replace('_', '-') : '',
                                    location.trim() || 'Unspecified',
                                    buildEffectiveSalaryLabel(),
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <select
                                  value={reviewStatus}
                                  onChange={(e) => setReviewStatus(e.target.value as JobReviewStatus)}
                                  aria-label="Draft approval status"
                                  className="saas-input py-1.5 text-xs w-auto"
                                >
                                  <option value="draft">Draft</option>
                                  <option value="pending_approval">Pending Approval</option>
                                  <option value="approved">Approved</option>
                                </select>
                                <button
                                  type="button"
                                  disabled={publishingJob || isPendingReview}
                                  onClick={() => void handleSaveOrPublishJob('draft')}
                                  className="saas-btn-secondary px-3 py-2 text-xs whitespace-nowrap"
                                >
                                  {editingJobId ? t('updateDraftBtn') : t('saveDraftBtn')}
                                </button>
                                <button
                                  type="button"
                                  disabled={publishingJob || isPendingReview}
                                  onClick={() => void handleSaveOrPublishJob('published')}
                                  className="saas-btn-primary px-4 py-2 text-xs whitespace-nowrap"
                                >
                                  {publishingJob
                                    ? 'Saving...'
                                    : editingJobId
                                      ? t('updatePublishBtn')
                                      : t('publishJobBtn')}
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center p-0.5 bg-zinc-100 rounded-lg text-xs">
                                <button
                                  type="button"
                                  onClick={() => setJobPreviewMode('edit')}
                                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                                    jobPreviewMode === 'edit' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                                  }`}
                                >
                                  Edit Sections
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setJobPreviewMode('form')}
                                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                                    jobPreviewMode === 'form' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                                  }`}
                                >
                                  Form Builder{applicationFields.length > 0 ? ` (${applicationFields.length})` : ''}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setJobPreviewMode('customize')}
                                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                                    jobPreviewMode === 'customize' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                                  }`}
                                >
                                  Page &amp; Branding
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleRunQualityReview(true)}
                                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                                    jobPreviewMode === 'review' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                                  }`}
                                >
                                  {qualityReview
                                    ? `Quality Review (${qualityReview.score}%)`
                                    : 'Quality Review'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setJobPreviewMode('candidate')}
                                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                                    jobPreviewMode === 'candidate' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600 hover:text-zinc-900'
                                  }`}
                                >
                                  Candidate Preview
                                </button>
                              </div>

                              {jobPreviewMode === 'candidate' && (
                                <div className="flex items-center p-0.5 bg-zinc-100 rounded-lg text-xs">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewViewport('desktop')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                                      previewViewport === 'desktop'
                                        ? 'bg-white text-zinc-950 shadow-2xs'
                                        : 'text-zinc-500 hover:text-zinc-900'
                                    }`}
                                  >
                                    <Monitor className="w-3.5 h-3.5" />
                                    <span>Desktop</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewViewport('mobile')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors ${
                                      previewViewport === 'mobile'
                                        ? 'bg-white text-zinc-950 shadow-2xs'
                                        : 'text-zinc-500 hover:text-zinc-900'
                                    }`}
                                  >
                                    <Smartphone className="w-3.5 h-3.5" />
                                    <span>Mobile</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Pre-publish soft warning if quality review found errors */}
                          {qualityReview && qualityReview.issues.some((i) => i.severity === 'error') && jobPreviewMode !== 'review' && (
                            <div className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900">
                              <span>
                                Quality review flagged{' '}
                                {qualityReview.issues.filter((i) => i.severity === 'error').length} critical item(s) to check before publishing.
                              </span>
                              <button
                                type="button"
                                onClick={() => setJobPreviewMode('review')}
                                className="font-semibold underline whitespace-nowrap shrink-0"
                              >
                                View Review
                              </button>
                            </div>
                          )}

                          {/* Section-Level AI Refinement Bar (9 actions) */}
                          <div className="rounded-xl bg-zinc-50 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-zinc-700">
                                Refine with AI (Section-Safe)
                              </span>
                              {refiningJob && (
                                <span className="text-xs text-zinc-500">
                                  Updating {refiningSection === 'all' ? 'full draft' : refiningSection}...
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(
                                [
                                  ['Make the wording sharper, clearer, and more professional without inventing facts', 'all', 'Make More Professional'],
                                  ['Make the summary and bullets sharper and more concise', 'all', 'Make Concise'],
                                  ['Make responsibilities specific, realistic, and action-oriented', 'responsibilities', 'Improve Responsibilities'],
                                  ['Keep required qualifications fair, clear, and calibrated to seniority', 'requiredQualifications', 'Improve Qualifications'],
                                  ['Make responsibilities outcome-focused with concrete contributions', 'responsibilities', 'Outcome-Focused'],
                                  ['Tighten the job summary into 2-3 compelling, mobile-scannable sentences', 'summary', 'Improve Summary'],
                                  ['Refine the company overview using only verified company facts', 'companyOverview', 'Improve Company Intro'],
                                  ['Refine career growth opportunities strictly from provided facts without inventing promises', 'careerGrowth', 'Career Growth'],
                                  ['Write a crisp, factual LinkedIn hiring post with {{APPLY_LINK}}', 'linkedinPost', 'Improve LinkedIn Copy'],
                                  ['Write a fresh, engaging, accurate Facebook hiring post with {{APPLY_LINK}}', 'facebookPost', 'Improve Facebook Copy'],
                                ] as const
                              ).map(([promptText, target, label]) => (
                                <button
                                  key={label}
                                  type="button"
                                  disabled={refiningJob || isPendingReview}
                                  onClick={() => void handleRefineJobDraft(promptText, target)}
                                  className="saas-btn-secondary px-2.5 py-1 text-xs whitespace-nowrap"
                                >
                                  {label}
                                </button>
                              ))}
                              <button
                                type="button"
                                disabled={reviewLoading || isPendingReview}
                                onClick={() => void handleRunQualityReview(true)}
                                className="saas-btn-secondary px-2.5 py-1 text-xs whitespace-nowrap border-zinc-300 text-zinc-950"
                              >
                                Review Requirements
                              </button>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={refineInstruction}
                                onChange={(e) => setRefineInstruction(e.target.value)}
                                placeholder="Custom instruction (e.g. emphasize client discovery, remove buzzwords)..."
                                className="flex-1 saas-input py-1.5 text-xs bg-white"
                              />
                              <button
                                type="button"
                                disabled={refiningJob || !refineInstruction.trim() || isPendingReview}
                                onClick={() => void handleRefineJobDraft(undefined, 'all')}
                                className="saas-btn-primary px-3.5 py-1.5 text-xs whitespace-nowrap"
                              >
                                {refiningJob ? 'Refining...' : 'Refine'}
                              </button>
                            </div>
                          </div>

                          {/* MODE: CANDIDATE CAREER-PAGE PREVIEW */}
                          {jobPreviewMode === 'candidate' && (
                            <div className="bg-zinc-50/70 rounded-xl p-3 sm:p-5 border border-zinc-200/70">
                              <JobPostingPreview
                                mode="studio"
                                viewport={previewViewport}
                                companyVerified={companyDoc?.companyVerificationStatus === 'verified'}
                                companyProfileUrl={`/company/${encodeURIComponent(user.uid)}`}
                                companyLogoUrl={companyDoc?.logoUrl}
                                companyBrandColor={companyDoc?.brandColor}
                                job={{
                                  companyName: companyNameInput.trim() || companyDoc?.companyName || 'Hiring Company',
                                  companyWebsite: companyDoc?.website || profile?.companyWebsite,
                                  companyIndustry: companyDoc?.industry || profile?.industry,
                                  companySize: companyDoc?.companySize || profile?.companySize,
                                  title: roleTitle || 'Untitled Role',
                                  department: department.trim() || 'General',
                                  location: location.trim() || 'Unspecified',
                                  employmentType,
                                  experienceLevel: buildExperienceLabel(),
                                  salaryRange: buildEffectiveSalaryLabel(),
                                  summary: generatedDraft.summary,
                                  responsibilities: generatedDraft.responsibilities,
                                  requiredSkills: generatedDraft.requiredSkills,
                                  qualifications: generatedDraft.qualifications,
                                  postingDetails: buildCurrentPostingDetails(),
                                }}
                              />
                            </div>
                          )}

                          {/* MODE: CUSTOM APPLICATION FORM BUILDER */}
                          {jobPreviewMode === 'form' && (
                            <div className="rounded-xl border border-zinc-200/80 bg-white p-4 sm:p-5">
                              <ApplicationFormBuilder
                                fields={applicationFields}
                                onChange={setApplicationFields}
                              />
                            </div>
                          )}

                          {/* MODE: PAGE & BRANDING CUSTOMIZER */}
                          {jobPreviewMode === 'customize' && (
                            <div className="rounded-xl border border-zinc-200/80 bg-white p-4 sm:p-5">
                              <JobPageCustomizer
                                value={pageConfig}
                                companyName={companyNameInput.trim() || 'Hiring Company'}
                                onChange={setPageConfig}
                              />
                            </div>
                          )}

                          {/* MODE: PRE-PUBLISH QUALITY REVIEW */}
                          {jobPreviewMode === 'review' && (
                            <JobQualityReviewPanel
                              review={qualityReview}
                              loading={reviewLoading}
                              onRunReview={() => void handleRunQualityReview(false)}
                            />
                          )}

                          {/* MODE: FULL 11-SECTION EDITOR */}
                          {jobPreviewMode === 'edit' && (
                            <div className="space-y-4">
                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-xs font-medium text-zinc-700">
                                    1. Company Overview (factual, optional)
                                  </label>
                                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                                    {(generatedDraft.companyOverview || '').length}/1200
                                  </span>
                                </div>
                                <textarea
                                  rows={2}
                                  maxLength={1200}
                                  value={generatedDraft.companyOverview || ''}
                                  onChange={(e) => {
                                    setGeneratedDraft({ ...generatedDraft, companyOverview: e.target.value });
                                    setCompanyOverviewInput(e.target.value);
                                  }}
                                  placeholder="Leave empty if you prefer not to show a company bio yet."
                                  className="saas-input text-xs leading-relaxed"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-xs font-medium text-zinc-700">
                                    2. Job Summary (shown at top of job ad)
                                  </label>
                                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                                    {generatedDraft.summary.length}/1500
                                  </span>
                                </div>
                                <textarea
                                  rows={3}
                                  maxLength={1500}
                                  value={generatedDraft.summary}
                                  onChange={(e) =>
                                    setGeneratedDraft({ ...generatedDraft, summary: e.target.value })
                                  }
                                  className="saas-input text-xs leading-relaxed"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-xs font-medium text-zinc-600">
                                    3. About the Role (day-to-day scope, optional)
                                  </label>
                                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                                    {(generatedDraft.aboutTheRole || '').length}/1200
                                  </span>
                                </div>
                                <textarea
                                  rows={2}
                                  maxLength={1200}
                                  value={generatedDraft.aboutTheRole || ''}
                                  onChange={(e) =>
                                    setGeneratedDraft({ ...generatedDraft, aboutTheRole: e.target.value })
                                  }
                                  className="saas-input text-xs leading-relaxed"
                                />
                              </div>

                              <div>
                                <div className="flex items-center justify-between mb-1">
                                  <label className="text-xs font-medium text-zinc-700">
                                    4. Key Responsibilities (one per line · max 12)
                                  </label>
                                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                                    {generatedDraft.responsibilities.filter((r) => r.trim()).length}/12
                                  </span>
                                </div>
                                <textarea
                                  rows={5}
                                  value={generatedDraft.responsibilities.join('\n')}
                                  onChange={(e) =>
                                    setGeneratedDraft({
                                      ...generatedDraft,
                                      responsibilities: e.target.value.split('\n'),
                                    })
                                  }
                                  className="saas-input text-xs leading-relaxed"
                                />
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-xs font-medium text-zinc-700">
                                      5. Required Qualifications (Must-Have · CV Gate)
                                    </label>
                                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                                      {generatedDraft.qualifications.filter((q) => q.trim()).length}/10
                                    </span>
                                  </div>
                                  <textarea
                                    rows={4}
                                    value={generatedDraft.qualifications.join('\n')}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        qualifications: e.target.value.split('\n'),
                                      })
                                    }
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="text-xs font-medium text-zinc-600">
                                      6. Preferred Qualifications (Bonus Only)
                                    </label>
                                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                                      {(generatedDraft.preferredQualifications || []).filter((q) => q.trim()).length}/10
                                    </span>
                                  </div>
                                  <textarea
                                    rows={4}
                                    value={(generatedDraft.preferredQualifications || []).join('\n')}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        preferredQualifications: e.target.value.split('\n'),
                                      })
                                    }
                                    placeholder="Nice-to-have credentials (never disqualifies candidates)"
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label className="block text-xs font-medium text-zinc-700 mb-1">
                                    7. Required Skills (comma separated · AI CV Ranker)
                                  </label>
                                  <input
                                    type="text"
                                    value={generatedDraft.requiredSkills.join(', ')}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        requiredSkills: e.target.value.split(',').map((s) => s.trim()),
                                      })
                                    }
                                    className="saas-input font-mono text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    8. Preferred / Bonus Skills (Never Disqualifies)
                                  </label>
                                  <input
                                    type="text"
                                    value={(generatedDraft.preferredSkills || []).join(', ')}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        preferredSkills: e.target.value.split(',').map((s) => s.trim()),
                                      })
                                    }
                                    className="saas-input font-mono text-xs"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">
                                  Soft Skills &amp; Competencies (comma separated)
                                </label>
                                <input
                                  type="text"
                                  value={(generatedDraft.softSkills || []).join(', ')}
                                  onChange={(e) =>
                                    setGeneratedDraft({
                                      ...generatedDraft,
                                      softSkills: e.target.value.split(',').map((s) => s.trim()),
                                    })
                                  }
                                  className="saas-input text-xs"
                                />
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    9. Working Environment (optional)
                                  </label>
                                  <textarea
                                    rows={2}
                                    maxLength={600}
                                    value={generatedDraft.workingEnvironment || ''}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        workingEnvironment: e.target.value,
                                      })
                                    }
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    10. Application Instructions (optional)
                                  </label>
                                  <textarea
                                    rows={2}
                                    maxLength={600}
                                    value={generatedDraft.applicationInstructions || ''}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        applicationInstructions: e.target.value,
                                      })
                                    }
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                              </div>

                              <div>
                                <button
                                  type="button"
                                  onClick={() => setShowAliasesEditor((prev) => !prev)}
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950"
                                >
                                  {showAliasesEditor ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                  <span>
                                    Equivalent Role Keywords ({(generatedDraft.semanticAliases || []).length}) — optional synonyms for resume matching
                                  </span>
                                </button>
                                {showAliasesEditor && (
                                  <input
                                    type="text"
                                    value={(generatedDraft.semanticAliases || []).join(', ')}
                                    onChange={(e) =>
                                      setGeneratedDraft({
                                        ...generatedDraft,
                                        semanticAliases: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                                      })
                                    }
                                    placeholder="e.g. account management, client acquisition, territory sales"
                                    className="saas-input font-mono text-xs mt-1.5"
                                  />
                                )}
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    About the Team (optional)
                                  </label>
                                  <textarea
                                    rows={2}
                                    maxLength={800}
                                    value={generatedDraft.aboutTheTeam || ''}
                                    onChange={(e) => {
                                      setGeneratedDraft({ ...generatedDraft, aboutTheTeam: e.target.value });
                                      setAboutTheTeamInput(e.target.value);
                                    }}
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-zinc-600 mb-1">
                                    Career Growth (optional)
                                  </label>
                                  <textarea
                                    rows={2}
                                    maxLength={800}
                                    value={generatedDraft.careerGrowth || ''}
                                    onChange={(e) => {
                                      setGeneratedDraft({ ...generatedDraft, careerGrowth: e.target.value });
                                      setCareerGrowthInput(e.target.value);
                                    }}
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-zinc-600 mb-1">
                                  Additional Public Information (optional)
                                </label>
                                <textarea
                                  rows={2}
                                  maxLength={800}
                                  value={generatedDraft.additionalInfo || ''}
                                  onChange={(e) => {
                                    setGeneratedDraft({ ...generatedDraft, additionalInfo: e.target.value });
                                    setAdditionalInfoInput(e.target.value);
                                  }}
                                  className="saas-input text-xs leading-relaxed"
                                />
                              </div>

                              <div className="pt-3 border-t border-zinc-200/80 space-y-4">
                                <div>
                                  <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <label className="text-xs font-medium text-zinc-700">
                                      11. Facebook Post Copy (Application URL auto-inserted on Publish)
                                    </label>
                                    <div className="flex items-center gap-3 text-xs text-zinc-500">
                                      <span className="font-mono tabular-nums">{generatedDraft.facebookPost.length}/3000</span>
                                      <button
                                        type="button"
                                        onClick={() => void copyToClipboard(generatedDraft.facebookPost, 'draft-social-copy')}
                                        className="inline-flex items-center gap-1 font-medium text-zinc-900 hover:text-zinc-950 hover:underline"
                                      >
                                        {copiedId === 'draft-social-copy' ? <Check className="w-3 h-3 text-zinc-950" /> : <Copy className="w-3 h-3" />}
                                        <span>{copiedId === 'draft-social-copy' ? 'Copied' : 'Copy Facebook'}</span>
                                      </button>
                                    </div>
                                  </div>
                                  <textarea
                                    rows={4}
                                    maxLength={3000}
                                    value={generatedDraft.facebookPost}
                                    onChange={(e) =>
                                      setGeneratedDraft({ ...generatedDraft, facebookPost: e.target.value })
                                    }
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>

                                <div>
                                  <div className="flex items-center justify-between gap-2 mb-1.5">
                                    <label className="text-xs font-medium text-zinc-700">
                                      12. LinkedIn Post Copy (Professional format · optional)
                                    </label>
                                    <div className="flex items-center gap-3 text-xs text-zinc-500">
                                      <span className="font-mono tabular-nums">{(generatedDraft.linkedinPost || '').length}/3000</span>
                                      <button
                                        type="button"
                                        onClick={() => void copyToClipboard(generatedDraft.linkedinPost || '', 'draft-linkedin-copy')}
                                        className="inline-flex items-center gap-1 font-medium text-zinc-900 hover:text-zinc-950 hover:underline"
                                      >
                                        {copiedId === 'draft-linkedin-copy' ? <Check className="w-3 h-3 text-zinc-950" /> : <Copy className="w-3 h-3" />}
                                        <span>{copiedId === 'draft-linkedin-copy' ? 'Copied' : 'Copy LinkedIn'}</span>
                                      </button>
                                    </div>
                                  </div>
                                  <textarea
                                    rows={4}
                                    maxLength={3000}
                                    value={generatedDraft.linkedinPost || ''}
                                    onChange={(e) =>
                                      setGeneratedDraft({ ...generatedDraft, linkedinPost: e.target.value })
                                    }
                                    placeholder="Optional tailored LinkedIn post copy with {{APPLY_LINK}}..."
                                    className="saas-input text-xs leading-relaxed"
                                  />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CANDIDATES & AI SHORTLIST RANKING */}
              {activeTab === 'candidates' && (
                <div className="space-y-5">
                  {!selectedJob ? (
                    <div className="saas-surface rounded-xl p-12 text-center">
                      <p className="text-sm font-semibold text-zinc-900">Select or create a job first</p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('jobs')}
                        className="mt-4 saas-btn-primary px-4 py-2 text-xs"
                      >
                        Go to Job Studio
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Job Action Toolbar + Two-Stage Pre-Filter Controls */}
                      <div className="saas-surface rounded-xl p-5 space-y-4">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                          <div className="min-w-0">
                            <h2 className="font-display text-base font-bold text-zinc-950 truncate">
                              {selectedJob.title}
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-zinc-500">
                              <span
                                className={`font-mono tabular-nums ${
                                  applications.length >= platformMaxAppsPerJob
                                    ? 'text-zinc-950 font-semibold'
                                    : ''
                                }`}
                              >
                                {applications.length} / {platformMaxAppsPerJob} CVs
                              </span>
                              {applications.length >= platformMaxAppsPerJob && (
                                <span className="text-xs font-medium text-zinc-900 bg-zinc-100 border border-zinc-950/15 px-2 py-0.5 rounded">
                                  Limit reached — close intake or raise cap in Super Admin
                                </span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span className="truncate">Skills: {selectedJob.requiredSkills.slice(0, 5).join(', ')}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-xs text-zinc-500">
                                /apply/{selectedJob.id}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {selectedJob.status === 'published' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void copyToClipboard(getApplyUrl(selectedJob.id), `cand-url-${selectedJob.id}`)}
                                  className="saas-btn-secondary px-2.5 py-1.5 text-xs whitespace-nowrap"
                                >
                                  {copiedId === `cand-url-${selectedJob.id}` ? (
                                    <Check className="w-3 h-3 text-zinc-950" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedId === `cand-url-${selectedJob.id}` ? 'Copied CV Link' : t('copyApplyLink')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onNavigate(`/apply/${selectedJob.id}`)}
                                  className="saas-btn-secondary px-2.5 py-1.5 text-xs whitespace-nowrap"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>{t('previewPortal')}</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Independent Screening Controls */}
                        <div className="pt-4 border-t border-zinc-200/80 space-y-3">
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 items-end">
                            <div className="xl:col-span-5">
                              <label className="block text-xs font-medium text-zinc-500 mb-1">
                                Additional Relevant Skills (Qualification &amp; AI Ranking)
                              </label>
                              <input
                                type="text"
                                value={extraFilterSkills}
                                onChange={(e) => setExtraFilterSkills(e.target.value)}
                                placeholder="e.g. CRM, B2B Sales, Excel, Python..."
                                className="saas-input py-1.5 text-xs"
                              />
                            </div>
                            <div className="xl:col-span-2">
                              <label className="block text-xs font-medium text-zinc-500 mb-1">
                                Qualification Filter
                              </label>
                              <select
                                value={strictPassGate ? 'strict' : 'flexible'}
                                onChange={(e) => setStrictPassGate(e.target.value === 'strict')}
                                aria-label="Qualification filter mode"
                                className="saas-input py-1.5 text-xs font-medium"
                              >
                                <option value="strict">Strict 100% Match</option>
                                <option value="flexible">Flexible Top-K</option>
                              </select>
                            </div>
                            <div className="xl:col-span-3">
                              <label className="block text-xs font-medium text-zinc-500 mb-1">
                                AI Screen Count
                              </label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={200}
                                  aria-label="Custom AI screen count"
                                  value={screenAllCvs ? Math.max(1, cvRankStageApps.length) : aiTopLimit}
                                  onChange={(e) => {
                                    setScreenAllCvs(false);
                                    setAiTopLimit(Math.max(1, Math.min(200, Number(e.target.value) || 1)));
                                  }}
                                  className="w-20 saas-input py-1.5 text-xs font-mono tabular-nums text-center"
                                />
                                <button
                                  type="button"
                                  onClick={() => setScreenAllCvs((prev) => !prev)}
                                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                    screenAllCvs
                                      ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-semibold'
                                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                                  }`}
                                >
                                  All ({cvRankStageApps.length})
                                </button>
                              </div>
                            </div>
                            <div className="xl:col-span-2">
                              <label className="block text-xs font-medium text-zinc-500 mb-1">
                                Shortlist Threshold %
                              </label>
                              <input
                                type="number"
                                min={30}
                                max={95}
                                aria-label="Shortlist threshold percentage"
                                value={shortlistThreshold}
                                onChange={(e) =>
                                  setShortlistThreshold(Math.max(30, Math.min(95, Number(e.target.value) || 70)))
                                }
                                className="w-full saas-input py-1.5 text-xs font-mono tabular-nums text-center"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-zinc-500">
                              Active queue: <strong className="text-zinc-800">{cvRankStageApps.length}</strong> resume(s) · Screen{' '}
                              {screenAllCvs ? `All ${cvRankStageApps.length}` : `Top ${Math.min(aiTopLimit, Math.max(1, cvRankStageApps.length))}`} · Auto-shortlist at &ge;{shortlistThreshold}%
                            </p>
                            <button
                              type="button"
                              disabled={
                                screeningLoading ||
                                cvRankStageApps.length === 0 ||
                                !canRunScreening(selectedJob.status)
                              }
                              onClick={() => void handleRunAiScreening()}
                              className="saas-btn-primary px-4 py-2 text-xs whitespace-nowrap shrink-0"
                            >
                              {screeningLoading
                                ? 'Closing Intake & AI Ranking...'
                                : !canRunScreening(selectedJob.status)
                                  ? 'Screening Locked'
                                  : selectedJob.status === 'published'
                                    ? `Close Intake & Run AI (${screenAllCvs ? `All ${cvRankStageApps.length}` : `Top ${Math.min(aiTopLimit, cvRankStageApps.length)}`})`
                                    : screenAllCvs
                                      ? `Run AI Screening (All ${cvRankStageApps.length})`
                                      : `Run AI Screening (Top ${Math.min(aiTopLimit, cvRankStageApps.length)})`}
                            </button>
                          </div>
                        </div>

                        {lastScreeningMeta && (
                          <div className="text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Pre-screen qualified:{' '}
                              <strong className="text-zinc-950">{lastScreeningMeta.stage1PassedCount}</strong> /{' '}
                              <strong className="text-zinc-950">{lastScreeningMeta.totalCandidates}</strong>
                              {lastScreeningMeta.borderlineRescuedCount > 0 && (
                                <span className="text-zinc-700"> (+{lastScreeningMeta.borderlineRescuedCount} semantic intent)</span>
                              )}
                              {' → '}AI ranked Top <strong className="text-zinc-950">{lastScreeningMeta.aiEvaluatedCount}</strong>
                              {' '}({lastScreeningMeta.strictPassGate ? 'Strict Match' : 'Flexible Top-K'}
                              {lastScreeningMeta.indexTimeMs > 0 ? ` · ${lastScreeningMeta.indexTimeMs}ms` : ''}).
                              {lastScreeningMeta.failedChunksCount ? ` · ${lastScreeningMeta.failedChunksCount} chunk fallback` : ''}
                            </span>
                            {lastScreeningMeta.tokensSavedPct > 0 && (
                              <span className="font-mono font-semibold text-zinc-950 tabular-nums">
                                ~{lastScreeningMeta.tokensSavedPct}% AI tokens saved
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Step 3 -> Step 4 Handoff: Advance Validated Candidates to Mock Assessments */}
                      {cvRankStageApps.length > 0 && (
                        <div className="saas-surface rounded-xl px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="text-xs">
                            <p className="font-semibold text-zinc-900">
                              Advance to Mock Assessments ({shortlistedPendingMock.length} shortlisted ready)
                            </p>
                            <p className="text-zinc-500 mt-0.5">
                              Invited applicants move from screening directly into your Mock Assessments queue.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                aria-label="Assessment batch count"
                                value={mockSendAll ? Math.max(1, shortlistedPendingMock.length) : mockCap}
                                onChange={(e) => {
                                  setMockSendAll(false);
                                  setMockCap(Math.max(1, Math.min(100, Number(e.target.value) || 1)));
                                }}
                                className="w-16 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-mono tabular-nums text-center"
                              />
                              <button
                                type="button"
                                onClick={() => setMockSendAll((prev) => !prev)}
                                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors ${
                                  mockSendAll
                                    ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-semibold'
                                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                                }`}
                              >
                                All
                              </button>
                            </div>
                            <select
                              value={mockScheduleMode}
                              onChange={(e) => setMockScheduleMode(e.target.value as 'now' | '2h' | 'custom')}
                              aria-label="Assessment start schedule"
                              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-800"
                            >
                              <option value="now">Start Immediately</option>
                              <option value="2h">Lock for +2 Hours</option>
                              <option value="custom">Custom Start Time</option>
                            </select>
                            {mockScheduleMode === 'custom' && (
                              <input
                                type="datetime-local"
                                value={mockCustomTime}
                                onChange={(e) => setMockCustomTime(e.target.value)}
                                className="rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs"
                              />
                            )}
                            <button
                              type="button"
                              disabled={
                                bulkCreatingMocks ||
                                shortlistedPendingMock.length === 0 ||
                                !canCreateMockInterviews(selectedJob.status)
                              }
                              onClick={() => void handleBulkCreateMockInterviews()}
                              className="saas-btn-primary px-3.5 py-1.5 text-xs whitespace-nowrap"
                            >
                              {bulkCreatingMocks
                                ? batchProgressText || 'Creating Assessments...'
                                : mockSendAll
                                  ? `Send to Assessments (${shortlistedPendingMock.length})`
                                  : `Invite Top ${Math.min(shortlistedPendingMock.length, mockCap)}`}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Search, 3-Bucket Filter & Irrelevant CV Cleanup */}
                      {(screeningBucketCounts.qualified > 0 ||
                        screeningBucketCounts.nearMatch > 0 ||
                        screeningBucketCounts.irrelevant > 0) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-zinc-100 rounded-lg border border-zinc-200/70">
                            {(
                              [
                                ['all', `All (${cvRankStageApps.length})`],
                                ['qualified_pass', `Qualified (${screeningBucketCounts.qualified})`],
                                ['near_match_review', `Near Match (${screeningBucketCounts.nearMatch})`],
                                ['irrelevant_off_field', `Irrelevant (${screeningBucketCounts.irrelevant})`],
                              ] as const
                            ).map(([bucket, label]) => (
                              <button
                                key={bucket}
                                type="button"
                                onClick={() => setScreeningBucketFilter(bucket)}
                                className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                                  screeningBucketFilter === bucket
                                    ? 'bg-white text-zinc-950 shadow-2xs'
                                    : 'text-zinc-600 hover:text-zinc-950'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          {screeningBucketCounts.irrelevant > 0 && (
                            <div className="flex items-center gap-1.5">
                              {confirmRejectIrrelevant ? (
                                <>
                                  <span className="text-zinc-600">
                                    Remove {screeningBucketCounts.irrelevant} off-field CV(s)?
                                  </span>
                                  <button
                                    type="button"
                                    disabled={bulkAppActionBusy}
                                    onClick={() => void handleRejectIrrelevantApps()}
                                    className="px-2.5 py-1 font-medium text-white bg-zinc-950 rounded-md hover:bg-zinc-800 disabled:opacity-50"
                                  >
                                    {bulkAppActionBusy ? 'Removing...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={bulkAppActionBusy}
                                    onClick={() => setConfirmRejectIrrelevant(false)}
                                    className="px-2 py-1 text-zinc-600 hover:text-zinc-950"
                                  >
                                    Cancel
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={bulkAppActionBusy}
                                  onClick={() => setConfirmRejectIrrelevant(true)}
                                  className="px-2.5 py-1.5 font-medium text-zinc-800 bg-white border border-zinc-950/15 rounded-lg hover:bg-zinc-100 disabled:opacity-50 whitespace-nowrap"
                                >
                                  Remove Irrelevant ({screeningBucketCounts.irrelevant})
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Search & Moved Queue Summary */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-sm">
                          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search screening queue..."
                            className="saas-input pl-8 py-1.5 text-xs"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-xs text-zinc-500">
                          <span className="font-mono tabular-nums text-zinc-700">
                            In Screening Queue: <strong>{cvRankStageApps.length}</strong>
                          </span>
                          {cvMovedToMockCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('interviews')}
                              className="font-medium text-zinc-900 hover:underline whitespace-nowrap"
                            >
                              {cvMovedToMockCount} in Mock Assessments →
                            </button>
                          )}
                          {cvRejectedCount > 0 && (
                            <span className="font-mono tabular-nums text-zinc-500">
                              {cvRejectedCount} rejected
                            </span>
                          )}
                          {applications.length > 0 && (
                            <div className="inline-flex items-center gap-1.5 pl-1">
                              <button
                                type="button"
                                onClick={handleExportApplicationsCsv}
                                className="saas-btn-secondary px-2.5 py-1.5 text-xs"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Export CSV</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setPrintScorecardOpen(true)}
                                className="saas-btn-secondary px-2.5 py-1.5 text-xs"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>Print Scorecard</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bulk Selection Bar */}
                      {selectedAppIds.length > 0 && (
                        <div className="saas-surface rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border-zinc-950/15 bg-zinc-100">
                          <span className="text-xs font-medium text-zinc-900">
                            <span className="font-mono tabular-nums">{selectedAppIds.length}</span> candidate(s) selected
                          </span>
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button
                              type="button"
                              disabled={bulkAppActionBusy}
                              onClick={() => void handleBulkUpdateAppStatus('shortlisted')}
                              className="px-2.5 py-1 font-medium text-zinc-950 bg-white border border-zinc-300 rounded-md hover:bg-zinc-50 disabled:opacity-50"
                            >
                              Shortlist
                            </button>
                            {selectedPendingMockApps.length > 0 && selectedJob && canCreateMockInterviews(selectedJob.status) && (
                              <button
                                type="button"
                                disabled={bulkCreatingMocks || bulkAppActionBusy}
                                onClick={() => void handleBulkCreateMockInterviews(selectedPendingMockApps)}
                                className="saas-btn-primary px-2.5 py-1 text-xs"
                              >
                                Send Mock Assessment ({selectedPendingMockApps.length})
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={bulkAppActionBusy}
                              onClick={() => void handleBulkUpdateAppStatus('rejected')}
                              className="px-2.5 py-1 font-medium text-zinc-900 bg-zinc-100 border border-zinc-300 rounded-md hover:bg-zinc-200 disabled:opacity-50"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedAppIds([])}
                              className="px-2 py-1 text-zinc-500 hover:text-zinc-950"
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                      )}

                      {/* High-Density Candidate Data Grid (Active Applicants & AI Rank Queue Only) */}
                      <div className="saas-surface rounded-xl overflow-hidden">
                        {loadingApps ? (
                          <div className="p-8 text-center text-xs text-zinc-500">Loading applicants...</div>
                        ) : filteredApplications.length === 0 ? (
                          <div className="p-12 text-center space-y-2">
                            <p className="text-sm font-semibold text-zinc-900">
                              {applications.length === 0 ? t('noCvsYet') : 'All applicants have been processed'}
                            </p>
                            <p className="text-xs text-zinc-500">
                              {applications.length === 0
                                ? t('noCvsHint')
                                : `${cvMovedToMockCount} candidate(s) moved to Mock Assessments${cvRejectedCount > 0 ? ` · ${cvRejectedCount} rejected` : ''}.`}
                            </p>
                            <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                              {selectedJob.status === 'published' && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(`/apply/${selectedJob.id}`)}
                                  className="saas-btn-primary px-4 py-2 text-xs"
                                >
                                  Open Public Application Page
                                </button>
                              )}
                              {cvMovedToMockCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('interviews')}
                                  className="saas-btn-primary px-4 py-2 text-xs"
                                >
                                  Continue to Mock Assessments ({cvMovedToMockCount}) →
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="md:overflow-x-auto">
                            <table className="block md:table w-full text-left border-collapse">
                              <thead className="hidden md:table-header-group">
                                <tr className="border-b border-zinc-200/80 bg-zinc-50/60 text-xs font-medium text-zinc-500">
                                  <th className="py-2.5 pl-4 pr-2 w-8">
                                    <input
                                      type="checkbox"
                                      aria-label="Select all visible candidates"
                                      checked={
                                        filteredApplications.length > 0 &&
                                        filteredApplications.every((a) => selectedAppIds.includes(a.id))
                                      }
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedAppIds(filteredApplications.map((a) => a.id));
                                        } else {
                                          setSelectedAppIds([]);
                                        }
                                      }}
                                      className="rounded border-zinc-300 accent-zinc-950"
                                    />
                                  </th>
                                  <th className="py-2.5 px-3">Rank</th>
                                  <th className="py-2.5 px-4">Candidate</th>
                                  <th className="py-2.5 px-4 text-right">AI Match</th>
                                  <th className="py-2.5 px-4">Status</th>
                                  <th className="py-2.5 px-4 text-right">Actions</th>
                                </tr>
                              </thead>
                              <tbody className="block md:table-row-group divide-y divide-zinc-200/70 text-sm">
                                {filteredApplications.map((app) => (
                                  <tr
                                    key={app.id}
                                    className={`block md:table-row p-4 md:p-0 space-y-2.5 md:space-y-0 group transition-colors ${
                                      selectedAppIds.includes(app.id)
                                        ? 'bg-blue-50/50'
                                        : 'hover:bg-slate-50/80'
                                    }`}
                                  >
                                    <td className="inline-block md:table-cell pr-2.5 md:py-3 md:pl-4 md:pr-2 align-middle">
                                      <input
                                        type="checkbox"
                                        aria-label={`Select ${app.fullName}`}
                                        checked={selectedAppIds.includes(app.id)}
                                        onChange={() =>
                                          setSelectedAppIds((prev) =>
                                            prev.includes(app.id)
                                              ? prev.filter((id) => id !== app.id)
                                              : [...prev, app.id]
                                          )
                                        }
                                        className="rounded border-zinc-300 accent-blue-700"
                                      />
                                    </td>
                                    <td className="inline-block md:table-cell md:py-3 md:px-3 font-mono text-xs font-medium text-zinc-500 tabular-nums align-middle">
                                      {app.aiRank > 0 ? `#${app.aiRank}` : '—'}
                                    </td>
                                    <td className="block md:table-cell md:py-3 md:px-4">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => setInspectedApp(app)}
                                          className="font-semibold text-[13px] text-zinc-950 hover:text-zinc-700 text-left transition-colors"
                                        >
                                          {app.fullName}
                                        </button>
                                        {app.manualOverride === 'promoted' && (
                                          <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                            Promoted
                                          </span>
                                        )}
                                        {app.manualOverride === 'rejected' && (
                                          <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-rose-50 text-rose-700 border border-rose-200/80">
                                            Rejected
                                          </span>
                                        )}
                                        {app.reviewerNote && (
                                          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 border border-zinc-200/80">
                                            Note
                                          </span>
                                        )}
                                        {app.screeningBucket === 'near_match_review' && (
                                          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80">
                                            Near Match
                                          </span>
                                        )}
                                        {app.screeningBucket === 'irrelevant_off_field' && (
                                          <span className="text-xs font-medium px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 border border-zinc-200">
                                            Off-field
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-xs text-zinc-500 mt-0.5">
                                        {app.yearsExperience} yrs · {app.skills.slice(0, 4).join(', ')}
                                      </p>
                                    </td>
                                    <td className="inline-block md:table-cell pr-4 md:py-3 md:px-4 md:text-right font-mono text-xs tabular-nums">
                                      <span
                                        className={`font-semibold ${
                                          app.aiScore >= 75
                                            ? 'text-blue-700 font-bold'
                                            : app.aiScore >= 50
                                              ? 'text-zinc-700'
                                              : 'text-zinc-500'
                                        }`}
                                      >
                                        <span className="md:hidden font-sans font-normal text-zinc-500 mr-1">Match:</span>
                                        {app.aiScore > 0 ? `${app.aiScore}%` : 'Pending'}
                                      </span>
                                    </td>
                                    <td className="inline-block md:table-cell md:py-3 md:px-4 whitespace-nowrap text-xs font-medium">
                                      <span
                                        className={`capitalize ${
                                          app.status === 'shortlisted' ? 'text-blue-700 font-semibold' : 'text-zinc-600'
                                        }`}
                                      >
                                        {app.status.replace('_', ' ')}
                                      </span>
                                    </td>
                                    <td className="block md:table-cell pt-2.5 border-t border-zinc-100 md:border-0 md:pt-3 md:py-3 md:px-4 md:text-right md:whitespace-nowrap">
                                      <div className="flex flex-wrap md:inline-flex items-center gap-x-3 gap-y-2 md:gap-2.5 text-xs text-zinc-500">
                                        <button
                                          type="button"
                                          onClick={() => setInspectedApp(app)}
                                          className="group-hover:text-zinc-950 hover:underline transition-colors"
                                        >
                                          Inspect CV
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleUpdateAppStatus(
                                              app,
                                              app.status === 'shortlisted' ? 'submitted' : 'shortlisted'
                                            )
                                          }
                                          className="text-zinc-900 hover:underline"
                                        >
                                          {app.status === 'shortlisted' ? 'Unshortlist' : 'Shortlist'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={
                                            creatingInterviewFor === app.id ||
                                            !canCreateMockInterviews(selectedJob.status)
                                          }
                                          onClick={() => void handleCreateMockInterview(app)}
                                          className="font-medium text-zinc-950 hover:underline disabled:opacity-40"
                                        >
                                          {creatingInterviewFor === app.id ? 'Moving...' : 'Send Mock →'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleUpdateAppStatus(app, 'rejected')}
                                          className="text-zinc-500 hover:text-zinc-950 hover:underline"
                                        >
                                          Reject
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB 4: MOCK INTERVIEWS & PROCTORING SECURITY REPORTS (Active Mock Queue Only) */}
              {activeTab === 'interviews' && (
                <div className="space-y-6">
                  {selectedJob && (() => {
                    const bp = selectedJob.interviewBlueprint;
                    const isLocked =
                      Boolean(bp?.locked) ||
                      jobInterviews.length > 0 ||
                      !['draft', 'published', 'screening'].includes(selectedJob.status);
                    const canEditBlueprint =
                      !isLocked && ['draft', 'published', 'screening'].includes(selectedJob.status);
                    return (
                      <div className="saas-surface rounded-xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <h2 className="font-display text-sm font-bold text-zinc-950">
                                Core Technical Blueprint
                              </h2>
                              <span className="font-mono text-xs text-zinc-500">
                                1 unscored warm-up + {bp?.questions?.length || 5} locked core
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              {isLocked
                                ? `Locked for fairness — every applicant answers the exact same ${bp?.questions?.length || 5} core technical & role questions.`
                                : `Preview or regenerate the ${bp?.questions?.length || 5} shared core questions before issuing your first mock interview link.`}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isLocked ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 border border-zinc-200/80 rounded-lg px-3 py-1.5">
                                <Lock className="w-3.5 h-3.5 text-zinc-600" />
                                <span>Locked for Fairness</span>
                              </span>
                            ) : (
                              <>
                                {!bp?.questions?.length ? (
                                  <button
                                    type="button"
                                    disabled={blueprintBusy || !canEditBlueprint}
                                    onClick={() => void handleGenerateOrRegenerateBlueprint(false)}
                                    className="saas-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
                                  >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>{blueprintBusy ? 'Generating...' : 'Preview 6 Core Questions'}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={blueprintBusy || !canEditBlueprint}
                                    onClick={() => void handleGenerateOrRegenerateBlueprint(true)}
                                    className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    <span>{blueprintBusy ? 'Regenerating...' : 'Regenerate Core'}</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                        {bp?.questions && bp.questions.length > 0 && (
                          <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-3 bg-zinc-50/50">
                            {bp.questions.map((q, idx) => (
                              <div
                                key={q.id || idx}
                                className="rounded-xl bg-white border border-zinc-200/80 p-3.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs font-mono text-zinc-500">
                                  <span>
                                    Core {idx + 1} · {q.category}
                                  </span>
                                  <span>{q.timeLimitSec}s</span>
                                </div>
                                {q.targetSkillOrResp && (
                                  <p className="text-xs font-medium text-zinc-700">
                                    Target: {q.targetSkillOrResp}
                                  </p>
                                )}
                                <p className="text-xs font-medium text-zinc-950 leading-relaxed">
                                  {q.question}
                                </p>
                                <p className="text-xs text-zinc-500 leading-relaxed">
                                  <span className="font-medium text-zinc-700">Rubric:</span> {q.rubric}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <h2 className="font-display text-sm font-bold text-zinc-950">
                          Proctored Mock Assessments
                        </h2>
                        <span className="font-mono text-xs text-zinc-500 tabular-nums shrink-0">
                          {activeJobInterviews.length} active
                        </span>
                        {movedToMailerCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('mailer')}
                            className="text-xs font-medium text-zinc-900 hover:underline whitespace-nowrap"
                          >
                            {movedToMailerCount} moved to Finalist Invitations →
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeJobInterviews.some((i) => i.status === 'submitted') && (
                          <button
                            type="button"
                            disabled={bulkEvaluatingMocks}
                            onClick={() => void handleBulkEvaluateSubmittedInterviews()}
                            className="saas-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {bulkEvaluatingMocks
                                ? batchProgressText || 'Grading Submitted...'
                                : `Grade All Submitted (${activeJobInterviews.filter((i) => i.status === 'submitted').length})`}
                            </span>
                          </button>
                        )}
                        {failedEvaluationIds.some((id) =>
                          activeJobInterviews.some((i) => i.id === id && i.status === 'submitted')
                        ) && (
                          <button
                            type="button"
                            disabled={bulkEvaluatingMocks}
                            onClick={() => void handleBulkEvaluateSubmittedInterviews(failedEvaluationIds)}
                            className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                          >
                            Retry Failed (
                            {
                              failedEvaluationIds.filter((id) =>
                                activeJobInterviews.some((i) => i.id === id && i.status === 'submitted')
                              ).length
                            }
                            )
                          </button>
                        )}
                        {evaluatedMockSessions.length > 0 && (
                          <button
                            type="button"
                            disabled={bulkEvaluatingMocks}
                            onClick={() => void handleBulkAdvanceEvaluatedToMailer()}
                            className="saas-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
                          >
                            <span>Advance Evaluated to Finalists ({evaluatedMockSessions.length})</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {pendingMockInviteSessions.length > 0 && (
                          <button
                            type="button"
                            disabled={bulkResendingMockEmails}
                            onClick={() => void handleSendAllPendingMockInvites()}
                            className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>
                              {bulkResendingMockEmails
                                ? 'Sending Invite Emails...'
                                : `Email Pending Invites (${pendingMockInviteSessions.length})`}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {activeJobInterviews.length === 0 ? (
                      <div className="p-12 text-center space-y-2">
                        <p className="text-sm font-semibold text-zinc-900">
                          {jobInterviews.length === 0 ? t('noMocksYet') : 'All mock assessments have been processed'}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {jobInterviews.length === 0
                            ? t('noMocksHint')
                            : `${movedToMailerCount} candidate(s) moved to Finalist Invitations.`}
                        </p>
                        <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                          {jobInterviews.length === 0 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('candidates')}
                              className="saas-btn-primary px-4 py-2 text-xs"
                            >
                              Go to Applicants &amp; AI Rank →
                            </button>
                          )}
                          {movedToMailerCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('mailer')}
                              className="saas-btn-primary px-4 py-2 text-xs"
                            >
                              Continue to Finalist Invitations ({movedToMailerCount}) →
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="md:overflow-x-auto">
                        <table className="block md:table w-full text-left border-collapse">
                          <thead className="hidden md:table-header-group">
                            <tr className="border-b border-zinc-200/80 bg-zinc-50/60 text-xs font-medium text-zinc-500">
                              <th className="py-2.5 px-5">Candidate & Role</th>
                              <th className="py-2.5 px-4">Exam Status</th>
                              <th className="py-2.5 px-4 text-right">Score / Integrity</th>
                              <th className="py-2.5 px-4">Proctoring Signals</th>
                              <th className="py-2.5 px-5 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="block md:table-row-group divide-y divide-zinc-200/70 text-sm">
                            {activeJobInterviews.map((item) => (
                              <tr key={item.id} className="block md:table-row p-4 md:p-0 space-y-2 md:space-y-0 group hover:bg-slate-50/80 transition-colors">
                                <td className="block md:table-cell md:py-3.5 md:px-5">
                                  <p className="font-semibold text-zinc-950 text-[13px]">{item.candidateFirstName}</p>
                                  <p className="text-xs text-zinc-500">{item.jobTitle}</p>
                                  <p className="text-xs font-mono text-zinc-500 mt-0.5 truncate max-w-[220px]">
                                    /interview/{item.id}
                                  </p>
                                </td>
                                <td className="inline-block md:table-cell pr-4 md:py-3.5 md:px-4 whitespace-nowrap text-xs font-medium">
                                  <span
                                    className={`capitalize ${
                                      item.status === 'evaluated'
                                        ? 'text-blue-700 font-semibold'
                                        : item.status === 'submitted'
                                          ? 'text-zinc-800 font-semibold'
                                          : 'text-zinc-600'
                                    }`}
                                  >
                                    {item.status.replace('_', ' ')}
                                  </span>
                                </td>
                                <td className="inline-block md:table-cell md:py-3.5 md:px-4 md:text-right font-mono text-xs tabular-nums">
                                  {item.aiReport ? (
                                    <div className="inline-flex flex-col md:items-end">
                                      <span className="font-semibold text-zinc-950">
                                        {item.aiReport.overallScore}% / {item.aiReport.integrityScore}%
                                      </span>
                                      {item.aiReport.fallbackUsed && (
                                        <span className="font-sans text-xs font-medium text-amber-800">
                                          {item.aiReport.scoringSource === 'ai_partial_fallback'
                                            ? 'Partial fallback'
                                            : 'Heuristic fallback'}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-zinc-500">Pending</span>
                                  )}
                                </td>
                                <td className="block md:table-cell md:py-3.5 md:px-4 text-xs text-zinc-500 font-mono tabular-nums">
                                  Tabs: {item.securityTelemetry?.tabSwitches || 0} · Paste:{' '}
                                  {item.securityTelemetry?.pasteAttempts || 0} · Exits:{' '}
                                  {item.securityTelemetry?.fullscreenExits || 0} · Reloads:{' '}
                                  {item.securityTelemetry?.pageReloads || 0}
                                </td>
                                <td className="block md:table-cell pt-2.5 border-t border-zinc-100 md:border-0 md:pt-3.5 md:py-3.5 md:px-5 md:text-right md:whitespace-nowrap">
                                  <div className="flex flex-wrap md:inline-flex items-center gap-x-3 gap-y-2 md:gap-2.5 text-xs text-zinc-500">
                                    {(item.status === 'pending' || item.status === 'in_progress') && (
                                      <>
                                        {applicationById.get(item.applicationId)?.email && (
                                          <button
                                            type="button"
                                            disabled={resendingMockEmailId === item.id}
                                            onClick={() => void handleSendExistingMockInvite(item)}
                                            className="inline-flex items-center gap-1 font-medium text-zinc-800 hover:text-zinc-950 disabled:opacity-50 transition-colors"
                                          >
                                            <Mail className="w-3 h-3" />
                                            <span>{resendingMockEmailId === item.id ? 'Sending...' : 'Send Email'}</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => void copyToClipboard(getInterviewUrl(item.id), `int-${item.id}`)}
                                          className="hover:text-zinc-950 transition-colors"
                                        >
                                          {copiedId === `int-${item.id}` ? 'Copied Link' : 'Copy URL'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => onNavigate(`/interview/${item.id}`)}
                                          className="hover:text-zinc-950 hover:underline transition-colors"
                                        >
                                          Open Exam
                                        </button>
                                        {confirmResetInterviewId === item.id ? (
                                          <span className="inline-flex items-center gap-1">
                                            <button
                                              type="button"
                                              disabled={busyResetInterviewId === item.id}
                                              onClick={() => void handleResetInterview(item)}
                                              className="font-semibold text-zinc-950 underline"
                                            >
                                              Confirm Reset?
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmResetInterviewId('')}
                                              className="text-zinc-500"
                                            >
                                              Cancel
                                            </button>
                                          </span>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmResetInterviewId(item.id)}
                                            className="text-zinc-600 hover:text-zinc-950 hover:underline"
                                          >
                                            Reset
                                          </button>
                                        )}
                                      </>
                                    )}

                                    {item.status === 'submitted' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => setPreviewInterviewQuestions(item)}
                                          className="inline-flex items-center gap-1 hover:text-zinc-950 transition-colors"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>Questions</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={evaluatingInterviewId === item.id}
                                          onClick={() => void handleEvaluateInterview(item)}
                                          className="saas-btn-primary px-2.5 py-1 text-xs"
                                        >
                                          {evaluatingInterviewId === item.id ? 'Grading...' : 'Grade Exam'}
                                        </button>
                                      </>
                                    )}

                                    {item.status === 'evaluated' && (
                                      <>
                                        {item.aiReport && (
                                          <button
                                            type="button"
                                            onClick={() => setSelectedInterviewReport(item)}
                                            className="font-medium text-zinc-900 hover:text-zinc-950 hover:underline"
                                          >
                                            View Report
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          disabled={evaluatingInterviewId === item.id}
                                          onClick={() => void handleAdvanceSessionToMailer(item)}
                                          className="saas-btn-primary px-2.5 py-1 text-xs"
                                        >
                                          {evaluatingInterviewId === item.id ? 'Moving...' : 'Advance to Finalists →'}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={evaluatingInterviewId === item.id}
                                          onClick={() => void handleRejectFromMock(item)}
                                          className="text-zinc-500 hover:text-zinc-950 hover:underline disabled:opacity-50"
                                        >
                                          Reject
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Mock Interview Email Invite Previews */}
                  {renderDispatchResults(
                    mockInviteResults,
                    'mock-mail',
                    `Mock Exam Invite Dispatch (${mockInviteResults.length})`,
                    'card'
                  )}
                </div>
              )}

              {/* TAB 5: TOP-N MAIN INTERVIEW MAILER */}
              {activeTab === 'mailer' && (
                <div className="space-y-5">
                  {selectedJob && !canSendFinalInterviewEmails(selectedJob.status) && (
                    <div className="rounded-xl border border-zinc-950/15 bg-zinc-100 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-900">
                      <div className="flex items-start gap-2.5">
                        <Lock className="w-4 h-4 text-zinc-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">
                            Stage Locked — Current Stage: {getJobStageMeta(selectedJob.status).label}
                          </p>
                          <p className="text-zinc-600 mt-0.5">
                            {selectedJob.status === 'purged'
                              ? 'This hiring cycle has been archived and cleared from the dashboard.'
                              : 'Follow the step-by-step workflow: close application intake, complete AI Screening, and run Mock Assessments before sending Finalist Invitations.'}
                          </p>
                        </div>
                      </div>
                      {selectedJob.status !== 'purged' && (
                        <button
                          type="button"
                          onClick={() =>
                            setActiveTab(
                              selectedJob.status === 'draft'
                                ? 'jobs'
                                : selectedJob.status === 'mock_interview'
                                  ? 'interviews'
                                  : 'candidates'
                            )
                          }
                          className="saas-btn-primary px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
                        >
                          {selectedJob.status === 'draft'
                            ? 'Go to Job Studio'
                            : selectedJob.status === 'mock_interview'
                              ? 'Go to Mock Assessments'
                              : 'Go to Applicants & AI Rank'}
                        </button>
                      )}
                    </div>
                  )}

                  {selectedJob && selectedJob.status === 'completed' && (
                    <div className="rounded-xl border border-zinc-950/15 bg-white px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-zinc-950">
                      <div className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-zinc-950 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold">
                            Hiring Cycle Completed — {platformRetentionHours}h Cleanup Running
                          </p>
                          <p className="text-zinc-600 mt-0.5">
                            Compact history is saved. You can still send polite updates below during the {platformRetentionHours}-hour window before the job, CVs, and interviews clear from your dashboard.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('retention')}
                        className="px-3 py-1.5 text-xs font-medium text-zinc-900 bg-zinc-50 border border-zinc-950/15 rounded-lg hover:bg-zinc-100 whitespace-nowrap shrink-0"
                      >
                        View History
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <form
                    onSubmit={handleDispatchTopN}
                    className="lg:col-span-5 saas-surface rounded-xl p-6 space-y-4"
                  >
                    <div>
                      <h2 className="font-display text-base font-bold text-zinc-950">
                        Finalist Invitation Mailer
                      </h2>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        Dispatched candidates receive interview details and leave this queue.
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                        Finalists Count (max 50 per batch)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={50}
                          aria-label="Custom finalist count"
                          value={topN}
                          onChange={(e) => setTopN(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                          className="w-24 saas-input py-1.5 text-xs font-mono tabular-nums text-center"
                        />
                        <button
                          type="button"
                          disabled={finalReviewEligibleApps.length === 0}
                          onClick={() => {
                            setExcludedMailerIds([]);
                            setTopN(Math.min(50, Math.max(1, finalReviewEligibleApps.length)));
                          }}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors disabled:opacity-40 ${
                            finalReviewEligibleApps.length > 0 && topN >= Math.min(50, finalReviewEligibleApps.length)
                              ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-semibold'
                              : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                          }`}
                        >
                          Select All ({finalReviewEligibleApps.length})
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 mb-1">Interview Date</label>
                        <input
                          type="date"
                          required
                          value={interviewDate}
                          onChange={(e) => setInterviewDate(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-zinc-600 mb-1">Time</label>
                        <input
                          type="text"
                          required
                          value={interviewTime}
                          onChange={(e) => setInterviewTime(e.target.value)}
                          className="saas-input"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <span className="block text-xs font-medium text-zinc-600 mb-1.5">
                          Interview Format
                        </span>
                        <div className="grid grid-cols-2 gap-1 p-0.5 bg-zinc-100 rounded-lg border border-zinc-200/70 text-xs">
                          <button
                            type="button"
                            onClick={() => setFinalInterviewMode('online')}
                            className={`py-1.5 rounded-md font-medium transition-colors ${
                              finalInterviewMode === 'online'
                                ? 'bg-white text-zinc-950 shadow-2xs'
                                : 'text-zinc-600 hover:text-zinc-950'
                            }`}
                          >
                            Online
                          </button>
                          <button
                            type="button"
                            onClick={() => setFinalInterviewMode('on_location')}
                            className={`py-1.5 rounded-md font-medium transition-colors ${
                              finalInterviewMode === 'on_location'
                                ? 'bg-white text-zinc-950 shadow-2xs'
                                : 'text-zinc-600 hover:text-zinc-950'
                            }`}
                          >
                            On-Location
                          </button>
                        </div>
                      </div>

                      {finalInterviewMode === 'on_location' ? (
                        <div className="space-y-2.5">
                          <div>
                            <label className="block text-xs font-medium text-zinc-600 mb-1">
                              Office Address
                            </label>
                            <input
                              type="text"
                              value={officeAddress}
                              onChange={(e) => setOfficeAddress(e.target.value)}
                              placeholder="House / Street, Floor, Suite, City"
                              className="saas-input"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-600 mb-1">
                              Google Maps Link / Landmark (optional)
                            </label>
                            <input
                              type="text"
                              value={mapsLink}
                              onChange={(e) => setMapsLink(e.target.value)}
                              placeholder="https://maps.google.com/..."
                              className="saas-input"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-zinc-600 mb-1">
                              Arrival Instructions / What to Bring (optional)
                            </label>
                            <textarea
                              rows={2}
                              value={arrivalInstructions}
                              onChange={(e) => setArrivalInstructions(e.target.value)}
                              placeholder="Ask for HR reception on 4th floor; bring NID/photo ID..."
                              className="saas-input"
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-medium text-zinc-600 mb-1">
                            Meeting Link or Venue
                          </label>
                          <input
                            type="text"
                            value={meetingLink}
                            onChange={(e) => setMeetingLink(e.target.value)}
                            placeholder="https://meet.google.com/... or office address"
                            className="saas-input"
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-600 mb-1">
                        Additional Instructions
                      </label>
                      <textarea
                        rows={3}
                        value={customMessage}
                        onChange={(e) => setCustomMessage(e.target.value)}
                        placeholder="Optional interview instructions..."
                        className="saas-input"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-zinc-600 bg-zinc-50 rounded-lg px-3 py-2.5 cursor-pointer leading-relaxed">
                      <input
                        type="checkbox"
                        checked={autoCompleteOnFinalInvite}
                        onChange={(e) => setAutoCompleteOnFinalInvite(e.target.checked)}
                        className="mt-0.5 rounded border-zinc-300 accent-zinc-950"
                      />
                      <span>
                        Also close hiring cycle immediately after invite dispatch (skip Polite Notices and start {platformRetentionHours}h privacy purge).
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={
                        dispatchingEmails ||
                        activeMailerRecipients.length === 0 ||
                        !selectedJob ||
                        !canSendFinalInterviewEmails(selectedJob.status)
                      }
                      className="w-full saas-btn-primary py-2.5 px-4 text-xs"
                    >
                      {dispatchingEmails
                        ? batchProgressText || 'Dispatching Invitations...'
                        : selectedJob && !canSendFinalInterviewEmails(selectedJob.status)
                          ? 'Complete Mock Assessments First'
                          : `${t('sendTopNBtn')} (${activeMailerRecipients.length})`}
                    </button>
                  </form>

                  <div className="lg:col-span-7 space-y-6">
                    {/* Selected Finalists Preview with Ranking Mode & Manual Include/Exclude Toggles */}
                    <div className="saas-surface rounded-xl overflow-hidden">
                      <div className="px-5 py-3.5 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-display text-sm font-bold text-zinc-950">
                          {t('autoSelectedTop')} ({activeMailerRecipients.length}/{rankedForMailer.length})
                        </h3>
                        <div className="flex items-center gap-2">
                          <div className="flex items-center p-0.5 bg-zinc-100 rounded-md text-xs">
                            {(
                              [
                                ['combined', 'Combined'],
                                ['mock', 'Exam Score'],
                                ['cv', 'CV Match'],
                              ] as const
                            ).map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setMailerSortBy(mode)}
                                className={`px-2 py-0.5 rounded font-medium transition-colors ${
                                  mailerSortBy === mode ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-600'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          <span className="text-xs text-zinc-500 hidden sm:inline">Uncheck to skip</span>
                        </div>
                      </div>
                      {rankedForMailer.length === 0 ? (
                        <div className="p-8 text-center space-y-2.5 text-xs text-zinc-500">
                          <p>
                            {evaluatedMockSessions.length > 0
                              ? `${evaluatedMockSessions.length} graded candidate(s) are waiting in Mock Assessments.`
                              : 'No candidates waiting in Finalist Invitations right now.'}
                          </p>
                          {evaluatedMockSessions.length > 0 && (
                            <button
                              type="button"
                              disabled={bulkEvaluatingMocks}
                              onClick={() => void handleBulkAdvanceEvaluatedToMailer()}
                              className="saas-btn-primary px-3.5 py-2 text-xs"
                            >
                              Pull Evaluated Candidates from Mock Assessments ({evaluatedMockSessions.length})
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="divide-y divide-zinc-200/70">
                          {rankedForMailer.map((cand, idx) => {
                            const included = !excludedMailerIds.includes(cand.id);
                            const combinedScore =
                              cand.mockScore > 0
                                ? Math.round(cand.aiScore * 0.4 + cand.mockScore * 0.6)
                                : cand.aiScore;
                            return (
                              <label
                                key={cand.id}
                                className={`px-5 py-3 flex items-center justify-between gap-4 text-sm cursor-pointer hover:bg-zinc-50/70 ${
                                  included ? '' : 'opacity-50'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={included}
                                    onChange={() => toggleMailerCandidate(cand.id)}
                                    className="rounded border-zinc-300 accent-zinc-950"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-zinc-950 text-[13px] truncate">
                                      <span className="font-mono text-xs text-zinc-500 mr-2 tabular-nums">
                                        #{idx + 1}
                                      </span>
                                      {cand.fullName}
                                      {cand.manualOverride === 'promoted' && (
                                        <span className="ml-2 text-xs font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                          Promoted
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-xs text-zinc-500 truncate">{cand.email}</p>
                                  </div>
                                </div>
                                <div className="text-right font-mono text-xs tabular-nums text-zinc-600 shrink-0">
                                  <span className="font-semibold text-zinc-950">{combinedScore}%</span>
                                  {' · '}CV {cand.aiScore}%
                                  {cand.mockScore > 0 ? ` · Exam ${cand.mockScore}%` : ''}
                                  {cand.integrityScore > 0 ? ` · Int ${cand.integrityScore}%` : ''}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Dispatch Output */}
                    {renderDispatchResults(lastDispatchResults, 'top-mail', 'Latest Dispatch Batch', 'card')}

                    {/* Post-Mock Not-Selected Polite Notice Mailer */}
                    <div className="saas-surface rounded-xl p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="font-display text-sm font-bold text-zinc-950">
                            Not Selected (Polite Update) ({activeNotSelectedRecipients.length})
                          </h3>
                          <p className="text-xs text-zinc-500 mt-0.5">
                            Remaining candidates outside finalist selection — cleared after notice dispatch.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={
                            feedbackDispatching ||
                            activeNotSelectedRecipients.length === 0 ||
                            !selectedJob ||
                            !canSendFinalInterviewEmails(selectedJob.status)
                          }
                          onClick={() => void handleDispatchFeedback()}
                          className="saas-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
                        >
                          {feedbackDispatching
                            ? batchProgressText || 'Sending Notice...'
                            : `Send Polite Notice (${activeNotSelectedRecipients.length})`}
                        </button>
                      </div>

                      {nonSelectedForFeedback.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-2">
                          No remaining un-notified candidates outside the finalist list.
                        </p>
                      ) : (
                        <>
                          <input
                            type="text"
                            value={feedbackCustomMessage}
                            onChange={(e) => setFeedbackCustomMessage(e.target.value)}
                            placeholder="Optional short note to append to the polite template..."
                            className="saas-input text-xs"
                          />
                          <div className="divide-y divide-zinc-200/70 border-t border-b border-zinc-200/80 max-h-48 overflow-y-auto">
                            {nonSelectedForFeedback.map((cand) => {
                              const included = !excludedNotSelectedIds.includes(cand.id);
                              return (
                                <label
                                  key={cand.id}
                                  className={`px-2 py-2.5 flex items-center justify-between gap-3 text-xs cursor-pointer hover:bg-zinc-50/70 ${
                                    included ? '' : 'opacity-50'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={included}
                                      onChange={() => toggleNotSelectedCandidate(cand.id)}
                                      className="rounded border-zinc-300 accent-zinc-950"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-zinc-900 truncate">{cand.fullName}</p>
                                      <p className="text-zinc-500 truncate">{cand.email}</p>
                                    </div>
                                  </div>
                                  <span className="font-mono text-zinc-500 shrink-0 tabular-nums">
                                    CV {cand.aiScore}%{cand.mockScore > 0 ? ` · Mock ${cand.mockScore}%` : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </>
                      )}

                      {renderDispatchResults(feedbackResults, 'fb-mail', 'Polite Notice Batch', 'inline')}
                    </div>

                    {/* Saved Reusable Email Templates (3) — Collapsible */}
                    {savedTemplates.length > 0 && (
                      <div className="saas-surface rounded-xl p-5 space-y-4">
                        <button
                          type="button"
                          onClick={() => setShowTemplatesPreview((prev) => !prev)}
                          className="w-full flex items-center justify-between gap-3 text-left"
                        >
                          <div>
                            <h3 className="font-display text-sm font-bold text-zinc-950">
                              Saved Reusable Email Templates (3)
                            </h3>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              Standardized templates reused automatically every time you email candidates.
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-950 shrink-0">
                            <span>{showTemplatesPreview ? 'Hide Templates' : 'View Templates'}</span>
                            {showTemplatesPreview ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </span>
                        </button>

                        {showTemplatesPreview && (
                          <>
                            <div className="flex flex-wrap gap-1.5 border-b border-zinc-200/80 pb-3 pt-1">
                              {savedTemplates.map((tpl) => {
                                const active = activeTemplateTab === tpl.id;
                                return (
                                  <button
                                    key={tpl.id}
                                    type="button"
                                    onClick={() => setActiveTemplateTab(tpl.id)}
                                    className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                                      active
                                        ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-semibold'
                                        : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
                                    }`}
                                  >
                                    {tpl.title}
                                  </button>
                                );
                              })}
                            </div>

                            {(() => {
                              const currentTpl =
                                savedTemplates.find((tpl) => tpl.id === activeTemplateTab) || savedTemplates[0];
                              if (!currentTpl) return null;
                              return (
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                                    <div className="min-w-0">
                                      <p className="text-zinc-500">{currentTpl.audience}</p>
                                      <p className="mt-1 font-medium text-zinc-900">
                                        Subject: <span className="font-normal text-zinc-700">{currentTpl.subject}</span>
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void copyToClipboard(
                                          `Subject: ${currentTpl.subject}\n\n${currentTpl.bodyPreview}`,
                                          `tpl-copy-${currentTpl.id}`
                                        )
                                      }
                                      className="saas-btn-secondary px-2.5 py-1 text-xs shrink-0"
                                    >
                                      {copiedId === `tpl-copy-${currentTpl.id}` ? (
                                        <>
                                          <Check className="w-3 h-3 text-zinc-950" />
                                          <span>Copied</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" />
                                          <span>Copy Template</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                  <pre className="p-4 rounded-xl bg-zinc-50 text-xs text-zinc-700 font-sans whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
                                    {currentTpl.bodyPreview}
                                  </pre>
                                </div>
                              );
                            })()}
                          </>
                        )}
                      </div>
                    )}

                    {/* Audit History */}
                    {dispatches.length > 0 && (
                      <div className="saas-surface rounded-xl p-5">
                        <h3 className="font-display text-sm font-bold text-zinc-950 mb-3">
                          Email Dispatch Audit Log
                        </h3>
                        <div className="divide-y divide-zinc-200/70 text-xs">
                          {dispatches.slice(0, 6).map((d) => (
                            <div key={d.id} className="py-2.5 flex items-center justify-between gap-4">
                              <div>
                                <p className="font-medium text-zinc-900">{d.jobTitle}</p>
                                <p className="text-zinc-500">
                                  Top {d.topN} · {d.interviewDate} at {d.interviewTime}
                                </p>
                              </div>
                              <span className="font-mono text-zinc-600 tabular-nums">
                                {d.recipientCount} invited
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {/* Outbound Email Preferences (Scoped inside Finalist Invitations) */}
                    <div className="saas-surface rounded-xl p-5 space-y-4">
                      <div>
                        <h3 className="font-display text-sm font-bold text-zinc-950">
                          Outbound Email Preferences
                        </h3>
                        <p className="mt-0.5 text-xs text-zinc-500">
                          Applied to candidate assessment invites, finalist invitations, and status updates.
                        </p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                            HR Reply-To Email (Candidate Replies)
                          </label>
                          <input
                            type="email"
                            maxLength={140}
                            value={hrReplyToInput}
                            onChange={(e) => setHrReplyToInput(e.target.value)}
                            placeholder="hr@yourcompany.com"
                            className="saas-input"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-zinc-600 mb-1.5">
                            Default Email Signature
                          </label>
                          <textarea
                            rows={2}
                            maxLength={300}
                            value={emailSignatureInput}
                            onChange={(e) => setEmailSignatureInput(e.target.value)}
                            placeholder="e.g. Talent Team · Hiring Desk"
                            className="saas-input text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingHrEmailSettings}
                          onClick={() => void handleSaveHrEmailSettings()}
                          className="saas-btn-primary px-4 py-2 text-xs whitespace-nowrap"
                        >
                          {savingHrEmailSettings ? 'Saving...' : 'Save Mail Preferences'}
                        </button>
                      </div>
                    </div>
                  </div>
                  </div>
                </div>
              )}

              {/* TAB 6: 24-HOUR AUTO-PURGE & COMPACT HIRING HISTORY */}
              {activeTab === 'retention' && (
                <div className="space-y-6">
                  <div className="saas-surface rounded-xl p-6">
                    <h2 className="font-display text-base font-bold text-zinc-950">
                      {t('retentionHeading')}
                    </h2>
                    <p className="mt-1 text-xs text-zinc-500">
                      {t('retentionSub')}
                    </p>

                    <div className="mt-6 divide-y divide-zinc-200/70 border-t border-zinc-200/80">
                      {jobs.filter((j) => isJobPipelineActive(j.status) || j.status === 'completed').length === 0 ? (
                        <p className="py-6 text-xs text-zinc-500">
                          No active or scheduled-purge roles right now.
                        </p>
                      ) : (
                        jobs
                          .filter((j) => isJobPipelineActive(j.status) || j.status === 'completed')
                          .map((job) => {
                            const purgeMs = job.purgeAfterAt?.toMillis?.() || 0;
                            const stageMeta = getJobStageMeta(job.status);
                            return (
                              <div
                                key={job.id}
                                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                              >
                                <div>
                                  <p className="font-semibold text-zinc-950 text-sm">{job.title}</p>
                                  <p className="text-xs text-zinc-500 mt-0.5">
                                    {isJobPipelineActive(job.status) ? (
                                      <span className={`font-medium ${stageMeta.toneClass}`}>
                                        Stage: {stageMeta.label}
                                      </span>
                                    ) : (
                                      <PurgeCountdownBadge targetMs={purgeMs} />
                                    )}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  {isJobPipelineActive(job.status) ? (
                                    <button
                                      type="button"
                                      disabled={retentionBusyJobId === job.id}
                                      onClick={() => void handleCompleteHiringProcess(job)}
                                      className="saas-btn-primary px-4 py-2 text-xs whitespace-nowrap"
                                    >
                                      {retentionBusyJobId === job.id
                                        ? 'Closing...'
                                        : t('completeHiring')}
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={retentionBusyJobId === job.id}
                                      onClick={() => void executePurgeForJob(job)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-950 bg-zinc-100 border border-zinc-300 rounded-lg hover:bg-zinc-200 disabled:opacity-50 whitespace-nowrap"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>
                                        {retentionBusyJobId === job.id ? 'Clearing...' : t('purgeNow')}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                      )}
                    </div>
                  </div>

                  {/* Compact Permanent History Archive */}
                  <div className="saas-surface rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-zinc-200/80 flex items-center justify-between">
                      <h3 className="font-display text-sm font-bold text-zinc-950">
                        {t('permanentHistory')}
                      </h3>
                      <span className="font-mono text-xs text-zinc-500 tabular-nums">
                        {histories.length} archived
                      </span>
                    </div>
                    {histories.length === 0 ? (
                      <div className="p-8 text-center text-xs text-zinc-500">
                        Completed hiring summaries will appear here once you close a role.
                      </div>
                    ) : (
                      <div className="md:overflow-x-auto">
                        <table className="block md:table w-full text-left border-collapse">
                          <thead className="hidden md:table-header-group">
                            <tr className="border-b border-zinc-200/80 bg-zinc-50/60 text-xs font-medium text-zinc-500">
                              <th className="py-2.5 px-5">Role</th>
                              <th className="py-2.5 px-4 text-right">CVs / Shortlisted / Invited</th>
                              <th className="py-2.5 px-4">Invited Finalists</th>
                              <th className="py-2.5 px-5 text-right">Data Status</th>
                            </tr>
                          </thead>
                          <tbody className="block md:table-row-group divide-y divide-zinc-200/70 text-xs">
                            {histories.map((h) => (
                              <tr key={h.id} className="block md:table-row p-4 md:p-0 space-y-2 md:space-y-0 hover:bg-slate-50/80 transition-colors">
                                <td className="block md:table-cell md:py-3.5 md:px-5">
                                  <p className="font-semibold text-zinc-950 text-[13px]">{h.jobTitle}</p>
                                  <p className="text-zinc-500">{h.department}</p>
                                </td>
                                <td className="block md:table-cell md:py-3.5 md:px-4 md:text-right font-mono tabular-nums text-zinc-700">
                                  <span className="md:hidden font-sans text-zinc-500 mr-1.5">Funnel:</span>
                                  {h.totalApplicants} / {h.shortlistedCount} / {h.invitedTopCount}
                                </td>
                                <td className="block md:table-cell md:py-3.5 md:px-4 text-zinc-600">
                                  {h.invitedCandidateNames.length > 0
                                    ? h.invitedCandidateNames.join(', ')
                                    : 'No finalist invites recorded'}
                                </td>
                                <td className="block md:table-cell md:py-3.5 md:px-5 md:text-right whitespace-nowrap">
                                  <span
                                    className={`font-medium ${
                                      h.retentionStatus === 'purged' ? 'text-emerald-700 font-semibold' : 'text-blue-700'
                                    }`}
                                  >
                                    {h.retentionStatus === 'purged'
                                      ? 'Dashboard Cleared (Summary Kept)'
                                      : `${h.retentionHours || platformRetentionHours}h Timer Running`}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'profile' && (
                <CompanyProfileStudio
                  userUid={user.uid}
                  userEmail={user.email || profile?.email || ''}
                  userProfile={profile}
                  companyDoc={companyDoc}
                  onProfileSync={(updated) => {
                    if (profile) {
                      onProfileUpdate({ ...profile, ...updated });
                    }
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* SLIDE-OVER INSPECTOR DRAWER: CANDIDATE CV DOSSIER */}
      {inspectedApp && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
            onClick={() => setInspectedApp(null)}
          />
          <aside className="relative z-10 w-full max-w-xl bg-white h-full border-l border-zinc-200/80 shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-200/80 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-500">
                  Candidate CV Dossier
                </p>
                <h3 className="font-display text-lg font-bold text-zinc-950 truncate mt-0.5">
                  {inspectedApp.fullName}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 mt-0.5">
                  <span>{inspectedApp.email}</span>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(inspectedApp.email, `email-${inspectedApp.id}`)}
                    className="inline-flex items-center gap-1 text-zinc-600 hover:text-zinc-950 underline"
                  >
                    {copiedId === `email-${inspectedApp.id}` ? 'Copied' : 'Copy Email'}
                  </button>
                  <span>·</span>
                  <span>
                    {inspectedApp.phone || 'No phone'} · {inspectedApp.yearsExperience} yrs ·{' '}
                    {inspectedApp.education || 'Education N/A'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedApp(null)}
                className="p-1.5 text-zinc-500 hover:text-zinc-950 rounded-md"
                aria-label="Close CV inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {inspectedApp.aiScore > 0 && (
                <div className="saas-grid-frame rounded-xl overflow-hidden grid grid-cols-3 gap-px">
                  <div className="bg-zinc-50 p-4">
                    <p className="text-xs text-zinc-500">Overall AI Match</p>
                    <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums mt-1">
                      {inspectedApp.aiScore}%
                    </p>
                  </div>
                  <div className="bg-zinc-50 p-4">
                    <p className="text-xs text-zinc-500">Skills / Scope</p>
                    <p className="font-mono text-sm font-bold text-zinc-900 tabular-nums mt-1.5">
                      {inspectedApp.skillMatchScore}% · {inspectedApp.responsibilityMatchScore}%
                    </p>
                  </div>
                  <div className="bg-zinc-50 p-4">
                    <p className="text-xs text-zinc-500">Status</p>
                    <p className="text-xs font-semibold text-zinc-900 capitalize mt-1.5">
                      {inspectedApp.status.replace('_', ' ')}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-zinc-600 mb-1">Candidate Skills</p>
                <p className="text-xs font-mono text-zinc-800 leading-relaxed">
                  {inspectedApp.skills.length > 0 ? inspectedApp.skills.join(' · ') : 'No skills extracted'}
                </p>
              </div>

              {inspectedApp.candidateProfile && (
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4 space-y-3 text-xs">
                  <p className="font-semibold text-zinc-900">Structured Candidate Profile</p>
                  {(inspectedApp.candidateProfile.githubUrl ||
                    inspectedApp.candidateProfile.portfolioUrl ||
                    (inspectedApp.candidateProfile.otherLinks || []).length > 0) && (
                    <div className="flex flex-wrap items-center gap-3">
                      {inspectedApp.candidateProfile.githubUrl && /^https?:\/\//i.test(inspectedApp.candidateProfile.githubUrl) && (
                        <a
                          href={inspectedApp.candidateProfile.githubUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-zinc-900 underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>GitHub</span>
                        </a>
                      )}
                      {inspectedApp.candidateProfile.portfolioUrl && /^https?:\/\//i.test(inspectedApp.candidateProfile.portfolioUrl) && (
                        <a
                          href={inspectedApp.candidateProfile.portfolioUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-zinc-900 underline"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Portfolio</span>
                        </a>
                      )}
                      {(inspectedApp.candidateProfile.otherLinks || [])
                        .filter((url) => /^https?:\/\//i.test(url))
                        .slice(0, 5)
                        .map((url, idx) => (
                          <a
                            key={`${url}-${idx}`}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-zinc-700 underline truncate max-w-[200px]"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{url.replace(/^https?:\/\//i, '')}</span>
                          </a>
                        ))}
                    </div>
                  )}
                  {(inspectedApp.candidateProfile.workExperience || []).length > 0 && (
                    <div>
                      <p className="font-medium text-zinc-600 mb-1">Work Experience</p>
                      <ul className="list-disc pl-4 space-y-1 text-zinc-800 leading-relaxed">
                        {inspectedApp.candidateProfile.workExperience!.slice(0, 8).map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(inspectedApp.candidateProfile.projects || []).length > 0 && (
                    <div>
                      <p className="font-medium text-zinc-600 mb-1">Projects</p>
                      <ul className="list-disc pl-4 space-y-1 text-zinc-800 leading-relaxed">
                        {inspectedApp.candidateProfile.projects!.slice(0, 8).map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(inspectedApp.candidateProfile.certifications || []).length > 0 && (
                    <div>
                      <p className="font-medium text-zinc-600 mb-1">Certifications</p>
                      <ul className="list-disc pl-4 space-y-1 text-zinc-800 leading-relaxed">
                        {inspectedApp.candidateProfile.certifications!.slice(0, 8).map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {inspectedApp.customResponses && inspectedApp.customResponses.length > 0 && (
                <div className="rounded-xl border border-zinc-200/80 bg-white p-4 space-y-2.5 text-xs">
                  <p className="font-semibold text-zinc-900">Application Form Responses</p>
                  <div className="divide-y divide-zinc-200/70">
                    {inspectedApp.customResponses.map((resp, idx) => (
                      <div key={`${resp.fieldId}-${idx}`} className="py-2 first:pt-0 last:pb-0">
                        <p className="text-xs font-medium text-zinc-500">{resp.label}</p>
                        {resp.type === 'url' && /^https?:\/\//i.test(resp.value) ? (
                          <a
                            href={resp.value}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-zinc-900 font-medium underline mt-0.5 break-all"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span>{resp.value}</span>
                          </a>
                        ) : (
                          <p className="text-zinc-800 mt-0.5 whitespace-pre-wrap break-words">
                            {resp.value || '—'}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {inspectedApp.aiScore > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <p className="font-medium text-zinc-600 mb-1">Matched Skills</p>
                    <p className="text-zinc-950 font-medium leading-relaxed">
                      {inspectedApp.matchedSkills.join(', ') || 'None detected'}
                    </p>
                  </div>
                  <div>
                    <p className="font-medium text-zinc-600 mb-1">Missing Skills</p>
                    <p className="text-zinc-600 leading-relaxed">
                      {inspectedApp.missingSkills.join(', ') || 'None missing'}
                    </p>
                  </div>
                </div>
              )}

              {inspectedApp.aiReasoning && (
                <div>
                  <p className="text-xs font-medium text-zinc-600 mb-1">AI Screening Assessment</p>
                  <p className="text-[13px] text-zinc-700 leading-relaxed">{inspectedApp.aiReasoning}</p>
                </div>
              )}

              <div className="rounded-xl p-4 bg-zinc-50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-zinc-900">
                    Private Reviewer Note & Ranking Override
                  </p>
                  <span className="text-xs text-zinc-500">Visible only to your team</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={inspectedNoteInput}
                  onChange={(e) => setInspectedNoteInput(e.target.value)}
                  placeholder="Add private screening comments, salary fit, or interview observations..."
                  className="saas-input text-xs bg-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={inspectedOverrideInput}
                    onChange={(e) =>
                      setInspectedOverrideInput(e.target.value as 'none' | 'promoted' | 'rejected')
                    }
                    className="saas-input w-auto py-1.5 text-xs bg-white"
                  >
                    <option value="none">Manual Override: None</option>
                    <option value="promoted">Manual Override: Promoted (Priority)</option>
                    <option value="rejected">Manual Override: Rejected</option>
                  </select>
                  <button
                    type="button"
                    disabled={savingReviewerEdits}
                    onClick={() =>
                      void handleSaveReviewerFeedback(
                        inspectedApp,
                        inspectedNoteInput,
                        inspectedOverrideInput
                      )
                    }
                    className="saas-btn-primary px-3.5 py-1.5 text-xs"
                  >
                    {savingReviewerEdits ? 'Saving...' : 'Save Note & Override'}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <p className="text-xs font-medium text-zinc-600">
                    Extracted CV Content ({inspectedApp.cvFileName})
                  </p>
                  <button
                    type="button"
                    onClick={() => handleDownloadCvTxt(inspectedApp)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-950"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download (.txt)</span>
                  </button>
                </div>
                <pre className="text-xs text-zinc-700 bg-zinc-50 rounded-xl p-4 whitespace-pre-wrap font-sans leading-relaxed">
                  {inspectedApp.cvText || inspectedApp.summary}
                </pre>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-zinc-200/80 bg-zinc-50 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {(inspectedApp.status === 'submitted' || inspectedApp.status === 'shortlisted') && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleUpdateAppStatus(
                        inspectedApp,
                        inspectedApp.status === 'shortlisted' ? 'submitted' : 'shortlisted'
                      )
                    }
                    className="saas-btn-primary px-3.5 py-2 text-xs"
                  >
                    {inspectedApp.status === 'shortlisted' ? 'Unshortlist' : 'Shortlist'}
                  </button>
                )}
                {inspectedApp.status !== 'rejected' && (
                  <button
                    type="button"
                    onClick={() => void handleUpdateAppStatus(inspectedApp, 'rejected')}
                    className="px-3.5 py-2 text-xs font-medium text-zinc-900 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100"
                  >
                    Reject
                  </button>
                )}
                {!inspectedApp.interviewId &&
                (inspectedApp.status === 'submitted' || inspectedApp.status === 'shortlisted') ? (
                  <button
                    type="button"
                    disabled={
                      creatingInterviewFor === inspectedApp.id ||
                      !selectedJob ||
                      !canCreateMockInterviews(selectedJob.status)
                    }
                    onClick={() => void handleCreateMockInterview(inspectedApp)}
                    className="saas-btn-secondary px-3.5 py-2 text-xs disabled:opacity-40"
                  >
                    {creatingInterviewFor === inspectedApp.id ? 'Moving...' : 'Send Mock →'}
                  </button>
                ) : inspectedApp.interviewId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedApp(null);
                      setActiveTab('interviews');
                    }}
                    className="saas-btn-secondary px-3 py-2 text-xs"
                  >
                    View in Mock Assessments →
                  </button>
                ) : null}
              </div>

              {confirmDeleteAppId === inspectedApp.id ? (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={busyAppId === inspectedApp.id}
                    onClick={() => void handleDeleteApplication(inspectedApp)}
                    className="font-semibold text-zinc-950 underline"
                  >
                    Confirm Delete?
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAppId('')}
                    className="text-zinc-500"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAppId(inspectedApp.id)}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:underline"
                >
                  Delete CV
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* SLIDE-OVER INSPECTOR DRAWER: MOCK ASSESSMENT QUESTIONS & RUBRIC PREVIEW */}
      {previewInterviewQuestions && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
            onClick={() => setPreviewInterviewQuestions(null)}
          />
          <aside className="relative z-10 w-full max-w-xl bg-white h-full border-l border-zinc-200/80 shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-200/80 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-500">
                  Exam Prompts &amp; Rubrics
                </p>
                <h3 className="font-display text-lg font-bold text-zinc-950 truncate mt-0.5">
                  {previewInterviewQuestions.candidateFirstName} — {previewInterviewQuestions.jobTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInterviewQuestions(null)}
                className="p-1.5 text-zinc-500 hover:text-zinc-950 rounded-md"
                aria-label="Close questions preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {previewInterviewQuestions.questions.map((q, idx) => {
                const isWarm = q.section === 'warmup_unscored' || q.scored === false;
                return (
                  <div key={q.id || idx} className="rounded-xl p-4 bg-zinc-50 space-y-2 border border-zinc-200/70">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-zinc-500">
                      <span>
                        Q{idx + 1} · {q.category}
                        {q.section ? (isWarm ? ' · Unscored Warm-Up' : ' · Core Scored') : ''}
                      </span>
                      <span>{q.timeLimitSec}s limit</span>
                    </div>
                    {q.targetSkillOrResp && (
                      <p className="text-xs font-medium text-zinc-700">
                        Target: {q.targetSkillOrResp}
                      </p>
                    )}
                    <p className="text-sm font-medium text-zinc-950">{q.question}</p>
                    <p className="text-xs text-zinc-600">
                      <span className="font-medium text-zinc-800">Rubric:</span> {q.rubric}
                    </p>
                    {q.pivotGuidance && (
                      <p className="text-xs text-zinc-500">
                        <span className="font-medium text-zinc-700">Gentle Pivot:</span> {q.pivotGuidance}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {/* SLIDE-OVER INSPECTOR DRAWER: AI EXAM & PROCTORING REPORT */}
      {selectedInterviewReport?.aiReport && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
            onClick={() => setSelectedInterviewReport(null)}
          />
          <aside className="relative z-10 w-full max-w-2xl bg-white h-full border-l border-zinc-200/80 shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-200/80 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-500">
                  AI Exam &amp; Proctoring Report
                </p>
                <h3 className="font-display text-lg font-bold text-zinc-950 truncate mt-0.5">
                  {selectedInterviewReport.candidateFirstName} — {selectedInterviewReport.aiReport.verdict}
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {selectedInterviewReport.jobTitle} · Risk Assessment:{' '}
                  <span
                    className={
                      selectedInterviewReport.aiReport.riskLevel === 'Low Risk'
                        ? 'text-zinc-900 font-medium'
                        : selectedInterviewReport.aiReport.riskLevel === 'Moderate Risk'
                          ? 'text-zinc-800 font-semibold'
                          : 'text-zinc-950 font-bold underline'
                    }
                  >
                    {selectedInterviewReport.aiReport.riskLevel}
                  </span>
                  {selectedInterviewReport.aiReport.fallbackUsed && (
                    <span className="ml-2 text-amber-800 font-medium">
                      · {selectedInterviewReport.aiReport.scoringSource === 'ai_partial_fallback'
                        ? 'Partial heuristic fallback — review recommended'
                        : 'Heuristic fallback — AI unavailable'}
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInterviewReport(null)}
                className="p-1.5 text-zinc-500 hover:text-zinc-950 rounded-md"
                aria-label="Close proctoring report"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="saas-grid-frame rounded-xl overflow-hidden grid grid-cols-2 sm:grid-cols-4 gap-px">
                <div className="bg-zinc-50 p-4">
                  <p className="text-xs text-zinc-500">Overall Score</p>
                  <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.overallScore}%
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selectedInterviewReport.aiReport.integrityDecoupled
                      ? '70% Tech · 30% Comm'
                      : 'Legacy blended score'}
                  </p>
                </div>
                <div className="bg-zinc-50 p-4">
                  <p className="text-xs text-zinc-500">Technical</p>
                  <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.technicalScore}%
                  </p>
                  {selectedInterviewReport.aiReport.coreScoringMode === 'standardized_core_only' && (
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {selectedInterviewReport.aiReport.scoredCoreCount || 6} standardized core topics
                    </p>
                  )}
                </div>
                <div className="bg-zinc-50 p-4">
                  <p className="text-xs text-zinc-500">Communication</p>
                  <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.communicationScore}%
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">Core turns only</p>
                </div>
                <div className="bg-zinc-50 p-4">
                  <p className="text-xs text-zinc-500">Integrity (Separate)</p>
                  <p className="font-mono text-xl font-bold text-zinc-950 tabular-nums mt-1">
                    {selectedInterviewReport.aiReport.integrityScore}%
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selectedInterviewReport.aiReport.riskLevel} · Not in Overall
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-zinc-600 mb-1">Executive Summary</p>
                <p className="text-[13px] text-zinc-700 leading-relaxed">
                  {selectedInterviewReport.aiReport.summary}
                </p>
              </div>

              {selectedInterviewReport.aiReport.securityFlags.length > 0 && (
                <div className="pt-4 border-t border-zinc-200/80">
                  <p className="text-xs font-semibold text-zinc-950 mb-2">Proctoring Signals Logged</p>
                  <ul className="space-y-1 text-xs text-zinc-800 list-disc pl-5">
                    {selectedInterviewReport.aiReport.securityFlags.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-4 border-t border-zinc-200/80 space-y-4">
                <p className="text-xs font-semibold text-zinc-950">
                  {selectedInterviewReport.aiReport.coreScoringMode === 'standardized_core_only'
                    ? `Standardized Technical Core (${selectedInterviewReport.aiReport.scoredCoreCount || selectedInterviewReport.aiReport.questionBreakdown.length} Scored Topics)`
                    : 'Question-by-Question Grading'}
                </p>
                {selectedInterviewReport.aiReport.questionBreakdown.map((qb, i) => {
                  const qObj = selectedInterviewReport.questions.find((q) => q.id === qb.questionId);
                  const bundledAnswers = selectedInterviewReport.answers.filter(
                    (a) => a.parentQuestionId === qb.questionId || a.questionId === qb.questionId
                  );
                  const legacyAnswer =
                    bundledAnswers.length === 0
                      ? selectedInterviewReport.answers.find((a) => a.questionId === qb.questionId)
                      : null;
                  const displayAnswers =
                    bundledAnswers.length > 0
                      ? bundledAnswers
                      : legacyAnswer
                        ? [legacyAnswer]
                        : [];
                  return (
                    <div key={qb.questionId || i} className="pt-3 border-t border-zinc-200/70 first:border-t-0 first:pt-0 space-y-2">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          {(qb.targetSkillOrResp || qObj?.targetSkillOrResp) && (
                            <p className="text-xs font-medium text-zinc-500">
                              {qb.targetSkillOrResp || qObj?.targetSkillOrResp}
                            </p>
                          )}
                          <p className="text-[13px] font-medium text-zinc-950">
                            {selectedInterviewReport.aiReport?.coreScoringMode === 'standardized_core_only'
                              ? `Core ${i + 1}. `
                              : `Q${i + 1}${displayAnswers[0]?.isFollowUp ? ' (Follow-up)' : ''}. `}
                            {qObj?.question || displayAnswers[0]?.questionText || qb.questionId}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-semibold text-zinc-900 tabular-nums shrink-0">
                          {qb.score}/100
                        </span>
                      </div>
                      {displayAnswers.map((ans, aIdx) => (
                        <div
                          key={`${ans.questionId}-${aIdx}`}
                          className="text-xs text-zinc-600 bg-zinc-50 border border-zinc-200/70 rounded-lg px-3 py-2 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
                            <span className="font-medium capitalize">
                              {ans.turnType === 'pivot'
                                ? 'Alternative Angle'
                                : ans.turnType === 'clarification'
                                  ? 'Clarification'
                                  : ans.turnType === 'followup' || ans.isFollowUp
                                    ? 'Follow-up'
                                    : 'Main Answer'}
                            </span>
                            {ans.detectedIntent && (
                              <span className="font-mono text-xs">
                                {ans.detectedIntent.replace(/_/g, ' ')}
                              </span>
                            )}
                          </div>
                          {ans.turnType && ans.turnType !== 'main' && ans.questionText && (
                            <p className="text-xs text-zinc-500 italic">Prompt: {ans.questionText}</p>
                          )}
                          <p className="text-zinc-700 whitespace-pre-wrap">
                            {ans.answerText.slice(0, 360)}
                            {ans.answerText.length > 360 ? '...' : ''}
                          </p>
                        </div>
                      ))}
                      <p className="text-xs text-zinc-600 leading-relaxed">{qb.feedback}</p>
                    </div>
                  );
                })}
              </div>

              {selectedInterviewReport.aiReport.warmUpContext && (
                <div className="pt-4 border-t border-zinc-200/80 space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-zinc-950">
                      Warm-Up &amp; Background Context ({selectedInterviewReport.aiReport.unscoredWarmUpCount || selectedInterviewReport.aiReport.warmUpContext.notes.length} Unscored — Excluded from Technical &amp; Communication Scores)
                    </p>
                    <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                      {selectedInterviewReport.aiReport.warmUpContext.summary}
                    </p>
                  </div>
                  {selectedInterviewReport.aiReport.warmUpContext.highlights.length > 0 && (
                    <ul className="space-y-1 text-xs text-zinc-700 list-disc pl-5">
                      {selectedInterviewReport.aiReport.warmUpContext.highlights.map((h, idx) => (
                        <li key={idx}>{h}</li>
                      ))}
                    </ul>
                  )}
                  <div className="space-y-2.5">
                    {selectedInterviewReport.aiReport.warmUpContext.notes.map((item, idx) => (
                      <div
                        key={item.questionId || idx}
                        className="rounded-lg bg-zinc-50 border border-zinc-200/70 px-3 py-2.5 space-y-1"
                      >
                        <p className="text-xs font-medium text-zinc-500">
                          Warm-Up {idx + 1} · {item.category}
                        </p>
                        <p className="text-xs font-medium text-zinc-900">{item.question}</p>
                        <p className="text-xs text-zinc-600 leading-relaxed">{item.note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {selectedInterviewReport.status === 'evaluated' && (
              <div className="px-6 py-4 border-t border-zinc-200/80 bg-zinc-50 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  type="button"
                  disabled={evaluatingInterviewId === selectedInterviewReport.id}
                  onClick={() => void handleEvaluateInterview(selectedInterviewReport)}
                  className="saas-btn-secondary px-3 py-2 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {evaluatingInterviewId === selectedInterviewReport.id
                      ? 'Re-grading...'
                      : selectedInterviewReport.aiReport?.fallbackUsed
                        ? 'Re-grade with AI'
                        : 'Re-evaluate'}
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={evaluatingInterviewId === selectedInterviewReport.id}
                    onClick={() => void handleRejectFromMock(selectedInterviewReport)}
                    className="px-3.5 py-2 text-xs font-medium text-zinc-900 bg-white border border-zinc-300 rounded-lg hover:bg-zinc-100 disabled:opacity-50"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={evaluatingInterviewId === selectedInterviewReport.id}
                    onClick={() => void handleAdvanceSessionToMailer(selectedInterviewReport)}
                    className="saas-btn-primary px-3.5 py-2 text-xs"
                  >
                    Advance to Finalists →
                  </button>
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* CMD+K QUICK JUMP COMMAND PALETTE */}
      {commandOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4">
          <div
            className="fixed inset-0 bg-zinc-950/30 backdrop-blur-[1px]"
            onClick={() => setCommandOpen(false)}
          />
          <div className="relative z-10 w-full max-w-lg bg-white border border-zinc-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-200/80">
              <Search className="w-4 h-4 text-zinc-500 shrink-0" />
              <input
                type="text"
                autoFocus
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Jump to view, hiring pipeline, or candidate..."
                className="w-full text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="text-xs font-mono text-zinc-500 px-1.5 py-0.5 border border-zinc-200/80 rounded"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-3 text-xs">
              {cmdMatches.views.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-xs font-medium text-zinc-500">
                    Workspace Views
                  </p>
                  {cmdMatches.views.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.key);
                          setCommandOpen(false);
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 text-left"
                      >
                        <Icon className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {cmdMatches.jobMatches.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-xs font-medium text-zinc-500">
                    Job Pipelines
                  </p>
                  {cmdMatches.jobMatches.map((j) => (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => {
                        setSelectedJobId(j.id);
                        setActiveTab('candidates');
                        setCommandOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 text-left"
                    >
                      <span className="truncate font-medium">{j.title}</span>
                      <span className="text-xs font-mono text-zinc-500 shrink-0">{j.status}</span>
                    </button>
                  ))}
                </div>
              )}

              {cmdMatches.appMatches.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-xs font-medium text-zinc-500">
                    Candidates in Selected Role
                  </p>
                  {cmdMatches.appMatches.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        const targetTab: TabKey =
                          a.status === 'final_review' || a.status === 'invited_main'
                            ? 'mailer'
                            : a.interviewId || a.status === 'interview_sent'
                              ? 'interviews'
                              : 'candidates';
                        setActiveTab(targetTab);
                        if (targetTab === 'candidates') {
                          setInspectedApp(a);
                        }
                        setCommandOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-lg text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950 text-left"
                    >
                      <span className="truncate font-medium">{a.fullName}</span>
                      <span className="font-mono text-xs text-zinc-500 shrink-0">
                        {a.aiScore > 0 ? `${a.aiScore}%` : a.status.replace('_', ' ')}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {cmdMatches.views.length === 0 &&
                cmdMatches.jobMatches.length === 0 &&
                cmdMatches.appMatches.length === 0 && (
                  <p className="py-6 text-center text-zinc-500">No matching views, jobs, or candidates.</p>
                )}
            </div>
          </div>
        </div>
      )}
    </div>

    {printScorecardOpen && selectedJob && (
      <div className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-[1px] flex items-start justify-center p-4 sm:p-8 overflow-y-auto print-scorecard-overlay">
        <div className="w-full max-w-4xl bg-white border border-zinc-200 rounded-xl shadow-2xl overflow-hidden print-scorecard-sheet">
          <div className="px-6 py-4 border-b border-zinc-200/80 flex flex-wrap items-center justify-between gap-3 no-print">
            <div>
              <h3 className="font-display text-base font-bold text-zinc-950">
                Candidate Evaluation Scorecard
              </h3>
              <p className="text-xs text-zinc-500">
                Print or Save as PDF via your browser print dialog.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="saas-btn-primary px-3.5 py-1.5 text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / Save PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintScorecardOpen(false)}
                className="saas-btn-secondary px-3 py-1.5 text-xs"
              >
                Close
              </button>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="border-b border-zinc-200 pb-4 flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-zinc-500">
                  {selectedJob.companyName} · Candidate Scorecard
                </p>
                <h2 className="font-display text-xl font-bold text-zinc-950 mt-1">
                  {selectedJob.title}
                </h2>
                <p className="text-xs text-zinc-600 mt-1">
                  {[selectedJob.department, selectedJob.location, selectedJob.employmentType, selectedJob.experienceLevel]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="text-right font-mono text-xs text-zinc-500">
                <p>Candidates: {applications.length}</p>
                <p>Generated: {new Date().toLocaleDateString()}</p>
              </div>
            </div>

            <div className="space-y-4">
              {applications.map((app, index) => (
                <div
                  key={app.id}
                  className="border border-zinc-200/80 rounded-xl p-4 space-y-2.5 print-break-inside-avoid"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-zinc-500">
                          {app.aiRank > 0 ? `#${app.aiRank}` : `#${index + 1}`}
                        </span>
                        <h3 className="font-display text-sm font-semibold text-zinc-950">
                          {app.fullName}
                        </h3>
                        <span className="text-xs font-medium capitalize px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700">
                          {app.status.replace('_', ' ')}
                        </span>
                        {app.manualOverride && app.manualOverride !== 'none' && (
                          <span
                            className={`text-xs font-medium capitalize px-2 py-0.5 rounded-md border ${
                              app.manualOverride === 'promoted'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                : app.manualOverride === 'rejected'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                                  : 'bg-zinc-100 text-zinc-800 border-zinc-200'
                            }`}
                          >
                            {app.manualOverride}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-600 mt-0.5">
                        {app.email}
                        {app.phone ? ` · ${app.phone}` : ''} · {app.yearsExperience} yrs exp
                        {app.education ? ` · ${app.education}` : ''}
                      </p>
                    </div>
                    <div className="font-mono text-xs text-right tabular-nums text-zinc-700">
                      <p>
                        CV Match: <strong>{app.aiScore}%</strong> (Skills {app.skillMatchScore}% · Scope {app.responsibilityMatchScore}%)
                      </p>
                      {(app.mockScore > 0 || app.integrityScore > 0) && (
                        <p>
                          Mock Exam: <strong>{app.mockScore}%</strong> · Integrity: <strong>{app.integrityScore}%</strong>
                        </p>
                      )}
                    </div>
                  </div>

                  {app.matchedSkills.length > 0 && (
                    <p className="text-xs text-zinc-700">
                      <span className="font-medium text-zinc-900">Matched Skills:</span>{' '}
                      {app.matchedSkills.join(', ')}
                    </p>
                  )}

                  {app.aiReasoning && (
                    <p className="text-xs text-zinc-600 leading-relaxed">
                      <span className="font-medium text-zinc-900">AI Assessment:</span>{' '}
                      {app.aiReasoning}
                    </p>
                  )}

                  {app.reviewerNote && (
                    <p className="text-xs text-zinc-800 bg-zinc-50 border border-zinc-200/80 rounded-md px-3 py-2">
                      <span className="font-medium">Reviewer Note:</span> {app.reviewerNote}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    )}
    </>
  );
};
