import { auth } from './firebase';
import type {
  InterviewAIReport,
  InterviewQuestion,
  TopicFollowUpState,
  TurnTimingEntry,
} from '../types';

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with Google to run AI recruiting agents.');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export class ApiError extends Error {
  status: number;
  expired?: boolean;
  constructor(message: string, status: number, expired?: boolean) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.expired = expired;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string; expired?: boolean } & T;
  if (!res.ok) {
    throw new ApiError(data.error || `Request failed (${res.status})`, res.status, data.expired);
  }
  return data;
}

export async function apiVerifyCompanyOnboarding(payload: {
  companyName: string;
  companyWebsite: string;
  country: string;
  companySize: '1-10' | '11-50' | '51-200' | '201-1000' | '1000+';
  industry: string;
  recruiterRole: string;
  linkedInUrl?: string;
  contactEmail?: string;
  websiteConfirm?: string;
  turnstileToken?: string;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/onboarding/verify-company'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    verified: boolean;
    verificationStatus: 'domain_verified' | 'website_verified' | 'pending_review';
    domainMatch: boolean;
    websiteReachable?: boolean;
    normalized: {
      companyName: string;
      companyWebsite: string;
      country: string;
      companySize: '1-10' | '11-50' | '51-200' | '201-1000' | '1000+';
      industry: string;
      recruiterRole: string;
      linkedInUrl: string;
    };
  }>(res);
}

export interface GenerateJobPostPayload {
  companyName: string;
  companyOverview?: string;
  companyIndustry?: string;
  companySize?: string;
  companyCountry?: string;
  companyWebsite?: string;
  roleTitle: string;
  department: string;
  jobCategory?: string;
  location: string;
  workArrangement?: 'on_site' | 'hybrid' | 'remote' | '';
  seniorityLevel?: 'intern' | 'entry' | 'junior' | 'mid' | 'senior' | 'lead' | 'manager' | 'director' | '';
  employmentType: string;
  experienceLevel: string;
  experienceYearsMin?: number | null;
  experienceYearsMax?: number | null;
  vacancies?: number | null;
  postingDate?: string;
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
  salaryDisclosed?: boolean;
  salaryRange: string;
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryNegotiable?: boolean;
  salaryCurrency?: string;
  salaryPeriod?: 'monthly' | 'annual' | 'hourly' | 'project';
  performanceBonus?: string;
  otherCompensation?: string;
  benefits?: string[];
  educationMode?: 'mandatory' | 'preferred' | 'equivalent' | 'none' | 'custom' | '';
  educationRequired?: string;
  educationPreferred?: string;
  educationNotes?: string;
  aboutTheTeam?: string;
  careerGrowth?: string;
  additionalInfo?: string;
  keySkills: string[];
  preferredSkills?: string[];
  softSkills?: string[];
  notes: string;
  language: 'en' | 'bn';
  tone?: 'professional' | 'startup' | 'executive';
  targetSection?: string;
  refineInstruction?: string;
  existingDraft?: {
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
  };
  applyUrl?: string;
}

export async function apiGenerateJobPost(payload: GenerateJobPostPayload) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/generate-job'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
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
    targetSection?: string;
    meta: { model: string; rotatedSlot: string; fallbackUsed?: boolean };
  }>(res);
}

export async function apiReviewJobPost(payload: Record<string, unknown>) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/review-job'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    score: number;
    status?: 'Complete' | 'Needs Review' | 'Missing Information' | 'Potential Issue';
    readyToPublish: boolean;
    summary: string;
    strengths: string[];
    issues: Array<{
      id: string;
      severity: 'error' | 'warning' | 'tip';
      status?: 'Complete' | 'Needs Review' | 'Missing Information' | 'Potential Issue';
      category: string;
      title: string;
      detail: string;
      suggestion: string;
      field: string;
    }>;
  }>(res);
}

export async function apiExtractCv(
  file: File | null,
  rawText: string,
  jobId?: string,
  turnstileToken?: string
) {
  const form = new FormData();
  if (file) {
    form.append('cvFile', file);
  }
  if (rawText.trim()) {
    form.append('rawText', rawText.trim());
  }
  if (jobId) {
    form.append('jobId', jobId);
  }
  if (turnstileToken) {
    form.append('turnstileToken', turnstileToken);
  }
  const endpoint = jobId
    ? `/api/jobs/${encodeURIComponent(jobId)}/extract-cv`
    : '/api/agents/extract-cv';
  const res = await fetch(apiUrl(endpoint), {
    method: 'POST',
    body: form,
  });
  return parseResponse<{
    fullName: string;
    email: string;
    phone: string;
    yearsExperience: number;
    education: string;
    skills: string[];
    summary: string;
    structuredProfile?: {
      workExperience?: string[];
      projects?: string[];
      certifications?: string[];
      githubUrl?: string;
      portfolioUrl?: string;
      otherLinks?: string[];
      technicalSkills?: string[];
      softSkills?: string[];
    };
    cvText: string;
    cvFileName: string;
    meta: {
      sourceFormat: string;
      rotatedSlot: string;
      fallbackUsed?: boolean;
      fallbackReason?: string;
      ocrUsed?: boolean;
      ocrSource?: string;
      compressedCharCount?: number;
      compressionSavedPct?: number;
    };
  }>(res);
}

export async function apiPrepareApplication(payload: {
  jobId: string;
  email: string;
  applicationId?: string;
  turnstileToken?: string;
}) {
  const res = await fetch(apiUrl(`/api/jobs/${encodeURIComponent(payload.jobId)}/prepare-application`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: payload.email,
      applicationId: payload.applicationId,
      turnstileToken: payload.turnstileToken,
    }),
  });
  return parseResponse<{
    ok: boolean;
    statusToken: string;
    lockKey: string;
    serverPersistedStatus: boolean;
  }>(res);
}

export async function apiRollbackPrepareApplication(payload: {
  jobId: string;
  lockKey: string;
  statusToken: string;
}) {
  try {
    await fetch(apiUrl(`/api/jobs/${encodeURIComponent(payload.jobId)}/rollback-prepare`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lockKey: payload.lockKey,
        statusToken: payload.statusToken,
      }),
    });
  } catch {
    // Best-effort rollback
  }
}

export async function apiScreenCandidates(payload: {
  job: {
    title: string;
    department: string;
    experienceLevel: string;
    responsibilities: string[];
    requiredSkills: string[];
    qualifications: string[];
    semanticAliases?: string[];
  };
  candidates: Array<{
    id: string;
    fullName: string;
    yearsExperience: number;
    education: string;
    skills: string[];
    summary: string;
    cvText: string;
  }>;
  shortlistThreshold?: number;
  aiTopLimit?: number;
  screenAll?: boolean;
  additionalSkills?: string[];
  strictPassGate?: boolean;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/screen-candidates'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    rankedCandidates: Array<{
      candidateId: string;
      aiScore: number;
      skillMatchScore: number;
      responsibilityMatchScore: number;
      aiRank: number;
      matchedSkills: string[];
      missingSkills: string[];
      aiReasoning: string;
      recommendedShortlist: boolean;
      aiEvaluated?: boolean;
      passedStage1?: boolean;
      screeningBucket?: 'qualified_pass' | 'near_match_review' | 'irrelevant_off_field';
    }>;
    meta: {
      model: string;
      rotatedSlot: string;
      totalCandidates?: number;
      stage1PassedCount?: number;
      borderlineRescuedCount?: number;
      bucketCounts?: {
        qualified_pass: number;
        near_match_review: number;
        irrelevant_off_field: number;
      };
      aiEvaluatedCount?: number;
      aiTopLimit?: number;
      shortlistThreshold?: number;
      screenAll?: boolean;
      preFilteredSkippedCount?: number;
      tokensSavedPct?: number;
      indexTimeMs?: number;
      strictPassGate?: boolean;
      blindMode?: boolean;
      failedChunksCount?: number;
    };
  }>(res);
}

export async function apiGenerateInterview(payload: {
  jobTitle: string;
  department?: string;
  experienceLevel?: string;
  responsibilities: string[];
  requiredSkills: string[];
  candidateSummary?: string;
  candidateSkills?: string[];
  mode?: 'core_only' | 'warmup_only' | 'full';
  questionCount?: number;
  language?: 'en' | 'bn';
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/generate-interview'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    questions: InterviewQuestion[];
    coreQuestions: InterviewQuestion[];
    warmUpQuestions: InterviewQuestion[];
    meta: { model: string; rotatedSlot: string; fallbackUsed?: boolean; mode?: string };
  }>(res);
}

export async function apiRecordInterviewTurn(payload: {
  interviewId: string;
  phase: 'start' | 'answer';
  questionId?: string;
  turnIndex?: number;
  answerText?: string;
  clientElapsedSec?: number;
}) {
  const res = await fetch(
    apiUrl(`/api/interviews/${encodeURIComponent(payload.interviewId)}/record-turn`),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseResponse<{
    ok: boolean;
    expired?: boolean;
    turnTiming?: TurnTimingEntry;
    turnTimings?: TurnTimingEntry[];
  }>(res);
}

export async function apiFollowupQuestion(payload: {
  interviewId: string;
  jobTitle: string;
  requiredSkills: string[];
  responsibilities: string[];
  previousQuestion: string;
  questionId?: string;
  parentQuestionId?: string;
  currentQuestion?: Partial<InterviewQuestion> | null;
  currentTopicState?: TopicFollowUpState | null;
  conversationHistory?: Array<{ role: 'interviewer' | 'candidate'; text: string; turnType?: string }>;
  coveredSkills?: string[];
  candidateSummary?: string;
  candidateAnswer: string;
  clientElapsedSec?: number;
  nextPlannedQuestion?: Partial<InterviewQuestion> | null;
  turnIndex: number;
  language?: 'en' | 'bn';
}) {
  const res = await fetch(
    apiUrl(`/api/interviews/${encodeURIComponent(payload.interviewId)}/followup-question`),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseResponse<{
    detectedIntent: string;
    acknowledgement: string;
    action: 'pivot' | 'followup' | 'clarification' | 'next_topic' | 'complete';
    isFollowUp: boolean;
    turnType: 'main' | 'followup' | 'pivot' | 'clarification';
    parentQuestionId: string;
    scored: boolean;
    category: string;
    question: string;
    rubric: string;
    timeLimitSec: number;
    turnTiming?: TurnTimingEntry;
    turnTimings?: TurnTimingEntry[];
    meta: { model: string; rotatedSlot: string; fallbackUsed?: boolean };
  }>(res);
}

export async function apiEvaluateInterview(payload: {
  interviewId?: string;
  jobId?: string;
  jobTitle: string;
  department?: string;
  experienceLevel?: string;
  questions: Array<Record<string, unknown>>;
  answers: Array<Record<string, unknown>>;
  securityTelemetry: Record<string, unknown>;
  turnTimings?: TurnTimingEntry[];
  requiredSkills?: string[];
  responsibilities?: string[];
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/evaluate-interview'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    report: InterviewAIReport;
    meta: { model: string; rotatedSlot: string; fallbackUsed?: boolean };
  }>(res);
}

export type EmailDeliveryProvider = 'python_smtp' | 'manual';

export interface EmailDispatchItemResult {
  candidateId: string;
  fullName: string;
  email: string;
  status: 'sent_smtp' | 'queued_ready' | 'failed';
  provider?: EmailDeliveryProvider;
  subject: string;
  bodyPreview: string;
  error?: string;
}

const EMAIL_DISPATCH_CHUNK_SIZE = 25;

type BatchEmailResponse = {
  smtpConfigured: boolean;
  emailProvider?: EmailDeliveryProvider;
  emailProviderLabel?: string;
  dispatchedCount: number;
  results: EmailDispatchItemResult[];
};

async function sendChunkedEmailBatches<TRecipient>(
  endpoint: string,
  recipients: TRecipient[],
  basePayload: Record<string, unknown>,
  onProgress?: (done: number, total: number) => void
): Promise<BatchEmailResponse> {
  const headers = await getAuthHeaders();
  const mergedResults: EmailDispatchItemResult[] = [];
  let smtpConfigured = false;
  let emailProvider: EmailDeliveryProvider | undefined;
  let emailProviderLabel: string | undefined;
  let dispatchedCount = 0;

  const total = recipients.length;
  for (let i = 0; i < total; i += EMAIL_DISPATCH_CHUNK_SIZE) {
    const chunk = recipients.slice(i, i + EMAIL_DISPATCH_CHUNK_SIZE);
    const res = await fetch(apiUrl(endpoint), {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...basePayload, recipients: chunk }),
    });
    const parsed = await parseResponse<BatchEmailResponse>(res);
    smtpConfigured = Boolean(parsed.smtpConfigured);
    if (parsed.emailProvider) emailProvider = parsed.emailProvider;
    if (parsed.emailProviderLabel) emailProviderLabel = parsed.emailProviderLabel;
    dispatchedCount += Number(parsed.dispatchedCount || 0);
    if (Array.isArray(parsed.results)) {
      mergedResults.push(...parsed.results);
    }
    onProgress?.(Math.min(i + chunk.length, total), total);
  }

  return {
    smtpConfigured,
    emailProvider,
    emailProviderLabel,
    dispatchedCount,
    results: mergedResults,
  };
}

export async function apiSendTopInvites(payload: {
  jobId: string;
  companyName: string;
  jobTitle: string;
  interviewDate: string;
  interviewTime: string;
  meetingLink: string;
  interviewMode?: 'online' | 'on_location';
  officeAddress?: string;
  mapsLink?: string;
  arrivalInstructions?: string;
  customMessage: string;
  hadMockInterview?: boolean;
  replyToEmail?: string;
  emailSignature?: string;
  recipients: Array<{ id: string; fullName: string; email: string; hadMockInterview?: boolean }>;
  onProgress?: (done: number, total: number) => void;
}) {
  const { recipients, onProgress, ...basePayload } = payload;
  return sendChunkedEmailBatches('/api/agents/send-invites', recipients, basePayload, onProgress);
}

export async function apiSendMockInvites(payload: {
  jobId: string;
  companyName: string;
  jobTitle: string;
  scheduledAtText?: string;
  customMessage?: string;
  replyToEmail?: string;
  emailSignature?: string;
  recipients: Array<{ id: string; fullName: string; email: string; interviewUrl: string }>;
  onProgress?: (done: number, total: number) => void;
}) {
  const { recipients, onProgress, ...basePayload } = payload;
  return sendChunkedEmailBatches('/api/agents/send-mock-invites', recipients, basePayload, onProgress);
}

export type EmailTemplateId =
  | 'final_interview_invite'
  | 'mock_interview_invite'
  | 'mock_not_selected';

export interface EmailTemplatePreview {
  id: EmailTemplateId;
  title: string;
  audience: string;
  summary: string;
  subject: string;
  bodyPreview: string;
}

export async function apiGetEmailTemplates(params?: {
  companyName?: string;
  jobTitle?: string;
  origin?: string;
}) {
  const headers = await getAuthHeaders();
  const qs = new URLSearchParams();
  if (params?.companyName) qs.set('companyName', params.companyName);
  if (params?.jobTitle) qs.set('jobTitle', params.jobTitle);
  if (params?.origin) qs.set('origin', params.origin);
  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(apiUrl(`/api/agents/email-templates${queryStr}`), {
    method: 'GET',
    headers,
  });
  return parseResponse<{ templates: EmailTemplatePreview[] }>(res);
}

export async function apiSendCandidateFeedback(payload: {
  jobId: string;
  companyName: string;
  jobTitle: string;
  customMessage?: string;
  hadMockInterview?: boolean;
  replyToEmail?: string;
  emailSignature?: string;
  recipients: Array<{
    id: string;
    fullName: string;
    email: string;
    hadMockInterview?: boolean;
    aiScore?: number;
    mockScore?: number;
    missingSkills?: string[];
    aiReasoning?: string;
  }>;
  onProgress?: (done: number, total: number) => void;
}) {
  const { recipients, onProgress, ...basePayload } = payload;
  return sendChunkedEmailBatches('/api/agents/send-feedback', recipients, basePayload, onProgress);
}

export async function apiPlanRetention(payload: {
  job: Record<string, unknown>;
  applications: Array<Record<string, unknown>>;
  interviews: Array<Record<string, unknown>>;
  retentionHours: number;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/agents/plan-retention'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    isDueForPurge: boolean;
    remainingSeconds: number;
    compactHistory: {
      jobId: string;
      jobTitle: string;
      companyName: string;
      department: string;
      totalApplicants: number;
      shortlistedCount: number;
      interviewedCount: number;
      invitedTopCount: number;
      invitedCandidateNames: string[];
      retentionHours: number;
      completedAtIso: string;
      purgeAfterIso: string;
    };
    applicationIdsToPurge: string[];
    interviewIdsToPurge: string[];
  }>(res);
}

export type AIProvider = 'gemini' | 'groq' | 'openai_compatible';
export type RotationScope = 'unified' | 'single_provider';
export type AgentId =
  | 'job_post'
  | 'cv_extract'
  | 'cv_screening'
  | 'interview_design'
  | 'interview_followup'
  | 'interview_eval';

export interface FirestoreSyncStatus {
  synced: boolean;
  lastSyncedAt: string | null;
  warning: string | null;
  rulesUpdateRequired: boolean;
}

export interface AdminProviderMeta {
  id: AIProvider;
  label: string;
  defaultModel: string;
  presetModels: string[];
  configuredKeys: number;
  envHint: string;
}

export interface AdminAgentConfig {
  id: AgentId;
  name: string;
  description: string;
  enabled: boolean;
  providerOverride: AIProvider | '';
  modelOverride: string;
  resolvedProvider: AIProvider;
  resolvedModel: string;
  temperature: number;
  systemInstruction: string;
  defaultInstruction: string;
  isCustomized: boolean;
  calls: number;
  errors: number;
  lastRunAt: string | null;
  lastError: string | null;
}

export type EmailProviderChoice = 'smtp';
export type EmailDeliveryMethod = 'smtp' | 'apps_script';

export interface EmailConfigPublicStatus {
  source: 'admin' | 'env' | 'none';
  configured: boolean;
  deliveryMethod?: EmailDeliveryMethod;
  primaryProvider: EmailDeliveryProvider;
  providerLabel: string;
  senderEmail: string;
  senderName: string;
  appsScriptUrl?: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  keyHint: string;
  hasEnvFallback: boolean;
  updatedAt: string | null;
}

export interface AdminAgentStatusResponse {
  pythonRuntime: string;
  pythonOk: boolean;
  agents: string[];
  agentTelemetry: Record<string, { calls: number; lastRunAt: string | null; lastError: string | null }>;
  agentConfigs: AdminAgentConfig[];
  keyRotation: {
    provider: AIProvider;
    model: string;
    customBaseUrl: string;
    rotationScope: RotationScope;
    providers: AdminProviderMeta[];
    strategy: 'round_robin' | 'least_used' | 'failover';
    totalConfiguredSlots: number;
    activeSlots: number;
    totalRequests: number;
    slots: Array<{
      slotId: string;
      provider: AIProvider;
      envVarName: string;
      keyHint: string;
      source: 'env' | 'admin';
      model: string;
      baseUrl: string;
      status: 'active' | 'cooldown' | 'disabled';
      requestsHandled: number;
      errorCount: number;
      cooldownRemainingSec: number;
      lastUsedAt: string | null;
    }>;
  };
  smtpConfigured: boolean;
  emailProvider?: EmailDeliveryProvider;
  emailProviderLabel?: string;
  smtpHost?: string;
  emailConfig?: EmailConfigPublicStatus;
  firestoreSync?: FirestoreSyncStatus;
  serviceAccount?: {
    configured: boolean;
    projectId: string | null;
    clientEmail: string | null;
    hydratedFromFirestore: boolean;
    hydratedAt: string | null;
    lastHydrationError: string | null;
    lastCronPurgeAt: string | null;
    lastCronPurgedJobs: number;
    lastCronError: string | null;
  };
  cronConfig?: CronConfigPublicStatus;
  cronConfigured?: boolean;
}

export interface CronConfigPublicStatus {
  source: 'env' | 'admin' | 'none';
  configured: boolean;
  secretHint: string;
  hasEnvFallback: boolean;
  endpointPath: string;
  updatedAt: string | null;
}

export async function apiGetAdminAgentStatus() {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/agent-status'), { headers });
  return parseResponse<AdminAgentStatusResponse>(res);
}

export async function apiUpdateRotationStrategy(payload: {
  strategy?: 'round_robin' | 'least_used' | 'failover';
  rotationScope?: RotationScope;
  provider?: AIProvider;
  model?: string;
  customBaseUrl?: string;
  toggleSlotId?: string;
  enabled?: boolean;
  resetCooldowns?: boolean;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/rotation-strategy'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    keyRotation: AdminAgentStatusResponse['keyRotation'];
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiAddRuntimeApiKey(payload: {
  provider: AIProvider;
  apiKey: string;
  label?: string;
  model?: string;
  baseUrl?: string;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/api-keys'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    slot: AdminAgentStatusResponse['keyRotation']['slots'][number];
    warning?: string;
    keyRotation: AdminAgentStatusResponse['keyRotation'];
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiUpdateRuntimeApiKey(
  slotId: string,
  payload: { label?: string; model?: string; baseUrl?: string }
) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/api-keys/${encodeURIComponent(slotId)}`), {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    slot: AdminAgentStatusResponse['keyRotation']['slots'][number];
    keyRotation: AdminAgentStatusResponse['keyRotation'];
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiFetchProviderModels(payload: {
  provider: AIProvider;
  apiKey?: string;
  baseUrl?: string;
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/fetch-models'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    models: string[];
    source: 'live' | 'preset';
    error?: string;
  }>(res);
}

export async function apiDeleteRuntimeApiKey(slotId: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/api-keys/${encodeURIComponent(slotId)}`), {
    method: 'DELETE',
    headers,
  });
  return parseResponse<{
    keyRotation: AdminAgentStatusResponse['keyRotation'];
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiUpdateAgentConfig(
  agentId: AgentId,
  payload: {
    enabled?: boolean;
    providerOverride?: AIProvider | '';
    modelOverride?: string;
    temperature?: number;
    customInstruction?: string;
    reset?: boolean;
  }
) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/agents/${encodeURIComponent(agentId)}`), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    agentConfig: AdminAgentConfig;
    agentConfigs: AdminAgentConfig[];
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiTestSingleAgent(agentId: AgentId) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/agents/${encodeURIComponent(agentId)}/test`), {
    method: 'POST',
    headers,
  });
  return parseResponse<{
    ok: boolean;
    reply: string;
    usedSlotId: string;
    usedProvider: AIProvider;
    usedModel: string;
    latencyMs: number;
    agentConfigs: AdminAgentConfig[];
    keyRotation: AdminAgentStatusResponse['keyRotation'];
  }>(res);
}

export async function apiClearUserAuthCache(uid: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl(`/api/admin/users/${encodeURIComponent(uid)}/clear-cache`), {
    method: 'POST',
    headers,
  });
  return parseResponse<{ ok: boolean }>(res);
}

export async function apiTestRotationPing(testAll = false) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/test-rotation'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ testAll }),
  });
  return parseResponse<{
    ok: boolean;
    reply: string;
    usedSlotId: string;
    usedEnvVar: string;
    usedProvider: AIProvider;
    usedModel: string;
    latencyMs: number;
    results?: Array<{
      slotId: string;
      provider: AIProvider;
      model: string;
      ok: boolean;
      latencyMs: number;
      reply?: string;
      error?: string;
    }>;
    keyRotation: AdminAgentStatusResponse['keyRotation'];
  }>(res);
}

export async function apiSaveAdminEmailConfig(payload: {
  provider?: EmailProviderChoice;
  deliveryMethod?: EmailDeliveryMethod;
  appsScriptUrl?: string;
  appsScriptSecret?: string;
  senderName?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom?: string;
  skipVerify?: boolean;
}) {
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/admin/email-config'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ provider: 'smtp', ...payload }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError(
        'Email verification timed out. On Render free tier, use Google Apps Script (HTTPS) or check your SMTP host/port.',
        504
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  return parseResponse<{
    verified?: boolean;
    quotaRemaining?: number;
    emailConfig: EmailConfigPublicStatus;
    smtpConfigured: boolean;
    emailProvider: EmailDeliveryProvider;
    emailProviderLabel: string;
    smtpHost: string;
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiClearAdminEmailConfig() {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/email-config'), {
    method: 'DELETE',
    headers,
  });
  return parseResponse<{
    emailConfig: EmailConfigPublicStatus;
    smtpConfigured: boolean;
    emailProvider: EmailDeliveryProvider;
    emailProviderLabel: string;
    smtpHost: string;
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiTestAdminEmail(toEmail?: string) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/email-test'), {
    method: 'POST',
    headers,
    body: JSON.stringify(toEmail ? { toEmail } : {}),
  });
  return parseResponse<{
    ok: boolean;
    status: string;
    provider: EmailDeliveryProvider;
    providerLabel: string;
    toEmail: string;
    emailConfig: EmailConfigPublicStatus;
  }>(res);
}

export async function apiSaveAdminCronConfig(payload: { secret?: string; generate?: boolean }) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cron-config'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    ok: boolean;
    cronConfig: CronConfigPublicStatus;
    cronConfigured: boolean;
    revealedSecret: string;
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiClearAdminCronConfig() {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cron-config'), {
    method: 'DELETE',
    headers,
  });
  return parseResponse<{
    ok: boolean;
    cronConfig: CronConfigPublicStatus;
    cronConfigured: boolean;
    firestoreSync?: FirestoreSyncStatus;
  }>(res);
}

export async function apiRunAdminCronTest() {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/cron-test'), {
    method: 'POST',
    headers,
  });
  return parseResponse<{
    ok: boolean;
    skipped?: boolean;
    reason?: string;
    checkedJobs: number;
    purgedJobs: number;
    deletedApplications: number;
    deletedInterviews: number;
    deletedStatuses: number;
    purgedJobIds: string[];
    cronConfig: CronConfigPublicStatus;
    cronConfigured: boolean;
    serviceAccount?: AdminAgentStatusResponse['serviceAccount'];
  }>(res);
}

export async function apiValidateCompanyProfile(
  payload: import('../types').CompanyProfileFields
) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/company/profile/validate'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    ok: boolean;
    normalized: import('../types').CompanyProfileFields;
    completion: import('../types').CompanyCompletionResult & {
      sectionCompletion: Record<import('../types').CompanySectionKey, number>;
    };
    publicProjection: Record<string, unknown>;
  }>(res);
}

export type CompanyDecisionEmailType =
  | 'account_approved'
  | 'account_rejected'
  | 'account_suspended'
  | 'account_reactivated'
  | 'account_under_review'
  | 'account_review_cleared'
  | 'verification_approved'
  | 'verification_changes_requested'
  | 'verification_rejected'
  | 'verification_suspended'
  | 'verification_revoked';

export async function apiSendCompanyDecisionEmail(payload: {
  decision: CompanyDecisionEmailType;
  recipientEmail: string;
  companyName: string;
  contactName?: string;
  reason?: string;
  dashboardUrl?: string;
  trustGrantType?: 'profile_100' | 'profile_95' | 'admin_trust';
}) {
  const headers = await getAuthHeaders();
  const res = await fetch(apiUrl('/api/admin/company-decision-email'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseResponse<{
    ok: boolean;
    emailSent: boolean;
    smtpConfigured: boolean;
    emailProviderLabel: string;
    recipientEmail: string;
    error?: string;
  }>(res);
}

export async function apiNotifyAdminEvent(payload: {
  event: 'company_signup_pending' | 'verification_requested';
  companyName: string;
  contactEmail?: string;
  companyWebsite?: string;
  domainMatch?: boolean;
  websiteReachable?: boolean;
  adminUrl?: string;
}) {
  try {
    const headers = await getAuthHeaders();
    await fetch(apiUrl('/api/company/notify-admin'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  } catch {
    // Non-blocking alert — never interrupt onboarding or verification submission
  }
}
