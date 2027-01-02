import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  Building2,
  Check,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Menu,
  Minus,
  RefreshCw,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  db,
  generateSafeId,
  getEffectiveUserEmail,
  hashEmailKey,
  isUserEmailEffectivelyVerified,
  resolveUserStaffRole,
} from '../lib/firebase';
import {
  apiAddRuntimeApiKey,
  apiClearAdminCronConfig,
  apiClearAdminEmailConfig,
  apiClearUserAuthCache,
  apiDeleteRuntimeApiKey,
  apiFetchProviderModels,
  apiGetAdminAgentStatus,
  apiRunAdminCronTest,
  apiSaveAdminCronConfig,
  apiSaveAdminEmailConfig,
  apiSendCompanyDecisionEmail,
  apiTestAdminEmail,
  apiTestRotationPing,
  apiTestSingleAgent,
  apiUpdateAgentConfig,
  apiUpdateRotationStrategy,
  apiUpdateRuntimeApiKey,
  type AIProvider,
  type AdminAgentConfig,
  type AdminAgentStatusResponse,
  type AgentId,
  type EmailDeliveryMethod,
  type RotationScope,
} from '../lib/api';
import {
  SUPER_ADMIN_EMAIL,
  isBootstrapAdminEmail,
  type AccountActionLog,
  type AccountActionType,
  type AdminMemberRecord,
  type HiringHistoryRecord,
  type JobPost,
  type JobStatus,
  type RoleInviteRecord,
  type StaffRole,
  type SystemSettings,
  type UserProfile,
} from '../types';
import { getJobStageMeta, isJobEditable, isJobPipelineActive } from '../lib/workflow';
import {
  ACCOUNT_REACTIVATION_REASONS,
  ACCOUNT_SUSPENSION_REASONS,
  ACCOUNT_UNDER_REVIEW_REASONS,
  COMPANY_REJECTION_REASONS,
} from '../lib/companyProfile';
import { AdminCompanyVerificationTab } from './AdminCompanyVerificationTab';
import { RejectionReasonModal } from './RejectionReasonModal';

interface SuperAdminPanelProps {
  user: User;
  initialStaffRole?: StaffRole | null;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

type AdminTab =
  | 'users'
  | 'verification'
  | 'jobs'
  | 'keys'
  | 'agents'
  | 'email'
  | 'cron'
  | 'roles'
  | 'platform';
type LlmPlatformChoice = 'groq' | 'openrouter';

interface FreeModelRecommendation2026 {
  id: string;
  tag: string;
  note: string;
}

const LLM_PLATFORMS_2026: Array<{
  id: LlmPlatformChoice;
  provider: AIProvider;
  name: string;
  freeTier: string;
  keyHint: string;
  defaultBaseUrl: string;
  models: FreeModelRecommendation2026[];
}> = [
  {
    id: 'groq',
    provider: 'groq',
    name: 'Groq Cloud',
    freeTier: 'Free LPU · Fast Inference',
    keyHint: 'gsk_...',
    defaultBaseUrl: '',
    models: [
      { id: 'openai/gpt-oss-120b', tag: 'Best 2026 Free', note: '131K ctx · Strong JSON & reasoning' },
      { id: 'qwen/qwen3.8-27b', tag: 'Multilingual', note: '131K ctx · Clean CV & interview JSON' },
      { id: 'openai/gpt-oss-20b', tag: 'Ultra Fast', note: 'Low-latency 20B free tier' },
      { id: 'llama-3.3-70b-versatile', tag: 'Legacy', note: 'Use only if enabled on your key' },
    ],
  },
  {
    id: 'openrouter',
    provider: 'openai_compatible',
    name: 'OpenRouter LLM',
    freeTier: 'Free Router · 50–1,000 Req/Day',
    keyHint: 'sk-or-...',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    models: [
      { id: 'openrouter/free', tag: 'Best Auto-Router', note: 'Auto-picks best active :free model' },
      { id: 'nvidia/nemotron-3-ultra-550b-a55b:free', tag: 'Flagship Free', note: '550B MoE · Deep screening & grading' },
      { id: 'nvidia/nemotron-3.5-lightning:free', tag: 'Ultra Fast', note: 'Rapid free text generation' },
      { id: 'nvidia/nemotron-3.5-super-vl:free', tag: 'Free Vision', note: 'Supports scanned CVs & documents' },
    ],
  },
];

function generateAppsScriptSecret(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(24);
  if (typeof window === 'undefined' || !window.crypto?.getRandomValues) {
    throw new Error('Secure random generator is unavailable in this browser.');
  }
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function buildAppsScriptCode(secretValue: string): string {
  const safeSecret = (secretValue.trim() || 'REPLACE_WITH_YOUR_SAVED_SECRET')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  return [
    `const SECRET = "${safeSecret}";`,
    '',
    'function doPost(e) {',
    '  try {',
    '    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");',
    '    if (!data || data.secret !== SECRET) {',
    '      return jsonOut({ ok: false, error: "Invalid webhook secret." });',
    '    }',
    '    const senderEmail = Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail() || "";',
    '    const quotaRemaining = MailApp.getRemainingDailyQuota();',
    '    if (data.action === "verify") {',
    '      return jsonOut({ ok: true, senderEmail, quotaRemaining });',
    '    }',
    '    if (data.action === "send") {',
    '      const options = { name: data.senderName || "HireMe" };',
    '      if (data.htmlBody) options.htmlBody = data.htmlBody;',
    '      if (data.replyTo) options.replyTo = data.replyTo;',
    '      MailApp.sendEmail(data.to, data.subject, data.textBody || " ", options);',
    '      return jsonOut({ ok: true, senderEmail, quotaRemaining: quotaRemaining - 1 });',
    '    }',
    '    return jsonOut({ ok: false, error: "Unknown action." });',
    '  } catch (err) {',
    '    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });',
    '  }',
    '}',
    '',
    'function jsonOut(obj) {',
    '  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);',
    '}',
  ].join('\n');
}

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({
  user,
  initialStaffRole = null,
  onSignOut,
  onNavigate,
}) => {
  const currentEmail = getEffectiveUserEmail(user);
  const [resolvedRole, setResolvedRole] = useState<StaffRole | null>(
    initialStaffRole ?? (isUserEmailEffectivelyVerified(user) && isBootstrapAdminEmail(currentEmail) ? 'admin' : null)
  );
  const [checkingAuthRole, setCheckingAuthRole] = useState<boolean>(
    () => !(initialStaffRole || (isUserEmailEffectivelyVerified(user) && isBootstrapAdminEmail(currentEmail)))
  );
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [copiedDrawerField, setCopiedDrawerField] = useState('');
  const [agentStatus, setAgentStatus] = useState<AdminAgentStatusResponse | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [adminsList, setAdminsList] = useState<AdminMemberRecord[]>([]);
  const [roleInvites, setRoleInvites] = useState<RoleInviteRecord[]>([]);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('moderator');
  const [savingStaffRole, setSavingStaffRole] = useState(false);
  const [busyStaffKey, setBusyStaffKey] = useState<string | null>(null);
  const [allJobs, setAllJobs] = useState<JobPost[]>([]);
  const [allHistories, setAllHistories] = useState<HiringHistoryRecord[]>([]);
  const [settings, setSettings] = useState<{
    retentionHours: number;
    maxAppsPerJob: number;
    rotationStrategy: 'round_robin' | 'least_used' | 'failover';
    allowPublicSignups: boolean;
    aiProvider: AIProvider;
    aiModel: string;
    aiBaseUrl: string;
  }>({
    retentionHours: 24,
    maxAppsPerJob: 100,
    rotationStrategy: 'round_robin',
    allowPublicSignups: true,
    aiProvider: 'groq',
    aiModel: 'openai/gpt-oss-120b',
    aiBaseUrl: 'https://openrouter.ai/api/v1',
  });

  const [platformChoice, setPlatformChoice] = useState<LlmPlatformChoice>('groq');
  const [newKeyProvider, setNewKeyProvider] = useState<AIProvider>('groq');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newKeyModel, setNewKeyModel] = useState('openai/gpt-oss-120b');
  const [newKeyBaseUrl, setNewKeyBaseUrl] = useState('');
  const [autoFixedNote, setAutoFixedNote] = useState('');
  const [modelManuallyEdited, setModelManuallyEdited] = useState(false);
  const [fetchedModelsByProvider, setFetchedModelsByProvider] = useState<
    Partial<Record<AIProvider, string[]>>
  >({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [addingKey, setAddingKey] = useState(false);

  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [editSlotDraft, setEditSlotDraft] = useState<{
    label: string;
    model: string;
    baseUrl: string;
  } | null>(null);
  const [savingSlotId, setSavingSlotId] = useState<string | null>(null);
  const [deletingSlotId, setDeletingSlotId] = useState<string | null>(null);

  const [emailDeliveryMethodInput, setEmailDeliveryMethodInput] = useState<EmailDeliveryMethod>('apps_script');
  const [appsScriptUrlInput, setAppsScriptUrlInput] = useState('');
  const [appsScriptSecretInput, setAppsScriptSecretInput] = useState(() => generateAppsScriptSecret());
  const [showAppsScriptSecret, setShowAppsScriptSecret] = useState(false);
  const [copiedAppsScriptCode, setCopiedAppsScriptCode] = useState(false);
  const [emailSenderNameInput, setEmailSenderNameInput] = useState('HireMe');
  const [emailSmtpHostInput, setEmailSmtpHostInput] = useState('smtp.gmail.com');
  const [emailSmtpPortInput, setEmailSmtpPortInput] = useState(587);
  const [emailSmtpUserInput, setEmailSmtpUserInput] = useState(currentEmail);
  const [emailSmtpPassInput, setEmailSmtpPassInput] = useState('');
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [emailTestRecipient, setEmailTestRecipient] = useState(currentEmail);
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);
  const [emailSaveResult, setEmailSaveResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingEmailConfig, setTestingEmailConfig] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [editingAgentId, setEditingAgentId] = useState<AgentId | null>(null);
  const [agentDraft, setAgentDraft] = useState<{
    providerOverride: AIProvider | '';
    modelOverride: string;
    temperature: number;
    systemInstruction: string;
  } | null>(null);
  const [savingAgentId, setSavingAgentId] = useState<AgentId | null>(null);
  const [testingAgentId, setTestingAgentId] = useState<AgentId | null>(null);
  const [testingAllAgents, setTestingAllAgents] = useState(false);
  const [agentTestResults, setAgentTestResults] = useState<Record<string, string>>({});
  const [showEmailForm, setShowEmailForm] = useState(false);

  const [showCronForm, setShowCronForm] = useState(false);
  const [cronSecretInput, setCronSecretInput] = useState('');
  const [showCronSecret, setShowCronSecret] = useState(false);
  const [revealedCronSecret, setRevealedCronSecret] = useState('');
  const [savingCronConfig, setSavingCronConfig] = useState(false);
  const [cronSaveResult, setCronSaveResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingCron, setTestingCron] = useState(false);
  const [cronTestResult, setCronTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCronField, setCopiedCronField] = useState<string>('');

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<
    'all' | 'active' | 'pending_review' | 'under_review' | 'rejected' | 'suspended' | 'admins'
  >('all');
  const [busyUserUid, setBusyUserUid] = useState<string | null>(null);
  const [removeTargetUser, setRemoveTargetUser] = useState<UserProfile | null>(null);
  const [removeCascadeArchive, setRemoveCascadeArchive] = useState(true);
  const [inspectedUser, setInspectedUser] = useState<UserProfile | null>(null);
  const [accountHistory, setAccountHistory] = useState<AccountActionLog[]>([]);
  const [loadingAccountHistory, setLoadingAccountHistory] = useState(false);
  const [editCompanyName, setEditCompanyName] = useState('');
  const [rejectTargetUser, setRejectTargetUser] = useState<UserProfile | null>(null);
  const [rejectError, setRejectError] = useState('');
  const [underReviewTargetUser, setUnderReviewTargetUser] = useState<UserProfile | null>(null);
  const [underReviewError, setUnderReviewError] = useState('');
  const [statusModalTarget, setStatusModalTarget] = useState<{
    user: UserProfile;
    mode: 'suspend' | 'reactivate';
  } | null>(null);
  const [statusModalError, setStatusModalError] = useState('');

  const [jobSearch, setJobSearch] = useState('');
  const [jobStatusFilter, setJobStatusFilter] = useState<'all' | JobStatus>('all');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [confirmPurgeJobId, setConfirmPurgeJobId] = useState<string | null>(null);
  const autoPurgedJobIdsRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [pingResult, setPingResult] = useState<string>('');
  const [pingOk, setPingOk] = useState<boolean>(true);
  const [rotationTestResults, setRotationTestResults] = useState<
    Array<{ slotId: string; provider: AIProvider; model: string; ok: boolean; latencyMs: number; error?: string }>
  >([]);
  const [pinging, setPinging] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    setCheckingAuthRole(true);
    void resolveUserStaffRole(user)
      .then((role) => {
        if (!mounted) return;
        setResolvedRole(role);
      })
      .finally(() => {
        if (mounted) setCheckingAuthRole(false);
      });
    return () => {
      mounted = false;
    };
  }, [user]);

  const isAdminUser = isUserEmailEffectivelyVerified(user) && resolvedRole === 'admin';
  const isModeratorUser = isUserEmailEffectivelyVerified(user) && resolvedRole === 'moderator';
  const isAuthorized = isUserEmailEffectivelyVerified(user) && (isAdminUser || isModeratorUser);

  const loadAllAdminData = useCallback(async () => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [statusData, settingsSnap] = await Promise.all([
        isAdminUser ? apiGetAdminAgentStatus() : Promise.resolve(null),
        getDoc(doc(db, 'system_settings', 'global')),
      ]);

      setAgentStatus(statusData);
      if (statusData) {
        const initialProvider: AIProvider =
          statusData.keyRotation.provider === 'openai_compatible' ? 'openai_compatible' : 'groq';
        setNewKeyProvider(initialProvider);
        setPlatformChoice(initialProvider === 'openai_compatible' ? 'openrouter' : 'groq');
        setNewKeyBaseUrl(initialProvider === 'openai_compatible' ? 'https://openrouter.ai/api/v1' : '');
        setModelManuallyEdited(false);
        setNewKeyModel(getDefaultModelForProvider(initialProvider, statusData));
        if (!statusData.smtpConfigured) {
          setShowEmailForm(true);
        }
        if (statusData.emailConfig) {
          const ec = statusData.emailConfig;
          const activeMethod: EmailDeliveryMethod =
            ec.configured && ec.deliveryMethod === 'smtp' ? 'smtp' : 'apps_script';
          setEmailDeliveryMethodInput(activeMethod);
          setAppsScriptUrlInput(ec.appsScriptUrl || '');
          if (ec.configured && ec.deliveryMethod === 'apps_script') {
            setAppsScriptSecretInput('');
          }
          setEmailSmtpHostInput(
            ec.smtpHost && ec.smtpHost !== 'script.google.com' ? ec.smtpHost : 'smtp.gmail.com'
          );
          setEmailSmtpPortInput(ec.smtpPort === 465 ? 465 : 587);
          setEmailSmtpUserInput(ec.smtpUser || currentEmail || '');
          setEmailSenderNameInput(ec.senderName || 'HireMe');
        }
      }

      let resolvedProvider: AIProvider =
        statusData?.keyRotation.provider === 'openai_compatible' ? 'openai_compatible' : 'groq';
      let resolvedModel =
        statusData?.keyRotation.model ||
        (resolvedProvider === 'openai_compatible' ? 'openrouter/free' : 'openai/gpt-oss-120b');
      let resolvedBaseUrl = statusData?.keyRotation.customBaseUrl || 'https://openrouter.ai/api/v1';
      let resolvedStrategy = statusData?.keyRotation.strategy || 'round_robin';

      if (settingsSnap.exists()) {
        const s = settingsSnap.data() as SystemSettings;
        resolvedStrategy = s.rotationStrategy || resolvedStrategy;
        if (s.aiProvider === 'groq' || s.aiProvider === 'openai_compatible') {
          resolvedProvider = s.aiProvider;
          if (s.aiModel && isModelCompatibleWithProvider(s.aiModel, resolvedProvider)) {
            resolvedModel = s.aiModel;
          }
        }
        resolvedBaseUrl = 'https://openrouter.ai/api/v1';

        setSettings({
          retentionHours: s.retentionHours,
          maxAppsPerJob: s.maxAppsPerJob,
          rotationStrategy: resolvedStrategy,
          allowPublicSignups: s.allowPublicSignups,
          aiProvider: resolvedProvider,
          aiModel: resolvedModel,
          aiBaseUrl: resolvedBaseUrl,
        });
      } else {
        setSettings((prev) => ({
          ...prev,
          rotationStrategy: resolvedStrategy,
          aiProvider: resolvedProvider,
          aiModel: resolvedModel,
          aiBaseUrl: resolvedBaseUrl,
        }));
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to load Super Admin console.',
      });
    } finally {
      setLoading(false);
    }
  }, [isAuthorized, isAdminUser]);

  useEffect(() => {
    void loadAllAdminData();
  }, [loadAllAdminData]);

  // Real-time Firestore listeners so new company signups, jobs, archives & staff changes appear live
  useEffect(() => {
    if (!isAuthorized) return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(150)),
      (snap) => {
        setUsersList(
          snap.docs
            .map((d) => d.data() as UserProfile)
            .sort((a, b) => {
              if (a.verificationStatus === 'pending_review' && b.verificationStatus !== 'pending_review') return -1;
              if (b.verificationStatus === 'pending_review' && a.verificationStatus !== 'pending_review') return 1;
              return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
            })
        );
      },
      (err) => console.warn('Live admin users sync warning:', err.message)
    );

    const unsubJobs = onSnapshot(
      query(collection(db, 'jobs'), limit(150)),
      (snap) => {
        setAllJobs(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
        );
      },
      (err) => console.warn('Live admin jobs sync warning:', err.message)
    );

    const unsubHistories = onSnapshot(
      query(collection(db, 'hiring_histories'), limit(100)),
      (snap) => {
        setAllHistories(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
            .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
        );
      },
      (err) => console.warn('Live admin histories sync warning:', err.message)
    );

    const unsubAdmins = isAdminUser
      ? onSnapshot(
          query(collection(db, 'admins'), limit(100)),
          (snap) => setAdminsList(snap.docs.map((d) => d.data() as AdminMemberRecord)),
          (err) => console.warn('Live admins sync warning:', err.message)
        )
      : () => undefined;

    const unsubInvites = isAdminUser
      ? onSnapshot(
          query(collection(db, 'role_invites'), limit(100)),
          (snap) =>
            setRoleInvites(
              snap.docs
                .map((d) => ({ id: d.id, ...(d.data() as Omit<RoleInviteRecord, 'id'>) }))
                .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0))
            ),
          (err) => console.warn('Live role invites sync warning:', err.message)
        )
      : () => undefined;

    return () => {
      unsubUsers();
      unsubJobs();
      unsubHistories();
      unsubAdmins();
      unsubInvites();
    };
  }, [isAuthorized, isAdminUser]);

  // Keep open company inspector drawer synced with live user updates
  useEffect(() => {
    if (!inspectedUser) return;
    const latest = usersList.find((u) => u.uid === inspectedUser.uid);
    if (!latest) {
      setInspectedUser(null);
    } else if (latest !== inspectedUser) {
      setInspectedUser(latest);
    }
  }, [usersList, inspectedUser]);

  const staffRoleByEmail = useMemo(() => {
    const map = new Map<string, StaffRole>();
    for (const inv of roleInvites) {
      if (inv.email) map.set(inv.email.toLowerCase(), inv.role);
    }
    for (const adm of adminsList) {
      if (adm.email) {
        map.set(adm.email.toLowerCase(), adm.role === 'moderator' ? 'moderator' : 'admin');
      }
    }
    return map;
  }, [roleInvites, adminsList]);

  const getUserStaffBadge = useCallback(
    (u: UserProfile): StaffRole | null => {
      const emailLower = (u.email || '').trim().toLowerCase();
      if (isBootstrapAdminEmail(emailLower)) return 'admin';
      const byUid = adminsList.find((a) => a.uid === u.uid);
      if (byUid) return byUid.role === 'moderator' ? 'moderator' : 'admin';
      return staffRoleByEmail.get(emailLower) || null;
    },
    [adminsList, staffRoleByEmail]
  );

  const getAccountBucket = useCallback(
    (u: UserProfile): 'pending_review' | 'rejected' | 'suspended' | 'under_review' | 'active' => {
      if (u.verificationStatus === 'pending_review') return 'pending_review';
      if (u.verificationStatus === 'rejected') return 'rejected';
      if (u.status === 'suspended') return 'suspended';
      if (u.verificationStatus === 'under_review') return 'under_review';
      return 'active';
    },
    []
  );

  const userCounts = useMemo(() => {
    let active = 0;
    let under_review = 0;
    let suspended = 0;
    let pending_review = 0;
    let rejected = 0;
    let admins = 0;
    for (const u of usersList) {
      const bucket = getAccountBucket(u);
      if (bucket === 'pending_review') pending_review += 1;
      else if (bucket === 'rejected') rejected += 1;
      else if (bucket === 'suspended') suspended += 1;
      else if (bucket === 'under_review') under_review += 1;
      else active += 1;
      if (getUserStaffBadge(u)) admins += 1;
    }
    return { all: usersList.length, active, under_review, suspended, pending_review, rejected, admins };
  }, [usersList, getUserStaffBadge, getAccountBucket]);

  const jobCountByCompanyId = useMemo(() => {
    const map = new Map<string, number>();
    for (const j of allJobs) {
      map.set(j.companyId, (map.get(j.companyId) || 0) + 1);
    }
    return map;
  }, [allJobs]);

  const duplicateCompanySignals = useMemo(() => {
    const nameCounts = new Map<string, number>();
    const hostCounts = new Map<string, number>();
    const normHost = (raw?: string) => {
      if (!raw) return '';
      try {
        const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
        return parsed.hostname.toLowerCase().replace(/^www\./, '');
      } catch {
        return '';
      }
    };
    for (const u of usersList) {
      const nameKey = (u.companyName || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (nameKey.length >= 3) nameCounts.set(nameKey, (nameCounts.get(nameKey) || 0) + 1);
      const host = normHost(u.companyWebsite);
      if (host) hostCounts.set(host, (hostCounts.get(host) || 0) + 1);
    }
    const map = new Map<string, string>();
    for (const u of usersList) {
      const reasons: string[] = [];
      const nameKey = (u.companyName || '').trim().toLowerCase().replace(/\s+/g, ' ');
      const host = normHost(u.companyWebsite);
      if (nameKey.length >= 3 && (nameCounts.get(nameKey) || 0) > 1) {
        reasons.push('duplicate name');
      }
      if (host && (hostCounts.get(host) || 0) > 1) {
        reasons.push('duplicate domain');
      }
      if (reasons.length > 0) map.set(u.uid, reasons.join(' · '));
    }
    return map;
  }, [usersList]);

  const userSearchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of usersList) {
      map.set(
        u.uid,
        `${u.companyName || ''} ${u.displayName || ''} ${u.email || ''} ${u.country || ''}`.toLowerCase()
      );
    }
    return map;
  }, [usersList]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return usersList.filter((u) => {
      const bucket = getAccountBucket(u);
      if (userFilter === 'pending_review' && bucket !== 'pending_review') return false;
      if (userFilter === 'under_review' && bucket !== 'under_review') return false;
      if (userFilter === 'rejected' && bucket !== 'rejected') return false;
      if (userFilter === 'active' && bucket !== 'active') return false;
      if (userFilter === 'suspended' && bucket !== 'suspended') return false;
      if (userFilter === 'admins' && !getUserStaffBadge(u)) return false;
      if (!q) return true;
      return (userSearchIndex.get(u.uid) || '').includes(q);
    });
  }, [usersList, userFilter, userSearch, getUserStaffBadge, userSearchIndex, getAccountBucket]);

  useEffect(() => {
    if (!inspectedUser?.uid) {
      setAccountHistory([]);
      setLoadingAccountHistory(false);
      return;
    }
    setLoadingAccountHistory(true);
    const historyQuery = query(
      collection(db, 'users', inspectedUser.uid, 'account_history'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const unsub = onSnapshot(
      historyQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AccountActionLog, 'id'>),
        }));
        setAccountHistory(rows);
        setLoadingAccountHistory(false);
      },
      () => {
        setAccountHistory([]);
        setLoadingAccountHistory(false);
      }
    );
    return () => unsub();
  }, [inspectedUser?.uid]);

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    return allJobs.filter((j) => {
      if (jobStatusFilter !== 'all' && j.status !== jobStatusFilter) return false;
      if (!q) return true;
      return (
        (j.title || '').toLowerCase().includes(q) ||
        (j.companyName || '').toLowerCase().includes(q) ||
        (j.department || '').toLowerCase().includes(q)
      );
    });
  }, [allJobs, jobSearch, jobStatusFilter]);

  const isModelCompatibleWithProvider = (model: string, provider: AIProvider): boolean => {
    const low = (model || '').trim().toLowerCase();
    if (!low) return false;
    if (provider === 'groq') {
      if (low.startsWith('gemini-') || low.includes('models/gemini')) return false;
      if (/^(gpt-4|gpt-3\.5|o1-|o3-|o4-|claude-)/i.test(low)) return false;
      return true;
    }
    if (provider === 'gemini') {
      if (low.includes('/') || /(llama|qwen|mixtral|mistral|deepseek|gpt-|o1-|o3-|o4-|claude-)/i.test(low)) {
        return false;
      }
      return true;
    }
    if (low.startsWith('gemini-') && !low.includes('/')) return false;
    return true;
  };

  const getDefaultModelForProvider = (
    provider: AIProvider,
    statusOverride?: AdminAgentStatusResponse | null
  ): string => {
    const fallbackDefault =
      provider === 'openai_compatible' ? 'openrouter/free' : 'openai/gpt-oss-120b';
    const candidate =
      (statusOverride ?? agentStatus)?.keyRotation.providers.find((p) => p.id === provider)
        ?.defaultModel || fallbackDefault;
    return isModelCompatibleWithProvider(candidate, provider) ? candidate : fallbackDefault;
  };

  const sanitizeKeyInput = (raw: string): string => {
    let cleaned = (raw || '').trim();
    cleaned = cleaned.replace(/^bearer\s+/i, '').trim();
    cleaned = cleaned.replace(/^["'`]+|["'`]+$/g, '').trim();
    return cleaned.replace(/\s+/g, '');
  };

  const handleFetchModels = useCallback(
    async (provider: AIProvider, apiKey?: string, baseUrl?: string, silent = true) => {
      setFetchingModels(true);
      try {
        const res = await apiFetchProviderModels({
          provider,
          apiKey: apiKey?.trim() || undefined,
          baseUrl: baseUrl?.trim() || undefined,
        });
        setFetchedModelsByProvider((prev) => ({ ...prev, [provider]: res.models }));
        if (!silent && res.source === 'live' && res.models.length > 0) {
          setNotice({
            type: 'info',
            text: `Loaded ${res.models.length} live models from ${provider.toUpperCase()}.`,
          });
        }
      } catch (err) {
        if (!silent) {
          setNotice({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to fetch models.',
          });
        }
      } finally {
        setFetchingModels(false);
      }
    },
    []
  );

  // Auto-fetch live model suggestions whenever a valid-length key is pasted/typed or provider changes on Keys tab
  useEffect(() => {
    if (!isAuthorized || !isAdminUser || activeTab !== 'keys') return;
    const trimmedKey = sanitizeKeyInput(newKeyValue);
    const timer = window.setTimeout(() => {
      if (trimmedKey.length >= 20) {
        void handleFetchModels(newKeyProvider, trimmedKey, newKeyBaseUrl, true);
      } else if (!fetchedModelsByProvider[newKeyProvider]?.length) {
        void handleFetchModels(newKeyProvider, undefined, newKeyBaseUrl, true);
      }
    }, trimmedKey.length >= 20 ? 350 : 50);
    return () => window.clearTimeout(timer);
  }, [
    activeTab,
    isAuthorized,
    isAdminUser,
    newKeyProvider,
    newKeyValue,
    newKeyBaseUrl,
    fetchedModelsByProvider,
    handleFetchModels,
  ]);

  const handlePlatformChoiceChange = (choice: LlmPlatformChoice) => {
    const preset = LLM_PLATFORMS_2026.find((p) => p.id === choice) || LLM_PLATFORMS_2026[0];
    setPlatformChoice(choice);
    setNewKeyProvider(preset.provider);
    setNewKeyBaseUrl(preset.defaultBaseUrl);
    setModelManuallyEdited(false);
    setNewKeyModel(preset.models[0].id);
    setAutoFixedNote('');
  };

  const handleKeyInputChange = (raw: string) => {
    const cleaned = sanitizeKeyInput(raw);
    setNewKeyValue(cleaned);

    if (cleaned.startsWith('AIza') || cleaned.startsWith('csk-')) {
      setAutoFixedNote('Only Groq (gsk_...) and OpenRouter (sk-or-...) API keys are supported.');
      return;
    }

    let detectedChoice: LlmPlatformChoice | null = null;
    let detectedProvider: AIProvider | null = null;
    let detectedBaseUrl = newKeyBaseUrl;
    let detectedModel = '';

    if (cleaned.startsWith('gsk_')) {
      detectedChoice = 'groq';
      detectedProvider = 'groq';
      detectedBaseUrl = '';
      detectedModel = 'openai/gpt-oss-120b';
    } else if (cleaned.startsWith('sk-or-')) {
      detectedChoice = 'openrouter';
      detectedProvider = 'openai_compatible';
      detectedBaseUrl = 'https://openrouter.ai/api/v1';
      detectedModel = 'openrouter/free';
    }

    if (detectedChoice && detectedProvider) {
      const switchedPlatform = detectedChoice !== platformChoice || detectedProvider !== newKeyProvider;
      if (switchedPlatform) {
        const label = LLM_PLATFORMS_2026.find((p) => p.id === detectedChoice)?.name || detectedChoice;
        setPlatformChoice(detectedChoice);
        setNewKeyProvider(detectedProvider);
        setNewKeyBaseUrl(detectedBaseUrl);
        setModelManuallyEdited(false);
        setNewKeyModel(detectedModel);
        setAutoFixedNote(`Detected ${label} key and switched your model to ${detectedModel}.`);
      } else if (!modelManuallyEdited || !isModelCompatibleWithProvider(newKeyModel, detectedProvider)) {
        setModelManuallyEdited(false);
        setNewKeyModel(detectedModel || getDefaultModelForProvider(detectedProvider));
        setAutoFixedNote('');
      } else {
        setAutoFixedNote('');
      }
    } else {
      setAutoFixedNote('');
    }
  };

  const handleToggleSlot = async (slotId: string, currentlyEnabled: boolean) => {
    try {
      const res = await apiUpdateRotationStrategy({
        toggleSlotId: slotId,
        enabled: !currentlyEnabled,
      });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to toggle key.' });
    }
  };

  const handleChangeStrategy = async (strategy: 'round_robin' | 'least_used' | 'failover') => {
    try {
      const res = await apiUpdateRotationStrategy({ strategy });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setSettings((prev) => ({ ...prev, rotationStrategy: strategy }));
      setNotice({ type: 'info', text: `Key rotation switched to ${strategy.replace('_', ' ')}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update rotation.' });
    }
  };

  const handleChangeRotationScope = async (rotationScope: RotationScope) => {
    try {
      const res = await apiUpdateRotationStrategy({ rotationScope });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setNotice({
        type: 'info',
        text:
          rotationScope === 'unified'
            ? 'All active keys across providers now rotate together.'
            : 'Rotation restricted to the active provider only.',
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update rotation scope.' });
    }
  };

  const handleResetCooldowns = async () => {
    try {
      const res = await apiUpdateRotationStrategy({ resetCooldowns: true });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      setNotice({ type: 'info', text: 'Cleared temporary rate-limit cooldowns on all keys.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to reset cooldowns.' });
    }
  };

  const handleTestRotation = async () => {
    setPinging(true);
    setPingResult('');
    setPingOk(true);
    setRotationTestResults([]);
    try {
      const res = await apiTestRotationPing(true);
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      if (res.results && res.results.length > 0) {
        setRotationTestResults(res.results);
      }
      setPingOk(Boolean(res.ok));
      setPingResult(
        `${res.reply} · Primary test: ${res.usedProvider} / ${res.usedModel} (${res.latencyMs}ms)`
      );
    } catch (err) {
      setPingOk(false);
      setPingResult(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setPinging(false);
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await setDoc(doc(db, 'system_settings', 'global'), {
        retentionHours: Math.max(1, Math.min(168, settings.retentionHours)),
        maxAppsPerJob: Math.max(5, Math.min(500, settings.maxAppsPerJob)),
        rotationStrategy: settings.rotationStrategy,
        allowPublicSignups: settings.allowPublicSignups,
        aiProvider: settings.aiProvider,
        aiModel: settings.aiModel.trim(),
        aiBaseUrl: settings.aiBaseUrl.trim(),
        updatedAt: serverTimestamp(),
      });
      await apiUpdateRotationStrategy({
        strategy: settings.rotationStrategy,
      });
      setNotice({ type: 'info', text: 'Platform policies saved.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to save platform settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddRuntimeKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedKey = sanitizeKeyInput(newKeyValue);
    if (!cleanedKey) {
      setNotice({ type: 'error', text: 'Paste an API key first.' });
      return;
    }
    const chosenModel = isModelCompatibleWithProvider(newKeyModel, newKeyProvider)
      ? newKeyModel.trim()
      : getDefaultModelForProvider(newKeyProvider);
    setAddingKey(true);
    try {
      const res = await apiAddRuntimeApiKey({
        provider: newKeyProvider,
        apiKey: cleanedKey,
        model: chosenModel,
        baseUrl:
          newKeyProvider === 'openai_compatible'
            ? newKeyBaseUrl.trim() || undefined
            : undefined,
      });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setNewKeyValue('');
      setAutoFixedNote('');
      setModelManuallyEdited(false);
      setNotice({
        type: 'info',
        text:
          res.warning ||
          `Verified & saved ${res.slot.provider.toUpperCase()} key (${res.slot.model}). Ready for rotation.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to add API key.',
      });
    } finally {
      setAddingKey(false);
    }
  };

  const handleSaveSlotEdit = async (slotId: string) => {
    if (!editSlotDraft) return;
    setSavingSlotId(slotId);
    try {
      const res = await apiUpdateRuntimeApiKey(slotId, {
        label: editSlotDraft.label.trim() || undefined,
        model: editSlotDraft.model.trim() || undefined,
        baseUrl: editSlotDraft.baseUrl.trim(),
      });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setEditingSlotId(null);
      setEditSlotDraft(null);
      setNotice({ type: 'info', text: `Updated key settings (${res.slot.model}).` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update API key.',
      });
    } finally {
      setSavingSlotId(null);
    }
  };

  const handleDeleteRuntimeKey = async (slotId: string) => {
    setDeletingSlotId(slotId);
    try {
      const res = await apiDeleteRuntimeApiKey(slotId);
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      if (editingSlotId === slotId) {
        setEditingSlotId(null);
        setEditSlotDraft(null);
      }
      setNotice({ type: 'info', text: 'Deleted API key from rotation pool & Firebase.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove API key.',
      });
    } finally {
      setDeletingSlotId(null);
    }
  };

  const handleCopyAppsScriptCode = async () => {
    const code = buildAppsScriptCode(appsScriptSecretInput);
    try {
      await navigator.clipboard.writeText(code);
      setCopiedAppsScriptCode(true);
      window.setTimeout(() => setCopiedAppsScriptCode(false), 2500);
    } catch {
      setEmailSaveResult({
        ok: false,
        text: 'Clipboard copy was blocked by the browser. Expand the Code.gs preview below and copy it manually.',
      });
    }
  };

  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailSaveResult(null);
    setEmailTestResult(null);

    const senderDisplayName = emailSenderNameInput.trim() || 'HireMe';

    if (emailDeliveryMethodInput === 'apps_script') {
      const scriptUrl = appsScriptUrlInput.trim();
      const scriptSecret = appsScriptSecretInput.trim();
      const optionalGmail = emailSmtpUserInput.trim();
      const hasExistingScriptSecret = Boolean(
        agentStatus?.emailConfig?.configured &&
          agentStatus.emailConfig.deliveryMethod === 'apps_script'
      );

      if (
        !scriptUrl ||
        !/^https:\/\/script\.google\.com\/macros\/(?:u\/\d+\/)?s\/[a-zA-Z0-9_-]{10,200}\/exec$/.test(
          scriptUrl
        )
      ) {
        const msg =
          'Enter a valid Google Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).';
        setEmailSaveResult({ ok: false, text: msg });
        setNotice({ type: 'error', text: msg });
        return;
      }

      if (!scriptSecret && !hasExistingScriptSecret) {
        const msg =
          'Enter a Webhook Secret (at least 8 characters) matching the SECRET inside your Code.gs script.';
        setEmailSaveResult({ ok: false, text: msg });
        setNotice({ type: 'error', text: msg });
        return;
      }

      if (scriptSecret && scriptSecret.length < 8) {
        const msg = 'Webhook Secret must be at least 8 characters long.';
        setEmailSaveResult({ ok: false, text: msg });
        setNotice({ type: 'error', text: msg });
        return;
      }

      if (optionalGmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(optionalGmail)) {
        const msg = 'Sender Gmail Address is invalid. Leave it blank to auto-detect or enter a valid email.';
        setEmailSaveResult({ ok: false, text: msg });
        setNotice({ type: 'error', text: msg });
        return;
      }

      setSavingEmailConfig(true);
      try {
        const res = await apiSaveAdminEmailConfig({
          provider: 'smtp',
          deliveryMethod: 'apps_script',
          appsScriptUrl: scriptUrl,
          appsScriptSecret: scriptSecret,
          senderName: senderDisplayName,
          smtpUser: optionalGmail || undefined,
          smtpFrom: optionalGmail || undefined,
        });
        setAgentStatus((prev) =>
          prev
            ? {
                ...prev,
                emailConfig: res.emailConfig,
                smtpConfigured: res.smtpConfigured,
                emailProvider: res.emailProvider,
                emailProviderLabel: res.emailProviderLabel,
                smtpHost: res.smtpHost,
                ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
              }
            : prev
        );
        if (res.emailConfig.appsScriptUrl) {
          setAppsScriptUrlInput(res.emailConfig.appsScriptUrl);
        }
        if (res.emailConfig.senderEmail) {
          setEmailSmtpUserInput(res.emailConfig.senderEmail);
          if (!emailTestRecipient.trim()) {
            setEmailTestRecipient(res.emailConfig.senderEmail);
          }
        }
        setAppsScriptSecretInput('');
        setShowAppsScriptSecret(false);
        const quotaNote =
          typeof res.quotaRemaining === 'number'
            ? ` Daily Gmail quota remaining: ${res.quotaRemaining}.`
            : '';
        const syncWarning = res.firestoreSync?.warning ? ` (${res.firestoreSync.warning})` : '';
        const successMsg = res.verified
          ? `Google Apps Script verified & activated${res.emailConfig.senderEmail ? ` (${res.emailConfig.senderEmail})` : ''}.${quotaNote} Click Send Test Email to confirm inbox delivery.${syncWarning}`
          : `Google Apps Script saved: ${res.emailConfig.providerLabel}.${syncWarning}`;
        setEmailSaveResult({ ok: true, text: successMsg });
        setNotice({ type: 'info', text: successMsg });
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : 'Unable to verify or save Google Apps Script relay.';
        setEmailSaveResult({ ok: false, text: errorMsg });
        setNotice({ type: 'error', text: errorMsg });
      } finally {
        setSavingEmailConfig(false);
      }
      return;
    }

    const gmailUser = emailSmtpUserInput.trim();
    const normalizedPass = emailSmtpPassInput
      .replace(/[\s\u200B-\u200D\uFEFF\u00A0]+/g, '')
      .trim();
    const hasExistingPass = Boolean(
      agentStatus?.emailConfig?.configured && agentStatus.emailConfig.deliveryMethod !== 'apps_script'
    );

    if (!gmailUser || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(gmailUser)) {
      const msg = 'Enter a valid Gmail or Google Workspace email address (e.g. yourname@gmail.com).';
      setEmailSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
      return;
    }

    if (!normalizedPass && !hasExistingPass) {
      const msg =
        'Enter your 16-character Google App Password (from myaccount.google.com/apppasswords) before clicking Save & Verify.';
      setEmailSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
      return;
    }

    if (normalizedPass && normalizedPass.length < 8) {
      const msg =
        'Google App Passwords must be 16 characters (spaces are removed automatically). Do not use your regular Gmail login password.';
      setEmailSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
      return;
    }

    setSavingEmailConfig(true);
    try {
      const res = await apiSaveAdminEmailConfig({
        provider: 'smtp',
        deliveryMethod: 'smtp',
        smtpHost: emailSmtpHostInput.trim() || 'smtp.gmail.com',
        smtpPort: Number(emailSmtpPortInput) || 587,
        smtpUser: gmailUser,
        smtpPass: normalizedPass,
        smtpFrom: gmailUser,
        senderName: senderDisplayName,
      });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              emailConfig: res.emailConfig,
              smtpConfigured: res.smtpConfigured,
              emailProvider: res.emailProvider,
              emailProviderLabel: res.emailProviderLabel,
              smtpHost: res.smtpHost,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      if (!emailTestRecipient.trim()) {
        setEmailTestRecipient(res.emailConfig.senderEmail || gmailUser);
      }
      setEmailSmtpPassInput('');
      setShowSmtpPass(false);
      const syncWarning = res.firestoreSync?.warning ? ` (${res.firestoreSync.warning})` : '';
      const successMsg = res.verified
        ? `Google Mail SMTP verified & activated (${res.emailConfig.senderEmail}). You can now click Send Test Email below.${syncWarning}`
        : `Google Mail SMTP saved: ${res.emailConfig.providerLabel}.${syncWarning}`;
      setEmailSaveResult({ ok: true, text: successMsg });
      setNotice({ type: 'info', text: successMsg });
    } catch (err) {
      const errorMsg =
        err instanceof Error ? err.message : 'Unable to verify or save Google Mail SMTP configuration.';
      setEmailSaveResult({ ok: false, text: errorMsg });
      setNotice({ type: 'error', text: errorMsg });
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleClearEmailConfig = async () => {
    setSavingEmailConfig(true);
    setEmailSaveResult(null);
    setEmailTestResult(null);
    try {
      const res = await apiClearAdminEmailConfig();
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              emailConfig: res.emailConfig,
              smtpConfigured: res.smtpConfigured,
              emailProvider: res.emailProvider,
              emailProviderLabel: res.emailProviderLabel,
              smtpHost: res.smtpHost,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setAppsScriptUrlInput('');
      setAppsScriptSecretInput(generateAppsScriptSecret());
      const msg = 'Disconnected Admin Panel email delivery override.';
      setEmailSaveResult({ ok: true, text: msg });
      setNotice({ type: 'info', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reset email configuration.';
      setEmailSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleSendTestEmail = async () => {
    setTestingEmailConfig(true);
    setEmailTestResult(null);
    try {
      const res = await apiTestAdminEmail(emailTestRecipient.trim() || undefined);
      setEmailTestResult({
        ok: true,
        text: `Test email sent to ${res.toEmail} via ${res.providerLabel}.`,
      });
    } catch (err) {
      setEmailTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Test email delivery failed.',
      });
    } finally {
      setTestingEmailConfig(false);
    }
  };

  const handleCopyCronText = (field: string, value: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedCronField(field);
      setTimeout(() => setCopiedCronField((prev) => (prev === field ? '' : prev)), 1800);
    });
  };

  const handleSaveCronConfig = async (options?: { generate?: boolean }) => {
    const shouldGenerate = Boolean(options?.generate);
    const trimmed = cronSecretInput.trim();
    if (!shouldGenerate && (trimmed.length < 24 || /\s/.test(trimmed))) {
      setCronSaveResult({
        ok: false,
        text: 'Enter a cron secret of at least 24 characters with no spaces, or click Generate & Activate.',
      });
      return;
    }
    setSavingCronConfig(true);
    setCronSaveResult(null);
    setCronTestResult(null);
    try {
      const res = await apiSaveAdminCronConfig(
        shouldGenerate ? { generate: true } : { secret: trimmed }
      );
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              cronConfig: res.cronConfig,
              cronConfigured: res.cronConfigured,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setCronSecretInput('');
      setRevealedCronSecret(res.revealedSecret);
      const syncWarning = res.firestoreSync?.warning
        ? ` Note: ${res.firestoreSync.warning}`
        : '';
      const msg =
        res.cronConfig.source === 'env'
          ? `Saved fallback secret in Admin Panel (server CRON_SECRET env var currently takes priority).${syncWarning}`
          : `Cron secret saved & activated! Copy the secret below into cron-job.org header X-Cron-Secret.${syncWarning}`;
      setCronSaveResult({ ok: true, text: msg });
      setNotice({ type: 'info', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save cron secret.';
      setCronSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
    } finally {
      setSavingCronConfig(false);
    }
  };

  const handleClearCronConfig = async () => {
    setSavingCronConfig(true);
    setCronSaveResult(null);
    setCronTestResult(null);
    try {
      const res = await apiClearAdminCronConfig();
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              cronConfig: res.cronConfig,
              cronConfigured: res.cronConfigured,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setRevealedCronSecret('');
      const msg =
        res.cronConfig.source === 'env'
          ? 'Cleared Admin Panel cron secret. Server CRON_SECRET env var remains active.'
          : 'Cleared saved cron secret.';
      setCronSaveResult({ ok: true, text: msg });
      setNotice({ type: 'info', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to clear cron configuration.';
      setCronSaveResult({ ok: false, text: msg });
      setNotice({ type: 'error', text: msg });
    } finally {
      setSavingCronConfig(false);
    }
  };

  const handleRunCronTest = async () => {
    setTestingCron(true);
    setCronTestResult(null);
    try {
      const res = await apiRunAdminCronTest();
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              cronConfig: res.cronConfig,
              cronConfigured: res.cronConfigured,
              ...(res.serviceAccount ? { serviceAccount: res.serviceAccount } : {}),
            }
          : prev
      );
      if (res.skipped) {
        setCronTestResult({
          ok: false,
          text:
            res.reason ||
            'Cleanup skipped because FIREBASE_SERVICE_ACCOUNT_JSON is not configured on the server yet.',
        });
      } else {
        setCronTestResult({
          ok: true,
          text: `Cleanup OK — checked ${res.checkedJobs} completed job(s), purged ${res.purgedJobs} (${res.deletedApplications} CV(s), ${res.deletedInterviews} interview(s)).`,
        });
      }
    } catch (err) {
      setCronTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Retention cleanup failed.',
      });
    } finally {
      setTestingCron(false);
    }
  };

  const handleToggleAgentEnabled = async (agent: AdminAgentConfig) => {
    setSavingAgentId(agent.id);
    try {
      const res = await apiUpdateAgentConfig(agent.id, { enabled: !agent.enabled });
      setAgentStatus((prev) => (prev ? { ...prev, agentConfigs: res.agentConfigs } : prev));
      setNotice({
        type: 'info',
        text: `${agent.name} ${!agent.enabled ? 'enabled' : 'paused'}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update agent.',
      });
    } finally {
      setSavingAgentId(null);
    }
  };

  const handleTestSingleAgent = async (agent: AdminAgentConfig) => {
    setTestingAgentId(agent.id);
    setAgentTestResults((prev) => ({ ...prev, [agent.id]: 'Testing...' }));
    try {
      const res = await apiTestSingleAgent(agent.id);
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              agentConfigs: res.agentConfigs,
              keyRotation: res.keyRotation,
            }
          : prev
      );
      setAgentTestResults((prev) => ({
        ...prev,
        [agent.id]: `OK (${res.latencyMs}ms) · ${res.usedProvider}/${res.usedModel} · "${res.reply}"`,
      }));
    } catch (err) {
      setAgentTestResults((prev) => ({
        ...prev,
        [agent.id]: `Failed: ${err instanceof Error ? err.message : 'Agent error'}`,
      }));
    } finally {
      setTestingAgentId(null);
    }
  };

  const handleTestAllAgents = async () => {
    const enabledAgents = (agentStatus?.agentConfigs || []).filter((a) => a.enabled);
    if (enabledAgents.length === 0) {
      setNotice({ type: 'error', text: 'Enable at least one AI agent before testing.' });
      return;
    }
    setTestingAllAgents(true);
    let passed = 0;
    for (const agent of enabledAgents) {
      setTestingAgentId(agent.id);
      setAgentTestResults((prev) => ({ ...prev, [agent.id]: 'Testing...' }));
      try {
        const res = await apiTestSingleAgent(agent.id);
        passed += 1;
        setAgentStatus((prev) =>
          prev
            ? {
                ...prev,
                agentConfigs: res.agentConfigs,
                keyRotation: res.keyRotation,
              }
            : prev
        );
        setAgentTestResults((prev) => ({
          ...prev,
          [agent.id]: `OK (${res.latencyMs}ms) · ${res.usedProvider}/${res.usedModel} · "${res.reply}"`,
        }));
      } catch (err) {
        setAgentTestResults((prev) => ({
          ...prev,
          [agent.id]: `Failed: ${err instanceof Error ? err.message : 'Agent error'}`,
        }));
      }
    }
    setTestingAgentId(null);
    setTestingAllAgents(false);
    setNotice({
      type: passed === enabledAgents.length ? 'info' : 'error',
      text: `Tested ${enabledAgents.length} active agent(s): ${passed} passed.`,
    });
  };

  const handleOpenAgentEditor = (agent: AdminAgentConfig) => {
    if (editingAgentId === agent.id) {
      setEditingAgentId(null);
      setAgentDraft(null);
      return;
    }
    setEditingAgentId(agent.id);
    setAgentDraft({
      providerOverride: agent.providerOverride,
      modelOverride: agent.modelOverride,
      temperature: agent.temperature,
      systemInstruction: agent.systemInstruction,
    });
  };

  const handleSaveAgentConfig = async (agentId: AgentId) => {
    if (!agentDraft) return;
    setSavingAgentId(agentId);
    try {
      const res = await apiUpdateAgentConfig(agentId, {
        providerOverride: agentDraft.providerOverride,
        modelOverride: agentDraft.modelOverride.trim(),
        temperature: agentDraft.temperature,
        customInstruction: agentDraft.systemInstruction.trim(),
      });
      setAgentStatus((prev) => (prev ? { ...prev, agentConfigs: res.agentConfigs } : prev));
      setEditingAgentId(null);
      setAgentDraft(null);
      setNotice({ type: 'info', text: `${res.agentConfig.name} updated.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save agent.',
      });
    } finally {
      setSavingAgentId(null);
    }
  };

  const handleResetAgentConfig = async (agentId: AgentId) => {
    setSavingAgentId(agentId);
    try {
      const res = await apiUpdateAgentConfig(agentId, { reset: true });
      setAgentStatus((prev) => (prev ? { ...prev, agentConfigs: res.agentConfigs } : prev));
      if (editingAgentId === agentId) {
        setAgentDraft({
          providerOverride: res.agentConfig.providerOverride,
          modelOverride: res.agentConfig.modelOverride,
          temperature: res.agentConfig.temperature,
          systemInstruction: res.agentConfig.systemInstruction,
        });
      }
      setNotice({ type: 'info', text: `${res.agentConfig.name} reset to defaults.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset agent.',
      });
    } finally {
      setSavingAgentId(null);
    }
  };

  const addAccountHistoryToBatch = (
    batch: ReturnType<typeof writeBatch>,
    targetUid: string,
    action: AccountActionType,
    previousStatus: string,
    nextStatus: string,
    reason: string
  ) => {
    const actorEmail = (currentEmail || user.email || 'admin@hireme.app').trim().toLowerCase();
    const logRef = doc(collection(db, 'users', targetUid, 'account_history'));
    batch.set(logRef, {
      userId: targetUid,
      action,
      previousStatus: previousStatus.slice(0, 60),
      nextStatus: nextStatus.slice(0, 60),
      actorUid: user.uid,
      actorEmail: actorEmail.slice(0, 140),
      actorRole: isAdminUser ? 'super_admin' : 'moderator',
      reason: reason.trim().slice(0, 600),
      createdAt: serverTimestamp(),
    });
  };

  const addBadgeHideCascadeToBatch = async (
    batch: ReturnType<typeof writeBatch>,
    targetUid: string,
    reason: string
  ): Promise<boolean> => {
    let hidBadge = false;
    const [companySnap, pubSnap] = await Promise.all([
      getDoc(doc(db, 'companies', targetUid)).catch(() => null),
      getDoc(doc(db, 'public_companies', targetUid)).catch(() => null),
    ]);
    if (companySnap?.exists() && companySnap.data()?.companyVerificationStatus === 'verified') {
      batch.update(doc(db, 'companies', targetUid), {
        companyVerificationStatus: 'suspended',
        trustedBadgeSource: '',
        verifiedAt: null,
        verificationReason: reason.trim().slice(0, 600),
        updatedAt: serverTimestamp(),
      });
      const vLogRef = doc(collection(db, 'companies', targetUid, 'verification_history'));
      const actorEmail = (currentEmail || user.email || 'admin@hireme.app').trim().toLowerCase();
      batch.set(vLogRef, {
        companyId: targetUid,
        action: 'suspended',
        previousStatus: 'verified',
        nextStatus: 'suspended',
        actorUid: user.uid,
        actorEmail: actorEmail.slice(0, 140),
        actorRole: isAdminUser ? 'super_admin' : 'moderator',
        reason: reason.trim().slice(0, 600) || 'Account restricted by administrator.',
        createdAt: serverTimestamp(),
      });
      hidBadge = true;
    }
    if (pubSnap?.exists() && pubSnap.data()?.verificationBadgeStatus === 'verified') {
      batch.update(doc(db, 'public_companies', targetUid), {
        verificationBadgeStatus: 'none',
        trustedBadgeSource: '',
        verifiedAt: null,
        updatedAt: serverTimestamp(),
      });
      hidBadge = true;
    }
    return hidBadge;
  };

  const dispatchAndRecordDecisionEmail = async (
    target: UserProfile,
    decision: Parameters<typeof apiSendCompanyDecisionEmail>[0]['decision'],
    reason?: string
  ): Promise<string> => {
    if (!target.email) return '';
    let emailStatus: 'sent' | 'failed' | 'not_configured' = 'not_configured';
    let emailError = '';
    let note = '';
    try {
      const mailRes = await apiSendCompanyDecisionEmail({
        decision,
        recipientEmail: target.email,
        companyName: target.companyName || 'Your Company',
        contactName: target.displayName || '',
        reason,
        dashboardUrl: `${window.location.origin}/dashboard`,
      });
      if (mailRes.emailSent) {
        emailStatus = 'sent';
        note = ` Email sent to ${target.email}.`;
      } else if (mailRes.smtpConfigured) {
        emailStatus = 'failed';
        emailError = (mailRes.error || 'unknown error').slice(0, 300);
        note = ` Email failed: ${emailError}.`;
      } else {
        emailStatus = 'not_configured';
        emailError = 'Mail transport not configured.';
        note = ' Email not sent (mail not configured).';
      }
    } catch (mailErr) {
      emailStatus = 'failed';
      emailError = (mailErr instanceof Error ? mailErr.message : 'delivery error').slice(0, 300);
      note = ` Email failed: ${emailError}.`;
    }
    await updateDoc(doc(db, 'users', target.uid), {
      lastEmailStatus: emailStatus,
      lastEmailDecision: decision,
      lastEmailError: emailError,
      lastEmailAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);
    setUsersList((prev) =>
      prev.map((u) =>
        u.uid === target.uid
          ? {
              ...u,
              lastEmailStatus: emailStatus,
              lastEmailDecision: decision,
              lastEmailError: emailError,
            }
          : u
      )
    );
    setInspectedUser((prev) =>
      prev && prev.uid === target.uid
        ? {
            ...prev,
            lastEmailStatus: emailStatus,
            lastEmailDecision: decision,
            lastEmailError: emailError,
          }
        : prev
    );
    return note;
  };

  const handleResendLastEmail = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    try {
      const bucket = getAccountBucket(target);
      if (!target.lastEmailDecision && bucket === 'pending_review') {
        setNotice({ type: 'error', text: 'No decision email has been sent for this pending account yet.' });
        return;
      }
      const fallbackDecision =
        bucket === 'rejected'
          ? 'account_rejected'
          : bucket === 'suspended'
            ? 'account_suspended'
            : bucket === 'under_review'
              ? 'account_under_review'
              : target.reactivationReason
                ? 'account_reactivated'
                : 'account_approved';
      const decision = (target.lastEmailDecision || fallbackDecision) as Parameters<
        typeof apiSendCompanyDecisionEmail
      >[0]['decision'];
      const reason =
        decision === 'account_rejected'
          ? target.rejectionReason
          : decision === 'account_suspended'
            ? target.suspensionReason
            : decision === 'account_reactivated'
              ? target.reactivationReason
              : decision === 'account_under_review'
                ? target.reviewReason
                : undefined;
      const emailNote = await dispatchAndRecordDecisionEmail(target, decision, reason || undefined);
      setNotice({
        type: 'info',
        text: `Resent notification for ${target.companyName}.${emailNote}`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to resend email.' });
    } finally {
      setBusyUserUid(null);
    }
  };

  const openStatusModal = (target: UserProfile, mode: 'suspend' | 'reactivate') => {
    setStatusModalTarget({ user: target, mode });
    setStatusModalError('');
  };

  const handleConfirmStatusChange = async (selectedReason: string) => {
    if (!statusModalTarget) return;
    const reason = selectedReason.trim().slice(0, 600);
    if (reason.length < 4) {
      setStatusModalError('Please choose at least one valid reason or write a custom reason.');
      return;
    }
    const { user: target, mode } = statusModalTarget;
    const previousBucket = getAccountBucket(target);
    const nextStatus = mode === 'suspend' ? 'suspended' : 'active';
    const nextVerification =
      mode === 'suspend' && target.verificationStatus === 'under_review'
        ? 'approved'
        : target.verificationStatus;
    setBusyUserUid(target.uid);
    setStatusModalError('');
    try {
      const updatePayload =
        mode === 'suspend'
          ? {
              status: 'suspended' as const,
              suspensionReason: reason,
              reactivationReason: '',
              reviewReason: '',
              ...(target.verificationStatus === 'under_review'
                ? { verificationStatus: 'approved' as const }
                : {}),
              updatedAt: serverTimestamp(),
            }
          : {
              status: 'active' as const,
              suspensionReason: '',
              reactivationReason: reason,
              updatedAt: serverTimestamp(),
            };

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), updatePayload);
      addAccountHistoryToBatch(
        batch,
        target.uid,
        mode === 'suspend' ? 'suspended' : 'reactivated',
        previousBucket,
        nextStatus,
        reason
      );
      let hidBadge = false;
      if (mode === 'suspend') {
        hidBadge = await addBadgeHideCascadeToBatch(batch, target.uid, reason);
      }
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);

      const patchUser = (u: UserProfile): UserProfile =>
        mode === 'suspend'
          ? {
              ...u,
              status: nextStatus,
              suspensionReason: reason,
              reactivationReason: '',
              reviewReason: '',
              verificationStatus: nextVerification,
            }
          : { ...u, status: nextStatus, suspensionReason: '', reactivationReason: reason };

      setUsersList((prev) => prev.map((u) => (u.uid === target.uid ? patchUser(u) : u)));
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser(patchUser(inspectedUser));
      }

      const emailNote = await dispatchAndRecordDecisionEmail(
        target,
        mode === 'suspend' ? 'account_suspended' : 'account_reactivated',
        reason
      );
      setStatusModalTarget(null);
      setNotice({
        type: 'info',
        text: `${target.companyName} ${mode === 'suspend' ? 'suspended' : 'reactivated'}${hidBadge ? ' (Trusted badge hidden)' : ''}.${emailNote}`,
      });
    } catch (err) {
      setStatusModalError(err instanceof Error ? err.message : 'Unable to update account status.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleApproveUser = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    const previousBucket = getAccountBucket(target);
    try {
      const nextVerification =
        target.verificationStatus === 'domain_verified' ? 'domain_verified' : 'approved';
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        verificationStatus: nextVerification,
        status: 'active',
        rejectionReason: '',
        suspensionReason: '',
        reviewReason: '',
        updatedAt: serverTimestamp(),
      });
      addAccountHistoryToBatch(batch, target.uid, 'approved', previousBucket, 'active', 'Account approved.');
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);

      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? {
                ...u,
                verificationStatus: nextVerification,
                status: 'active',
                rejectionReason: '',
                suspensionReason: '',
                reviewReason: '',
              }
            : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({
          ...inspectedUser,
          verificationStatus: nextVerification,
          status: 'active',
          rejectionReason: '',
          suspensionReason: '',
          reviewReason: '',
        });
      }
      const emailNote = await dispatchAndRecordDecisionEmail(target, 'account_approved');
      setNotice({
        type: 'info',
        text: `${target.companyName} approved.${emailNote}`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to approve user.' });
    } finally {
      setBusyUserUid(null);
    }
  };

  const openRejectUserModal = (target: UserProfile) => {
    setRejectTargetUser(target);
    setRejectError('');
  };

  const handleConfirmRejectUser = async (selectedReason: string) => {
    if (!rejectTargetUser) return;
    const reason = selectedReason.trim().slice(0, 600);
    if (reason.length < 4) {
      setRejectError('Please choose at least one reason or enter a custom rejection note.');
      return;
    }
    const target = rejectTargetUser;
    const previousBucket = getAccountBucket(target);
    setBusyUserUid(target.uid);
    setRejectError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        verificationStatus: 'rejected',
        status: 'suspended',
        rejectionReason: reason,
        reviewReason: '',
        updatedAt: serverTimestamp(),
      });
      addAccountHistoryToBatch(batch, target.uid, 'rejected', previousBucket, 'rejected', reason);
      const hidBadge = await addBadgeHideCascadeToBatch(batch, target.uid, reason);
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);

      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? {
                ...u,
                verificationStatus: 'rejected',
                status: 'suspended',
                rejectionReason: reason,
                reviewReason: '',
              }
            : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({
          ...inspectedUser,
          verificationStatus: 'rejected',
          status: 'suspended',
          rejectionReason: reason,
          reviewReason: '',
        });
      }
      const emailNote = await dispatchAndRecordDecisionEmail(target, 'account_rejected', reason);
      setRejectTargetUser(null);
      setNotice({
        type: 'info',
        text: `${target.companyName} rejected${hidBadge ? ' (Trusted badge hidden)' : ''}.${emailNote}`,
      });
    } catch (err) {
      setRejectError(err instanceof Error ? err.message : 'Unable to reject account.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const openUnderReviewModal = (target: UserProfile) => {
    setUnderReviewTargetUser(target);
    setUnderReviewError('');
  };

  const handleConfirmUnderReview = async (selectedReason: string) => {
    if (!underReviewTargetUser) return;
    const reason = selectedReason.trim().slice(0, 600);
    if (reason.length < 4) {
      setUnderReviewError('Please select or enter a reason for placing this account under review.');
      return;
    }
    const target = underReviewTargetUser;
    const previousBucket = getAccountBucket(target);
    setBusyUserUid(target.uid);
    setUnderReviewError('');
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        verificationStatus: 'under_review',
        reviewReason: reason,
        updatedAt: serverTimestamp(),
      });
      addAccountHistoryToBatch(batch, target.uid, 'under_review', previousBucket, 'under_review', reason);
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);

      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? { ...u, verificationStatus: 'under_review', reviewReason: reason }
            : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({ ...inspectedUser, verificationStatus: 'under_review', reviewReason: reason });
      }
      const emailNote = await dispatchAndRecordDecisionEmail(target, 'account_under_review', reason);
      setUnderReviewTargetUser(null);
      setNotice({
        type: 'info',
        text: `${target.companyName} placed Under Review (access remains active).${emailNote}`,
      });
    } catch (err) {
      setUnderReviewError(err instanceof Error ? err.message : 'Unable to update review status.');
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleClearUnderReview = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    const previousBucket = getAccountBucket(target);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        verificationStatus: 'approved',
        reviewReason: '',
        updatedAt: serverTimestamp(),
      });
      addAccountHistoryToBatch(batch, target.uid, 'review_cleared', previousBucket, 'active', 'Review completed.');
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);

      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? { ...u, verificationStatus: 'approved', reviewReason: '' }
            : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({
          ...inspectedUser,
          verificationStatus: 'approved',
          reviewReason: '',
        });
      }
      const emailNote = await dispatchAndRecordDecisionEmail(target, 'account_review_cleared');
      setNotice({
        type: 'info',
        text: `Review completed for ${target.companyName}.${emailNote}`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to complete review.',
      });
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleSaveInspectedCompanyName = async () => {
    if (!inspectedUser) return;
    const clean = editCompanyName.trim().slice(0, 120);
    if (clean.length < 2) return;
    setBusyUserUid(inspectedUser.uid);
    try {
      await updateDoc(doc(db, 'users', inspectedUser.uid), {
        companyName: clean,
        updatedAt: serverTimestamp(),
      });
      setUsersList((prev) =>
        prev.map((u) => (u.uid === inspectedUser.uid ? { ...u, companyName: clean } : u))
      );
      setInspectedUser({ ...inspectedUser, companyName: clean });
      setNotice({ type: 'info', text: `Updated company name to "${clean}".` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update company.' });
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleRemoveUser = async (target: UserProfile) => {
    if (!isAdminUser) return;
    setBusyUserUid(target.uid);
    const previousBucket = getAccountBucket(target);
    try {
      const batch = writeBatch(db);
      addAccountHistoryToBatch(
        batch,
        target.uid,
        'removed',
        previousBucket,
        'removed',
        removeCascadeArchive
          ? `Workspace removed and company profile archived (${target.email}).`
          : `Workspace account removed (${target.email}).`
      );
      batch.delete(doc(db, 'users', target.uid));
      let pausedJobs = 0;
      if (removeCascadeArchive) {
        const [compSnap, pubSnap] = await Promise.all([
          getDoc(doc(db, 'companies', target.uid)).catch(() => null),
          getDoc(doc(db, 'public_companies', target.uid)).catch(() => null),
        ]);
        if (compSnap?.exists()) batch.delete(doc(db, 'companies', target.uid));
        if (pubSnap?.exists()) batch.delete(doc(db, 'public_companies', target.uid));
        const liveJobs = allJobs.filter((j) => j.companyId === target.uid && j.status === 'published');
        for (const j of liveJobs.slice(0, 200)) {
          batch.update(doc(db, 'jobs', j.id), {
            status: 'draft',
            updatedAt: serverTimestamp(),
          });
          pausedJobs += 1;
        }
      } else {
        await addBadgeHideCascadeToBatch(batch, target.uid, 'Workspace account removed.');
      }
      await batch.commit();
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) => prev.filter((u) => u.uid !== target.uid));
      setRemoveTargetUser(null);
      setRemoveCascadeArchive(true);
      if (inspectedUser?.uid === target.uid) setInspectedUser(null);
      setNotice({
        type: 'info',
        text: `Removed ${target.companyName} (${target.email})${pausedJobs > 0 ? `, paused ${pausedJobs} live job(s)` : ''}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove user profile.',
      });
    } finally {
      setBusyUserUid(null);
    }
  };

  const applyStaffRoleToEmail = async (rawEmail: string, targetRole: StaffRole) => {
    if (!isAdminUser) return;
    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setNotice({ type: 'error', text: 'Enter a valid Gmail or workspace email address.' });
      return;
    }
    if (isBootstrapAdminEmail(cleanEmail)) {
      setNotice({
        type: 'error',
        text: `${cleanEmail} is the primary platform owner and always keeps full Admin power.`,
      });
      return;
    }

    const inviteId = await hashEmailKey(cleanEmail);
    const existingInvite = roleInvites.find((inv) => inv.id === inviteId);
    const matchingUser = usersList.find((u) => (u.email || '').toLowerCase() === cleanEmail);
    const matchingAdminDoc = adminsList.find((a) => (a.email || '').toLowerCase() === cleanEmail);
    const knownUid = matchingUser?.uid || matchingAdminDoc?.uid || existingInvite?.claimedUid || '';

    if (existingInvite) {
      await updateDoc(doc(db, 'role_invites', inviteId), {
        role: targetRole,
        grantedByUid: user.uid,
        grantedByEmail: currentEmail.toLowerCase(),
        ...(knownUid ? { claimedUid: knownUid } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'role_invites', inviteId), {
        email: cleanEmail,
        role: targetRole,
        grantedByUid: user.uid,
        grantedByEmail: currentEmail.toLowerCase(),
        ...(knownUid ? { claimedUid: knownUid } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (knownUid) {
      await setDoc(doc(db, 'admins', knownUid), {
        uid: knownUid,
        email: cleanEmail,
        role: targetRole,
        grantedBy: user.uid,
        grantedByEmail: currentEmail.toLowerCase(),
        inviteId,
        grantedAt: serverTimestamp(),
      });
      await apiClearUserAuthCache(knownUid).catch(() => undefined);
    }

    await loadAllAdminData();
    setNotice({
      type: 'info',
      text: `${cleanEmail} now has ${targetRole === 'admin' ? 'Admin' : 'Moderator'} access${
        knownUid ? '.' : ' (activates automatically when they sign in with Google).'
      }`,
    });
  };

  const handleGrantRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminUser || savingStaffRole) return;
    setSavingStaffRole(true);
    try {
      await applyStaffRoleToEmail(newStaffEmail, newStaffRole);
      setNewStaffEmail('');
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to grant access.',
      });
    } finally {
      setSavingStaffRole(false);
    }
  };

  const handleSwitchStaffRole = async (email: string, nextRole: StaffRole, key: string) => {
    if (!isAdminUser) return;
    setBusyStaffKey(key);
    try {
      await applyStaffRoleToEmail(email, nextRole);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update staff role.',
      });
    } finally {
      setBusyStaffKey(null);
    }
  };

  const handleRevokeStaffAccess = async (params: {
    email: string;
    inviteId?: string;
    uid?: string;
    key: string;
  }) => {
    if (!isAdminUser) return;
    const cleanEmail = params.email.trim().toLowerCase();
    if (isBootstrapAdminEmail(cleanEmail)) {
      setNotice({ type: 'error', text: 'Primary platform owner cannot be revoked.' });
      return;
    }
    setBusyStaffKey(params.key);
    try {
      const inviteId = params.inviteId || (cleanEmail ? await hashEmailKey(cleanEmail) : '');
      if (inviteId) {
        await deleteDoc(doc(db, 'role_invites', inviteId)).catch(() => undefined);
      }
      const targetUid =
        params.uid ||
        adminsList.find((a) => (a.email || '').toLowerCase() === cleanEmail)?.uid ||
        usersList.find((u) => (u.email || '').toLowerCase() === cleanEmail)?.uid ||
        '';
      if (targetUid) {
        await deleteDoc(doc(db, 'admins', targetUid)).catch(() => undefined);
        await apiClearUserAuthCache(targetUid).catch(() => undefined);
      }
      await loadAllAdminData();
      setNotice({ type: 'info', text: `Revoked Admin/Moderator access for ${cleanEmail}.` });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to revoke staff access.',
      });
    } finally {
      setBusyStaffKey(null);
    }
  };

  const handleToggleJobPublish = async (job: JobPost) => {
    if (!isJobEditable(job.status)) return;
    const nextStatus: JobStatus = job.status === 'published' ? 'draft' : 'published';
    setBusyJobId(job.id);
    try {
      await updateDoc(doc(db, 'jobs', job.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setAllJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, status: nextStatus } : j)));
      setNotice({
        type: 'info',
        text: `"${job.title}" set to ${nextStatus}.`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update job status.' });
    } finally {
      setBusyJobId(null);
    }
  };

  const handleAdminPurgeJob = useCallback(async (job: JobPost) => {
    setBusyJobId(job.id);
    try {
      let deletedApps = 0;
      let deletedInterviews = 0;
      let deletedDispatches = 0;

      const histSnap = await getDocs(
        query(collection(db, 'hiring_histories'), where('jobId', '==', job.id), limit(25))
      );
      if (histSnap.empty) {
        const [appSnapForHist, intSnapForHist] = await Promise.all([
          getDocs(query(collection(db, 'jobs', job.id, 'applications'), limit(500))),
          getDocs(query(collection(db, 'interviews'), where('jobId', '==', job.id), limit(500))),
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
          companyId: job.companyId,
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
          retentionHours: settings.retentionHours || 24,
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

      while (true) {
        const appSnap = await getDocs(query(collection(db, 'jobs', job.id, 'applications'), limit(100)));
        if (appSnap.empty) break;
        const batch = writeBatch(db);
        appSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deletedApps += appSnap.size;
      }

      while (true) {
        const intSnap = await getDocs(
          query(collection(db, 'interviews'), where('jobId', '==', job.id), limit(100))
        );
        if (intSnap.empty) break;
        const batch = writeBatch(db);
        intSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deletedInterviews += intSnap.size;
      }

      while (true) {
        const dispSnap = await getDocs(
          query(collection(db, 'email_dispatches'), where('jobId', '==', job.id), limit(100))
        );
        if (dispSnap.empty) break;
        const batch = writeBatch(db);
        dispSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deletedDispatches += dispSnap.size;
      }

      await deleteDoc(doc(db, 'jobs', job.id));

      setNotice({
        type: 'info',
        text: `Cleaned up "${job.title}": removed job post, ${deletedApps} CV(s), ${deletedInterviews} interview(s), and ${deletedDispatches} dispatch log(s). Compact history kept.`,
      });
      await loadAllAdminData();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Purge failed.' });
    } finally {
      setBusyJobId(null);
    }
  }, [loadAllAdminData, settings.retentionHours]);

  // Platform-wide automatic purge sweeper (Admins only)
  useEffect(() => {
    if (!isAdminUser) return;
    const expired = allJobs.find(
      (j) =>
        j.status === 'completed' &&
        !autoPurgedJobIdsRef.current.has(j.id) &&
        j.purgeAfterAt?.toMillis &&
        j.purgeAfterAt.toMillis() <= Date.now()
    );
    if (expired && !busyJobId) {
      autoPurgedJobIdsRef.current.add(expired.id);
      void handleAdminPurgeJob(expired);
    }
  }, [isAdminUser, allJobs, busyJobId, handleAdminPurgeJob]);

  const handleAdminDeleteJob = async (job: JobPost) => {
    if (!isAdminUser) return;
    setBusyJobId(job.id);
    try {
      await deleteDoc(doc(db, 'jobs', job.id));
      setAllJobs((prev) => prev.filter((j) => j.id !== job.id));
      setNotice({ type: 'info', text: `Deleted job "${job.title}".` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to delete job.' });
    } finally {
      setBusyJobId(null);
    }
  };

  const handleDeleteHistory = async (hist: HiringHistoryRecord) => {
    if (!isAdminUser) return;
    try {
      await deleteDoc(doc(db, 'hiring_histories', hist.id));
      setAllHistories((prev) => prev.filter((h) => h.id !== hist.id));
      setNotice({ type: 'info', text: `Removed archive record for "${hist.jobTitle}".` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to delete history.' });
    }
  };

  if (checkingAuthRole) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="text-center">
          <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-2.5" />
          <p className="text-xs font-medium text-zinc-500">Verifying admin permissions...</p>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#F7F8FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full saas-surface rounded-2xl p-8 text-center">
          <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
            Admin Access Restricted
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            Reserved for verified platform Admins and Moderators.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="mt-6 saas-btn-primary px-4 py-2 text-sm"
          >
            Return to Workspace
          </button>
        </div>
      </div>
    );
  }

  const activeProviderHasNoKeys = (agentStatus?.keyRotation.activeSlots || 0) === 0;
  const legacyAdminsWithoutInvite = adminsList.filter(
    (adm) =>
      !isBootstrapAdminEmail(adm.email) &&
      !roleInvites.some((inv) => inv.email.toLowerCase() === (adm.email || '').toLowerCase())
  );
  const activeKeyCount = agentStatus?.keyRotation.activeSlots || 0;
  const activeAgentCount = (agentStatus?.agentConfigs || []).filter((a) => a.enabled).length;
  const totalAgentCount = (agentStatus?.agentConfigs || []).length || 6;
  const totalStaffCount = roleInvites.length + legacyAdminsWithoutInvite.length + 1;
  const activeJobsCount = allJobs.filter((j) => isJobPipelineActive(j.status)).length;
  const emailConfigured = Boolean(agentStatus?.smtpConfigured);
  const cronIsConfigured = Boolean(
    agentStatus?.cronConfig?.configured || agentStatus?.cronConfigured
  );

  const navGroups: Array<{
    heading: string;
    items: Array<{
      id: AdminTab;
      label: string;
      icon: React.FC<{ className?: string }>;
      count?: number;
      indicator?: 'ok' | 'warn';
    }>;
  }> = [
    {
      heading: 'Operations',
      items: [
        { id: 'users', label: 'Companies', icon: Building2, count: usersList.length },
        { id: 'verification', label: 'Verification', icon: ShieldCheck },
        { id: 'jobs', label: 'Jobs & Archives', icon: Briefcase, count: allJobs.length },
      ],
    },
    ...(isAdminUser
      ? [
          {
            heading: 'AI & Models',
            items: [
              {
                id: 'keys' as AdminTab,
                label: 'AI Keys & Rotation',
                icon: KeyRound,
                count: activeKeyCount,
                indicator: (activeProviderHasNoKeys ? 'warn' : 'ok') as 'ok' | 'warn',
              },
              {
                id: 'agents' as AdminTab,
                label: 'AI Agents',
                icon: Cpu,
                count: activeAgentCount,
              },
            ],
          },
          {
            heading: 'System',
            items: [
              {
                id: 'email' as AdminTab,
                label: 'Email Delivery',
                icon: Mail,
                indicator: (emailConfigured ? 'ok' : 'warn') as 'ok' | 'warn',
              },
              {
                id: 'cron' as AdminTab,
                label: 'Cleanup & Cron',
                icon: Clock,
                indicator: (cronIsConfigured ? 'ok' : 'warn') as 'ok' | 'warn',
              },
              {
                id: 'roles' as AdminTab,
                label: 'Team & Roles',
                icon: Users,
                count: totalStaffCount,
              },
              {
                id: 'platform' as AdminTab,
                label: 'Policies',
                icon: Sliders,
              },
            ],
          },
        ]
      : []),
  ];

  const sectionMeta: Record<AdminTab, { title: string; subtitle: string }> = {
    users: {
      title: 'Companies',
      subtitle: 'Review registrations, account status, and workspace access.',
    },
    verification: {
      title: 'Verification',
      subtitle: 'Inspect company profiles, documents, and Verified badge decisions.',
    },
    jobs: {
      title: 'Jobs & Archives',
      subtitle: 'Moderate published job postings and completed hiring cycles.',
    },
    keys: {
      title: 'AI Keys & Rotation',
      subtitle: 'Manage Groq and OpenRouter keys, rotation strategy, and live health checks.',
    },
    agents: {
      title: 'AI Agents',
      subtitle: 'Enable, test, and customize instructions or model overrides for each worker.',
    },
    email: {
      title: 'Email Delivery',
      subtitle: 'Configure Google Apps Script HTTPS relay or Gmail SMTP for system emails.',
    },
    cron: {
      title: 'Cleanup & Cron',
      subtitle: 'Manage the retention purge secret and trigger automated cleanup checks.',
    },
    roles: {
      title: 'Team & Roles',
      subtitle: 'Grant Moderator or Super Admin access by Gmail and review permissions.',
    },
    platform: {
      title: 'Policies',
      subtitle: 'Control retention windows, application caps, onboarding, and runtime status.',
    },
  };

  const activeSectionMeta = sectionMeta[activeTab];

  const handleSelectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
  };

  const copyDrawerValue = (field: string, value: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value);
    setCopiedDrawerField(field);
    window.setTimeout(() => {
      setCopiedDrawerField((prev) => (prev === field ? '' : prev));
    }, 1800);
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b border-zinc-200/80 px-4">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          className="flex items-center gap-2.5 min-w-0"
        >
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white shadow-xs">
            H
          </span>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold leading-none text-zinc-950">HireMe</p>
            <p className="mt-1 text-xs leading-none text-zinc-500 truncate">
              {isAdminUser ? 'Platform Control' : 'Moderation'}
            </p>
          </div>
        </a>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Admin sections">
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-2.5 pb-1 text-xs font-medium text-zinc-500">{group.heading}</p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[13px] transition-colors ${
                    isActive
                      ? 'bg-blue-50/90 font-semibold text-blue-800'
                      : 'font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-blue-700' : 'text-zinc-500'
                      }`}
                    />
                    <span className="truncate whitespace-nowrap">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {item.indicator === 'warn' && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-amber-500"
                        title="Needs configuration"
                      />
                    )}
                    {item.indicator === 'ok' && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                        title="Configured"
                      />
                    )}
                    {typeof item.count === 'number' && (
                      <span
                        className={`text-xs tabular-nums ${
                          isActive ? 'text-blue-700 font-semibold' : 'text-zinc-500'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-zinc-200/80 p-3 space-y-2">
        <div className="rounded-lg bg-zinc-50 px-3 py-2">
          <p className="text-xs font-semibold text-zinc-900">
            {isAdminUser ? 'Super Admin' : 'Moderator'}
          </p>
          <p className="mt-0.5 text-xs text-zinc-600 truncate" title={currentEmail}>
            {currentEmail}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white px-2.5 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950 transition-colors"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-zinc-900 flex">
      {/* Desktop Sticky Left Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-zinc-200/80 bg-white sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/35 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl border-r border-zinc-200">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 bg-white/95 backdrop-blur-md border-b border-zinc-200/80 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 text-[13px]">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-700 hover:bg-zinc-50 shrink-0"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="hidden sm:inline font-medium text-zinc-500 whitespace-nowrap">
              {isAdminUser ? 'Platform Control' : 'Moderation Console'}
            </span>
            <span className="hidden sm:inline text-zinc-300">/</span>
            <span className="font-display font-semibold text-zinc-950 truncate">
              {activeSectionMeta.title}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAllAdminData()}
              className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="lg:hidden saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Workspace</span>
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {/* Contextual Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-950">
                {activeSectionMeta.title}
              </h1>
              <p className="mt-1 text-sm text-zinc-600">{activeSectionMeta.subtitle}</p>
            </div>
            {activeTab === 'agents' && isAdminUser && (
              <button
                type="button"
                disabled={testingAllAgents || activeProviderHasNoKeys}
                onClick={() => void handleTestAllAgents()}
                className="saas-btn-primary px-4 py-2 text-[13px] whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                {testingAllAgents ? 'Testing All Agents...' : 'Test All Active Agents'}
              </button>
            )}
            {activeTab === 'keys' && isAdminUser && (
              <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                {(agentStatus?.keyRotation.slots || []).some((s) => s.status === 'cooldown') && (
                  <button
                    type="button"
                    onClick={() => void handleResetCooldowns()}
                    className="saas-btn-secondary px-3.5 py-2 text-[13px] whitespace-nowrap"
                  >
                    Clear Cooldowns
                  </button>
                )}
                <button
                  type="button"
                  disabled={pinging || activeProviderHasNoKeys}
                  onClick={() => void handleTestRotation()}
                  className="saas-btn-primary px-4 py-2 text-[13px] whitespace-nowrap"
                >
                  {pinging ? 'Testing Keys...' : 'Test All Keys'}
                </button>
              </div>
            )}
          </div>

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-4 text-[13px] font-medium ${
                notice.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className={`text-xs font-semibold shrink-0 ${
                  notice.type === 'error'
                    ? 'text-red-700 hover:text-red-950'
                    : 'text-emerald-700 hover:text-emerald-950'
                }`}
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="rounded-xl border border-zinc-200 bg-white p-12 text-center">
              <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-3" />
              <p className="text-sm text-zinc-600">Loading platform data...</p>
            </div>
          ) : (
            <>
              {/* Clean 1-metric KPI Strip on Overview (Companies) */}
              {activeTab === 'users' && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                    <p className="text-xs font-medium text-zinc-600">Companies</p>
                    <p className="mt-2 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                      {usersList.length}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                      {userCounts.active} active · {userCounts.suspended} suspended
                    </p>
                  </div>
                  <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                    <p className="text-xs font-medium text-zinc-600">Pending Review</p>
                    <p
                      className={`mt-2 font-display text-2xl font-semibold tabular-nums ${
                        userCounts.pending_review > 0 ? 'text-amber-700' : 'text-zinc-950'
                      }`}
                    >
                      {userCounts.pending_review}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                      {userCounts.under_review > 0
                        ? `${userCounts.under_review} under review`
                        : 'Awaiting approval'}
                    </p>
                  </div>
                  {isAdminUser ? (
                    <>
                      <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                        <p className="text-xs font-medium text-zinc-600">Active AI Keys</p>
                        <p
                          className={`mt-2 font-display text-2xl font-semibold tabular-nums ${
                            activeProviderHasNoKeys ? 'text-amber-700' : 'text-zinc-950'
                          }`}
                        >
                          {activeKeyCount}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500 truncate">
                          {(agentStatus?.keyRotation.totalConfiguredSlots || 0)} configured ·{' '}
                          {agentStatus?.keyRotation.strategy.replace('_', ' ') || 'round robin'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                        <p className="text-xs font-medium text-zinc-600">Active AI Agents</p>
                        <p className="mt-2 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                          {activeAgentCount}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                          of {totalAgentCount} total workers
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                        <p className="text-xs font-medium text-zinc-600">Active Jobs</p>
                        <p className="mt-2 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                          {activeJobsCount}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500 tabular-nums">
                          of {allJobs.length} total posted
                        </p>
                      </div>
                      <div className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-5">
                        <p className="text-xs font-medium text-zinc-600">Archived Cycles</p>
                        <p className="mt-2 font-display text-2xl font-semibold text-zinc-950 tabular-nums">
                          {allHistories.length}
                        </p>
                        <p className="mt-1 text-xs text-zinc-500">Completed hiring records</p>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* TAB: COMPANY VERIFICATION REVIEW */}
              {activeTab === 'verification' && isAuthorized && (
                <AdminCompanyVerificationTab
                  adminUid={user.uid}
                  adminEmail={getEffectiveUserEmail(user)}
                  isSuperAdmin={isAdminUser}
                  isModerator={isModeratorUser}
                />
              )}

            {/* TAB 1: COMPANIES & APPROVALS */}
            {activeTab === 'users' && (
              <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                {userCounts.pending_review > 0 && (
                  <div className="px-5 sm:px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                    <div className="flex items-center gap-2 text-amber-950 font-medium">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>
                        {userCounts.pending_review} company{' '}
                        {userCounts.pending_review === 1 ? 'account is' : 'accounts are'} pending approval.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUserFilter('pending_review')}
                      className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      Review Pending
                    </button>
                  </div>
                )}

                <div className="px-5 sm:px-6 py-4 border-b border-zinc-200/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search company, name, email, or country..."
                      className="saas-input pl-9 text-[13px]"
                    />
                  </div>
                  <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg overflow-x-auto max-w-full">
                    {(
                      [
                        ['all', `All (${userCounts.all})`],
                        ['pending_review', `Pending (${userCounts.pending_review})`],
                        ['under_review', `Under Review (${userCounts.under_review})`],
                        ['active', `Active (${userCounts.active})`],
                        ['suspended', `Suspended (${userCounts.suspended})`],
                        ['rejected', `Rejected (${userCounts.rejected})`],
                        ['admins', `Admins (${userCounts.admins})`],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setUserFilter(val)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          userFilter === val
                            ? 'bg-white text-zinc-950 shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-950'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Desktop Table Column Headings */}
                {filteredUsers.length > 0 && (
                  <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-6 py-2.5 bg-zinc-50 border-b border-zinc-200/80 text-xs font-medium text-zinc-600">
                    <div className="col-span-5">Company</div>
                    <div className="col-span-2">Status</div>
                    <div className="col-span-1 text-right">Jobs</div>
                    <div className="col-span-4 text-right">Actions</div>
                  </div>
                )}

                <div className="divide-y divide-zinc-100">
                  {filteredUsers.map((u) => {
                    const safeWebsite =
                      u.companyWebsite && /^https?:\/\//i.test(u.companyWebsite)
                        ? u.companyWebsite
                        : '';
                    const vStatus = u.verificationStatus;
                    const isSelf =
                      u.uid === user.uid ||
                      (Boolean(currentEmail) && (u.email || '').toLowerCase() === currentEmail.toLowerCase());
                    const userStaffBadge = getUserStaffBadge(u);
                    const isStaffAccount = Boolean(userStaffBadge) || isBootstrapAdminEmail(u.email);
                    const canModifyTarget = !isSelf && (isAdminUser || !isStaffAccount);
                    const bucket = getAccountBucket(u);
                    const isPending = bucket === 'pending_review';
                    const isRejected = bucket === 'rejected';
                    const isUnderReview = bucket === 'under_review';
                    const isSuspended = bucket === 'suspended';
                    const isApproved = !isPending && !isRejected;
                    const rowBusy = busyUserUid === u.uid;
                    const userJobsCount = jobCountByCompanyId.get(u.uid) || 0;

                    return (
                      <div
                        key={u.uid}
                        className="px-5 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 lg:items-center gap-3 lg:gap-4 hover:bg-zinc-50/70 transition-colors"
                      >
                        <div className="lg:col-span-5 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedUser(u);
                                setEditCompanyName(u.companyName || '');
                              }}
                              className="font-semibold text-zinc-950 text-sm hover:underline transition-colors truncate text-left"
                            >
                              {u.companyName || 'Unnamed Company'}
                            </button>
                            {userStaffBadge && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700">
                                <Shield className="w-3.5 h-3.5 text-zinc-600" />
                                <span>{userStaffBadge === 'admin' ? 'Admin' : 'Moderator'}</span>
                              </span>
                            )}
                            {u.onboardingCompleted === false && (
                              <span className="text-xs text-zinc-500">· Incomplete onboarding</span>
                            )}
                          </div>
                          <p className="text-[13px] text-zinc-600 truncate">
                            {u.displayName}
                            {u.recruiterRole ? ` · ${u.recruiterRole}` : ''} · {u.email}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                            {u.country && <span>{u.country}</span>}
                            {u.industry && <span>{u.country ? '· ' : ''}{u.industry}</span>}
                            {typeof u.domainMatch === 'boolean' && (
                              <span className={u.domainMatch ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                                {(u.country || u.industry) ? '· ' : ''}
                                {u.domainMatch ? 'Domain match' : 'No domain match'}
                              </span>
                            )}
                            {typeof u.websiteReachable === 'boolean' && u.companyWebsite && (
                              <span className={u.websiteReachable ? 'text-emerald-700' : 'text-amber-700'}>
                                · {u.websiteReachable ? 'Site live' : 'Site unreachable'}
                              </span>
                            )}
                            {duplicateCompanySignals.has(u.uid) && (
                              <span className="text-red-700 font-medium">
                                · Possible {duplicateCompanySignals.get(u.uid)}
                              </span>
                            )}
                            {safeWebsite && (
                              <a
                                href={safeWebsite}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950 underline"
                              >
                                <span>{safeWebsite.replace(/^https?:\/\//i, '')}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          {vStatus === 'rejected' && u.rejectionReason && (
                            <p className="text-xs text-red-700 line-clamp-1">
                              Rejection reason: {u.rejectionReason}
                            </p>
                          )}
                          {isSuspended && u.suspensionReason && (
                            <p className="text-xs text-amber-800 line-clamp-1">
                              Suspension reason: {u.suspensionReason}
                            </p>
                          )}
                          {isUnderReview && u.reviewReason && (
                            <p className="text-xs text-sky-800 line-clamp-1">
                              Review note: {u.reviewReason}
                            </p>
                          )}
                        </div>

                        <div className="lg:col-span-2 text-xs space-y-0.5">
                          {isPending ? (
                            <span className="font-semibold text-amber-800">Pending Approval</span>
                          ) : isRejected ? (
                            <span className="font-semibold text-red-700">Rejected</span>
                          ) : isUnderReview ? (
                            <div>
                              <span className="font-semibold text-emerald-700">Active</span>
                              <span className="text-zinc-300 mx-1">·</span>
                              <span className="font-semibold text-sky-800">Under Review</span>
                            </div>
                          ) : (
                            <div>
                              <span
                                className={`font-semibold ${
                                  isSuspended ? 'text-amber-800' : 'text-emerald-700'
                                }`}
                              >
                                {isSuspended ? 'Suspended' : 'Active'}
                              </span>
                              <p className="text-zinc-500 mt-0.5">
                                {vStatus === 'domain_verified' ? 'Domain Verified' : 'Approved'}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="lg:col-span-1 lg:text-right text-xs text-zinc-600 tabular-nums">
                          <span className="lg:hidden text-zinc-500">Jobs: </span>
                          <span className="font-medium text-zinc-900">{userJobsCount}</span>
                        </div>

                        <div className="lg:col-span-4 flex flex-wrap lg:justify-end items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedUser(u);
                              setEditCompanyName(u.companyName || '');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 transition-colors whitespace-nowrap"
                          >
                            {vStatus === 'pending_review' ? 'Preview' : 'Details'}
                          </button>

                          {isSelf ? (
                            <span className="text-xs text-zinc-500 pl-1">Your account</span>
                          ) : !canModifyTarget ? (
                            <span className="text-xs text-zinc-500 pl-1">
                              {userStaffBadge === 'moderator' ? 'Protected moderator' : 'Protected admin'}
                            </span>
                          ) : (
                            <>
                              {isPending && (
                                <>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => void handleApproveUser(u)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => openRejectUserModal(u)}
                                    className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-800 text-xs font-medium hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {isRejected && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleApproveUser(u)}
                                  className="px-3 py-1.5 rounded-lg bg-zinc-950 text-white text-xs font-medium hover:bg-zinc-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                                >
                                  Approve
                                </button>
                              )}
                              {isApproved && (
                                <>
                                  {!isSuspended && !isUnderReview && (
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => openUnderReviewModal(u)}
                                      className="px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50/80 text-sky-900 text-xs font-medium hover:bg-sky-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                                    >
                                      Under Review
                                    </button>
                                  )}
                                  {isUnderReview && (
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => void handleClearUnderReview(u)}
                                      className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-medium hover:bg-emerald-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                                    >
                                      Complete Review
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => openStatusModal(u, isSuspended ? 'reactivate' : 'suspend')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 whitespace-nowrap ${
                                      isSuspended
                                        ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                                        : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                    }`}
                                  >
                                    {isSuspended ? 'Reactivate' : 'Suspend'}
                                  </button>
                                </>
                              )}
                              {isAdminUser && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => setRemoveTargetUser(u)}
                                  className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap"
                                >
                                  Remove
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <div className="p-10 text-center space-y-1">
                      <p className="text-sm font-medium text-zinc-900">No matching companies</p>
                      <p className="text-xs text-zinc-500">Try adjusting your search term or status filter.</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: TEAM & ROLES (ADMIN ONLY) */}
            {activeTab === 'roles' && isAdminUser && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleGrantRoleSubmit}
                  className="lg:col-span-5 rounded-xl border border-zinc-200 bg-white p-6 space-y-5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-zinc-900" />
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Add team member
                      </h2>
                    </div>
                    <p className="text-[13px] text-zinc-600 mt-1.5 leading-relaxed">
                      Enter a Gmail address to grant Admin or Moderator access. It activates immediately for existing accounts or on first Google sign-in.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="team-invite-email"
                      className="block text-xs font-medium text-zinc-700 mb-1.5"
                    >
                      Google email address
                    </label>
                    <input
                      id="team-invite-email"
                      type="email"
                      required
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      placeholder="teammate@gmail.com"
                      className="saas-input text-[13px]"
                    />
                  </div>

                  <div>
                    <p className="text-xs font-medium text-zinc-700 mb-2">Access role</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(
                        [
                          {
                            id: 'moderator' as StaffRole,
                            title: 'Moderator',
                            desc: 'Review companies and moderate jobs',
                          },
                          {
                            id: 'admin' as StaffRole,
                            title: 'Super Admin',
                            desc: 'Manage team, keys, agents, and policies',
                          },
                        ] as const
                      ).map((opt) => {
                        const selected = newStaffRole === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setNewStaffRole(opt.id)}
                            className={`text-left px-3.5 py-3 rounded-lg border transition-colors ${
                              selected
                                ? 'bg-zinc-50 border-zinc-950 ring-1 ring-zinc-950/10 text-zinc-950'
                                : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:border-zinc-300'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13px] font-semibold">{opt.title}</span>
                              <span
                                className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  selected
                                    ? 'border-zinc-950 bg-zinc-950 text-white'
                                    : 'border-zinc-300 bg-white'
                                }`}
                              >
                                {selected && <Check className="w-2.5 h-2.5" />}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-600 mt-1 leading-snug">{opt.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingStaffRole}
                    className="w-full sm:w-auto saas-btn-primary py-2.5 px-5 text-[13px]"
                  >
                    {savingStaffRole ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>{savingStaffRole ? 'Granting Access...' : 'Grant Access'}</span>
                  </button>
                </form>

                <div className="lg:col-span-7 rounded-xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-200/80 flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Admin &amp; Moderator directory
                      </h2>
                      <p className="text-xs text-zinc-600 mt-0.5">
                        Moderators cannot alter roles, API keys, AI agents, or Admin accounts.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-zinc-500 tabular-nums shrink-0 mt-0.5">
                      {roleInvites.length + legacyAdminsWithoutInvite.length + 1} members
                    </span>
                  </div>

                  <div className="divide-y divide-zinc-100">
                    {/* Immutable Primary Owner */}
                    <div className="px-6 py-4 flex items-center justify-between gap-4 bg-zinc-50/70">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-zinc-950 truncate">
                            {SUPER_ADMIN_EMAIL}
                          </span>
                          <span className="text-zinc-300">·</span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900">
                            <Shield className="w-3.5 h-3.5" />
                            <span>Primary Owner</span>
                          </span>
                        </div>
                        <p className="text-xs text-zinc-600 mt-0.5">
                          Full platform authority · Protected account
                        </p>
                      </div>
                    </div>

                    {roleInvites.map((inv) => {
                      const rowBusy = busyStaffKey === inv.id;
                      const isSelf = Boolean(currentEmail) && inv.email.toLowerCase() === currentEmail.toLowerCase();
                      const nextRole: StaffRole = inv.role === 'admin' ? 'moderator' : 'admin';
                      const claimed = Boolean(
                        inv.claimedUid ||
                          adminsList.some(
                            (a) => (a.email || '').toLowerCase() === inv.email.toLowerCase()
                          )
                      );

                      return (
                        <div
                          key={inv.id}
                          className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-medium text-zinc-950 truncate">
                                {inv.email}
                              </span>
                              <span className="text-zinc-300">·</span>
                              <span className="text-xs font-semibold text-zinc-800">
                                {inv.role === 'admin' ? 'Super Admin' : 'Moderator'}
                              </span>
                              <span className="text-zinc-300">·</span>
                              <span
                                className={`text-xs font-medium ${
                                  claimed ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {claimed ? 'Active' : 'Pending Sign-In'}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 mt-0.5 truncate">
                              Added by {inv.grantedByEmail}
                            </p>
                          </div>

                          {!isSelf && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() =>
                                  void handleSwitchStaffRole(inv.email, nextRole, inv.id)
                                }
                                className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                {inv.role === 'admin' ? 'Set Moderator' : 'Make Admin'}
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() =>
                                  void handleRevokeStaffAccess({
                                    email: inv.email,
                                    inviteId: inv.id,
                                    uid: inv.claimedUid,
                                    key: inv.id,
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                Revoke
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {legacyAdminsWithoutInvite.map((adm) => {
                      const rowBusy = busyStaffKey === adm.uid;
                      const admRole: StaffRole = adm.role === 'moderator' ? 'moderator' : 'admin';
                      const nextRole: StaffRole = admRole === 'admin' ? 'moderator' : 'admin';
                      const isSelf = adm.uid === user.uid;

                      return (
                        <div
                          key={adm.uid}
                          className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-medium text-zinc-950 truncate">
                                {adm.email}
                              </span>
                              <span className="text-zinc-300">·</span>
                              <span className="text-xs font-semibold text-zinc-800">
                                {admRole === 'admin' ? 'Super Admin' : 'Moderator'}
                              </span>
                            </div>
                            <p className="text-xs text-zinc-500 mt-0.5 font-mono truncate">
                              UID: {adm.uid}
                            </p>
                          </div>

                          {!isSelf && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() =>
                                  void handleSwitchStaffRole(adm.email, nextRole, adm.uid)
                                }
                                className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                {admRole === 'admin' ? 'Set Moderator' : 'Make Admin'}
                              </button>
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() =>
                                  void handleRevokeStaffAccess({
                                    email: adm.email,
                                    uid: adm.uid,
                                    key: adm.uid,
                                  })
                                }
                                className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                Revoke
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Staff Role Permissions Matrix */}
                <div className="lg:col-span-12 rounded-xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-200/80">
                    <h3 className="font-display text-base font-semibold text-zinc-950">
                      Permissions matrix
                    </h3>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      Summary of actions available to each staff role.
                    </p>
                  </div>
                  <div className="sm:overflow-x-auto">
                    <table className="block sm:table w-full text-left text-[13px]">
                      <thead className="hidden sm:table-header-group bg-zinc-50 border-b border-zinc-200 text-xs font-medium text-zinc-600">
                        <tr>
                          <th className="px-6 py-3 font-medium">Capability</th>
                          <th className="px-6 py-3 font-medium text-center w-36">Moderator</th>
                          <th className="px-6 py-3 font-medium text-center w-36">Super Admin</th>
                        </tr>
                      </thead>
                      <tbody className="block sm:table-row-group divide-y divide-zinc-100 text-zinc-700">
                        {(
                          [
                            ['Approve or suspend non-admin company workspaces', true, true],
                            ['Review verification queue, documents, and audit log', true, true],
                            ['Save internal review notes and request profile updates', true, true],
                            ['Approve, reject, suspend, or revoke public Verified badge', false, true],
                            ['Publish or unpublish draft and live job postings', true, true],
                            ['Manage API keys, email, cron, and AI agent configuration', false, true],
                            ['Invite, switch, or revoke staff roles and delete records', false, true],
                          ] as const
                        ).map(([cap, modAllowed, admAllowed]) => (
                          <tr key={cap} className="block sm:table-row px-5 py-3.5 sm:p-0 space-y-2 sm:space-y-0 hover:bg-slate-50/70">
                            <td className="block sm:table-cell sm:px-6 sm:py-3.5 font-medium sm:font-normal text-zinc-900 sm:text-zinc-700">{cap}</td>
                            <td className="inline-flex sm:table-cell items-center gap-1.5 mr-4 sm:mr-0 sm:px-6 sm:py-3.5 sm:text-center">
                              <span className="sm:hidden text-xs text-zinc-500">Moderator:</span>
                              {modAllowed ? (
                                <Check
                                  className="w-4 h-4 text-emerald-700 sm:mx-auto"
                                  aria-label="Allowed"
                                />
                              ) : (
                                <Minus
                                  className="w-4 h-4 text-zinc-300 sm:mx-auto"
                                  aria-label="Not allowed"
                                />
                              )}
                            </td>
                            <td className="inline-flex sm:table-cell items-center gap-1.5 sm:px-6 sm:py-3.5 sm:text-center">
                              <span className="sm:hidden text-xs text-zinc-500">Super Admin:</span>
                              {admAllowed ? (
                                <Check
                                  className="w-4 h-4 text-emerald-700 sm:mx-auto"
                                  aria-label="Allowed"
                                />
                              ) : (
                                <Minus
                                  className="w-4 h-4 text-zinc-300 sm:mx-auto"
                                  aria-label="Not allowed"
                                />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: AI API KEYS & ROTATION (ADMIN ONLY) */}
            {activeTab === 'keys' && isAdminUser && (
              <div className="space-y-6">
                {activeProviderHasNoKeys && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3.5 flex items-start gap-2.5 text-[13px] text-amber-950">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      No active AI API keys yet. Choose a platform in the <strong>Add API key</strong> section below, pick a recommended model, and paste your key to enable AI features.
                    </span>
                  </div>
                )}

                {/* Key Rotation Controls & Saved Keys Pool */}
                <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Key rotation pool ({(agentStatus?.keyRotation.slots || []).length})
                      </h2>
                      <p className="text-xs text-zinc-600 mt-0.5">
                        Add two or more keys (same or mixed providers) to automatically rotate and bypass free rate limits.
                      </p>
                    </div>
                  </div>

                  {/* Clean Matched Light Segmented Controls */}
                  <div className="px-6 py-3 bg-zinc-50 border-b border-zinc-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-zinc-600">Strategy:</span>
                      <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-lg">
                        {(
                          [
                            ['round_robin', 'Round-Robin'],
                            ['least_used', 'Least Used'],
                            ['failover', 'Failover'],
                          ] as const
                        ).map(([mode, label]) => {
                          const active = agentStatus?.keyRotation.strategy === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => void handleChangeStrategy(mode)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-950'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-zinc-600">Scope:</span>
                      <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-lg">
                        {(
                          [
                            ['unified', 'All Providers'],
                            ['single_provider', 'Single Provider'],
                          ] as const
                        ).map(([scope, label]) => {
                          const active = (agentStatus?.keyRotation.rotationScope || 'unified') === scope;
                          return (
                            <button
                              key={scope}
                              type="button"
                              onClick={() => void handleChangeRotationScope(scope)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-950 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-950'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {pingResult && (
                    <div
                      className={`px-6 py-3.5 border-b text-xs space-y-2 ${
                        pingOk
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                          : 'bg-red-50 border-red-200 text-red-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-mono font-medium truncate">{pingResult}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setPingResult('');
                            setRotationTestResults([]);
                          }}
                          className={`text-xs font-semibold shrink-0 ${
                            pingOk
                              ? 'text-emerald-700 hover:text-emerald-950'
                              : 'text-red-700 hover:text-red-950'
                          }`}
                        >
                          Clear
                        </button>
                      </div>
                      {rotationTestResults.length > 0 && (
                        <div
                          className={`divide-y border-t pt-2 font-mono text-xs ${
                            pingOk
                              ? 'divide-emerald-200/70 border-emerald-200/80'
                              : 'divide-red-200/70 border-red-200/80'
                          }`}
                        >
                          {rotationTestResults.map((r) => {
                            const isInvalidKey =
                              !r.ok &&
                              /401|403|invalid_api_key|api_key_invalid|invalid api key/i.test(
                                r.error || ''
                              );
                            return (
                              <div key={r.slotId} className="py-1.5 space-y-0.5">
                                <div className="flex items-center justify-between gap-3">
                                  <span className="truncate">
                                    {r.provider === 'openai_compatible' ? 'OpenRouter' : 'Groq'} · {r.model}
                                  </span>
                                  <span
                                    className={
                                      r.ok
                                        ? 'text-emerald-700 font-semibold shrink-0'
                                        : 'text-red-700 font-semibold shrink-0'
                                    }
                                  >
                                    {r.ok ? `OK (${r.latencyMs}ms)` : `ERR: ${r.error || 'Failed'}`}
                                  </span>
                                </div>
                                {isInvalidKey && (
                                  <p className="font-sans text-xs text-red-800">
                                    Tip: Invalid or expired key — delete this row and paste a fresh API key.
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="divide-y divide-zinc-100">
                    {(agentStatus?.keyRotation.slots || []).map((slot) => {
                      const isEditingSlot = editingSlotId === slot.slotId && editSlotDraft;
                      const slotSuggestions = Array.from(
                        new Set([
                          ...(agentStatus?.keyRotation.providers.find(
                            (p) => p.id === slot.provider
                          )?.presetModels || []),
                          ...(fetchedModelsByProvider[slot.provider] || []),
                        ])
                      ).filter((m) => isModelCompatibleWithProvider(m, slot.provider));

                      return (
                        <div key={slot.slotId} className="px-6 py-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                                <span className="font-semibold text-zinc-950">
                                  {slot.provider === 'openai_compatible' ? 'OpenRouter' : 'Groq'}
                                </span>
                                <span className="font-mono text-xs text-zinc-600">{slot.keyHint}</span>
                                <span className="text-zinc-300">·</span>
                                <span
                                  className={`text-xs font-semibold capitalize ${
                                    slot.status === 'active'
                                      ? 'text-emerald-700'
                                      : slot.status === 'cooldown'
                                        ? 'text-amber-700'
                                        : 'text-zinc-500'
                                  }`}
                                >
                                  {slot.status === 'cooldown'
                                    ? `Cooldown (${slot.cooldownRemainingSec}s)`
                                    : slot.status}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-600">
                                <span className="font-mono text-zinc-800">{slot.model}</span>
                                <span className="text-zinc-300">·</span>
                                <span className="tabular-nums">
                                  {slot.requestsHandled} requests · {slot.errorCount} errors
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 text-xs shrink-0">
                              {slot.source === 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingSlotId === slot.slotId) {
                                      setEditingSlotId(null);
                                      setEditSlotDraft(null);
                                    } else {
                                      setEditingSlotId(slot.slotId);
                                      setEditSlotDraft({
                                        label: slot.envVarName,
                                        model: slot.model,
                                        baseUrl: slot.baseUrl || '',
                                      });
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                                >
                                  {isEditingSlot ? 'Cancel' : 'Edit Model'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void handleToggleSlot(slot.slotId, slot.status !== 'disabled')
                                }
                                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                              >
                                {slot.status === 'disabled' ? 'Enable' : 'Disable'}
                              </button>
                              {slot.source === 'admin' && (
                                <button
                                  type="button"
                                  disabled={deletingSlotId === slot.slotId}
                                  onClick={() => void handleDeleteRuntimeKey(slot.slotId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>{deletingSlotId === slot.slotId ? 'Deleting...' : 'Delete'}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditingSlot && editSlotDraft && (
                            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 space-y-2.5">
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  list={`model-suggestions-${slot.provider}`}
                                  value={editSlotDraft.model}
                                  onChange={(e) =>
                                    setEditSlotDraft({
                                      ...editSlotDraft,
                                      model: e.target.value,
                                    })
                                  }
                                  placeholder="Model ID"
                                  className="saas-input py-2 text-xs font-mono flex-1 bg-white"
                                />
                                <button
                                  type="button"
                                  disabled={savingSlotId === slot.slotId}
                                  onClick={() => void handleSaveSlotEdit(slot.slotId)}
                                  className="saas-btn-primary px-4 py-2 text-xs whitespace-nowrap"
                                >
                                  {savingSlotId === slot.slotId ? 'Saving...' : 'Save Model'}
                                </button>
                              </div>
                              {slotSuggestions.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {slotSuggestions.slice(0, 6).map((m) => (
                                    <button
                                      key={m}
                                      type="button"
                                      onClick={() =>
                                        setEditSlotDraft({ ...editSlotDraft, model: m })
                                      }
                                      className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                                        editSlotDraft.model.trim() === m
                                          ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-medium'
                                          : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                                      }`}
                                    >
                                      {m}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {(agentStatus?.keyRotation.slots || []).length === 0 && (
                      <div className="py-10 px-6 text-center space-y-1">
                        <p className="text-sm font-medium text-zinc-900">No API keys saved yet</p>
                        <p className="text-xs text-zinc-500">
                          Choose a platform below and paste your API key to begin.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Add API Key Balanced Form Card */}
                <form
                  onSubmit={handleAddRuntimeKey}
                  className="rounded-xl border border-zinc-200 bg-white p-6 space-y-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-200/80">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-zinc-900" />
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Add API key
                      </h2>
                    </div>
                    <span className="text-xs text-zinc-500">Groq Cloud &amp; OpenRouter</span>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    {/* Left Column: Step 1 & Step 3 */}
                    <div className="space-y-6">
                      <div className="space-y-2.5">
                        <p className="text-xs font-semibold text-zinc-800">1. Choose LLM platform</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {LLM_PLATFORMS_2026.map((platform) => {
                            const active = platformChoice === platform.id;
                            return (
                              <button
                                key={platform.id}
                                type="button"
                                onClick={() => handlePlatformChoiceChange(platform.id)}
                                className={`text-left px-3.5 py-3 rounded-lg border transition-colors ${
                                  active
                                    ? 'bg-zinc-50 border-zinc-950 ring-1 ring-zinc-950/10 text-zinc-950'
                                    : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[13px] font-semibold truncate">
                                    {platform.name}
                                  </span>
                                  <span
                                    className={`h-4 w-4 rounded-full border flex items-center justify-center shrink-0 ${
                                      active
                                        ? 'border-zinc-950 bg-zinc-950 text-white'
                                        : 'border-zinc-300 bg-white'
                                    }`}
                                  >
                                    {active && <Check className="w-2.5 h-2.5" />}
                                  </span>
                                </div>
                                <div className="text-xs text-zinc-600 mt-1 truncate">
                                  {platform.freeTier}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="new-api-key-input"
                          className="block text-xs font-semibold text-zinc-800"
                        >
                          3. Paste API key
                        </label>
                        <input
                          id="new-api-key-input"
                          type="password"
                          value={newKeyValue}
                          onChange={(e) => handleKeyInputChange(e.target.value)}
                          placeholder={`Paste ${LLM_PLATFORMS_2026.find((p) => p.id === platformChoice)?.keyHint || 'API key'}`}
                          autoComplete="off"
                          className="saas-input text-[13px] font-mono"
                        />
                        <p className="text-xs text-zinc-500">
                          Spaces are cleaned automatically and mismatched provider keys are detected before saving.
                        </p>
                        {autoFixedNote && (
                          <p
                            className={`text-xs rounded-lg px-3 py-2 border font-medium ${
                              autoFixedNote.startsWith('Only ')
                                ? 'bg-red-50 border-red-200 text-red-900'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            }`}
                          >
                            {autoFixedNote}
                          </p>
                        )}
                      </div>

                      <div>
                        <button
                          type="submit"
                          disabled={addingKey}
                          className="w-full sm:w-auto saas-btn-primary py-2.5 px-5 text-[13px]"
                        >
                          <Plus className="w-4 h-4" />
                          <span>{addingKey ? 'Verifying & Saving...' : 'Save Key to Rotation Pool'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Right Column: Step 2 Model Catalog */}
                    {(() => {
                      const activePreset =
                        LLM_PLATFORMS_2026.find((p) => p.id === platformChoice) || LLM_PLATFORMS_2026[0];
                      const liveFetched = (fetchedModelsByProvider[newKeyProvider] || []).filter(
                        (m) =>
                          isModelCompatibleWithProvider(m, newKeyProvider) &&
                          !activePreset.models.some((pm) => pm.id === m)
                      );

                      return (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-zinc-800">
                              2. Recommended free models ({activePreset.name})
                            </p>
                            {fetchingModels && (
                              <span className="text-xs text-zinc-500">Checking live models...</span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-2">
                            {activePreset.models.map((m) => {
                              const selected = newKeyModel.trim() === m.id;
                              const isLegacy = /legacy/i.test(m.tag);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => {
                                    setModelManuallyEdited(true);
                                    setNewKeyModel(m.id);
                                  }}
                                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                                    selected
                                      ? 'bg-zinc-50 border-zinc-950 ring-1 ring-zinc-950/10 text-zinc-950'
                                      : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <span className="flex items-center gap-2 min-w-0">
                                      <span
                                        className={`h-3.5 w-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                                          selected
                                            ? 'border-zinc-950 bg-zinc-950 text-white'
                                            : 'border-zinc-300 bg-white'
                                        }`}
                                      >
                                        {selected && <Check className="w-2.5 h-2.5" />}
                                      </span>
                                      <span className="font-mono text-xs font-medium truncate">
                                        {m.id}
                                      </span>
                                    </span>
                                    <span
                                      className={`text-xs font-medium shrink-0 ${
                                        isLegacy
                                          ? 'text-amber-700'
                                          : selected
                                            ? 'text-zinc-900'
                                            : 'text-zinc-600'
                                      }`}
                                    >
                                      {m.tag}
                                    </span>
                                  </div>
                                  <p className="text-xs text-zinc-500 mt-1 pl-5 truncate">
                                    {m.note}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1 space-y-1.5">
                            <label
                              htmlFor="custom-model-id"
                              className="block text-xs font-medium text-zinc-700"
                            >
                              Model ID (custom or selected above)
                            </label>
                            <input
                              id="custom-model-id"
                              type="text"
                              list={`model-suggestions-${newKeyProvider}`}
                              value={newKeyModel}
                              onChange={(e) => {
                                setModelManuallyEdited(true);
                                setNewKeyModel(e.target.value);
                              }}
                              placeholder="Enter any compatible model ID"
                              className="saas-input text-[13px] font-mono"
                            />
                            <datalist id={`model-suggestions-${newKeyProvider}`}>
                              {[...activePreset.models.map((m) => m.id), ...liveFetched].map((m) => (
                                <option key={m} value={m} />
                              ))}
                            </datalist>
                          </div>

                          {liveFetched.length > 0 && (
                            <div className="pt-1 space-y-2">
                              <p className="text-xs font-medium text-zinc-600">
                                Live models fetched for your account
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {liveFetched.slice(0, 6).map((m) => {
                                  const selected = newKeyModel.trim() === m;
                                  return (
                                    <button
                                      key={m}
                                      type="button"
                                      onClick={() => {
                                        setModelManuallyEdited(true);
                                        setNewKeyModel(m);
                                      }}
                                      className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                                        selected
                                          ? 'bg-zinc-100 text-zinc-950 border-zinc-950 font-medium'
                                          : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
                                      }`}
                                    >
                                      {m}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </form>
              </div>
            )}

            {/* TAB: EMAIL DELIVERY (ADMIN ONLY) */}
            {activeTab === 'email' && isAdminUser && (
              <div className="space-y-6">
                <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-200/80">
                    <div className="flex items-start gap-2.5">
                      <Mail className="w-4 h-4 text-zinc-900 mt-1 shrink-0" />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h2 className="font-display text-base font-semibold text-zinc-950">
                            Google Mail delivery
                          </h2>
                          <span className="text-zinc-300">·</span>
                          <span
                            className={`text-xs font-semibold whitespace-nowrap ${
                              agentStatus?.smtpConfigured ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {agentStatus?.smtpConfigured
                              ? `Configured (${agentStatus.emailConfig?.providerLabel || agentStatus.emailProviderLabel || 'Google Mail'})`
                              : 'Not Configured'}
                          </span>
                        </div>
                        <p className="text-[13px] text-zinc-600 mt-1">
                          Use Google Apps Script (HTTPS relay without SMTP ports) or Gmail SMTP with an App Password.
                        </p>
                      </div>
                    </div>
                    {agentStatus?.emailConfig?.configured && agentStatus.emailConfig.source === 'admin' && (
                      <button
                        type="button"
                        disabled={savingEmailConfig}
                        onClick={() => void handleClearEmailConfig()}
                        className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap self-start sm:self-auto"
                      >
                        Disconnect Email
                      </button>
                    )}
                  </div>

                  {agentStatus?.emailConfig?.configured && (
                    <dl className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-4 py-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                      <div>
                        <dt className="text-zinc-500">Driver</dt>
                        <dd className="mt-0.5 font-medium text-zinc-900">
                          {agentStatus.emailConfig.providerLabel}
                        </dd>
                      </div>
                      {agentStatus.emailConfig.senderEmail && (
                        <div>
                          <dt className="text-zinc-500">Sender email</dt>
                          <dd className="mt-0.5 font-mono text-zinc-900 truncate">
                            {agentStatus.emailConfig.senderEmail}
                          </dd>
                        </div>
                      )}
                      {agentStatus.emailConfig.senderName && (
                        <div>
                          <dt className="text-zinc-500">From name</dt>
                          <dd className="mt-0.5 font-medium text-zinc-900">
                            {agentStatus.emailConfig.senderName}
                          </dd>
                        </div>
                      )}
                      {agentStatus.emailConfig.keyHint && (
                        <div>
                          <dt className="text-zinc-500">
                            {agentStatus.emailConfig.deliveryMethod === 'apps_script'
                              ? 'Webhook secret'
                              : 'App passkey'}
                          </dt>
                          <dd className="mt-0.5 font-mono text-zinc-900">
                            {agentStatus.emailConfig.keyHint}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <form onSubmit={handleSaveEmailConfig} className="lg:col-span-7 space-y-5">
                      {/* Clean Light Segmented Delivery Method Switcher */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-lg">
                        <button
                          type="button"
                          onClick={() => {
                            setEmailDeliveryMethodInput('apps_script');
                            setEmailSaveResult(null);
                            if (
                              !appsScriptSecretInput &&
                              !(
                                agentStatus?.emailConfig?.configured &&
                                agentStatus.emailConfig.deliveryMethod === 'apps_script'
                              )
                            ) {
                              setAppsScriptSecretInput(generateAppsScriptSecret());
                            }
                          }}
                          className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors text-center ${
                            emailDeliveryMethodInput === 'apps_script'
                              ? 'bg-white text-zinc-950 shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-950'
                          }`}
                        >
                          Google Apps Script (HTTPS)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEmailDeliveryMethodInput('smtp');
                            setEmailSaveResult(null);
                          }}
                          className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors text-center ${
                            emailDeliveryMethodInput === 'smtp'
                              ? 'bg-white text-zinc-950 shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-950'
                          }`}
                        >
                          Gmail SMTP (Ports 587 / 465)
                        </button>
                      </div>

                      {emailDeliveryMethodInput === 'apps_script' ? (
                        <div className="space-y-4">
                          <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-4 space-y-3 text-xs">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div>
                                <p className="text-[13px] font-semibold text-zinc-950">
                                  Free Google Apps Script relay
                                </p>
                                <p className="text-xs text-zinc-600 mt-0.5">
                                  Runs inside your Gmail account over HTTPS (443) so it works on hosts that block outbound SMTP.
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <a
                                  href="https://script.new"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                                >
                                  <span>Open script.new</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyAppsScriptCode()}
                                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                    copiedAppsScriptCode
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                      : 'bg-white border-zinc-300 text-zinc-900 hover:bg-zinc-100'
                                  }`}
                                >
                                  {copiedAppsScriptCode ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                  <span>{copiedAppsScriptCode ? 'Copied Code.gs' : 'Copy Code.gs'}</span>
                                </button>
                              </div>
                            </div>

                            <ol className="list-decimal list-inside space-y-1.5 text-xs text-zinc-700 leading-relaxed">
                              <li>
                                Click <strong>Copy Code.gs</strong>, open <span className="font-mono">script.new</span>, replace any starter code, and paste it.
                              </li>
                              <li>
                                Click <strong>Deploy → New deployment → Web app</strong>.
                              </li>
                              <li>
                                Set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then deploy and authorize access.
                              </li>
                              <li>
                                Paste the generated <span className="font-mono">/exec</span> URL below and click <strong>Save &amp; Verify</strong>.
                              </li>
                            </ol>

                            <details className="pt-1">
                              <summary className="cursor-pointer text-xs font-medium text-zinc-700 hover:text-zinc-950 select-none">
                                View Code.gs script (secret pre-filled)
                              </summary>
                              <pre className="mt-2.5 p-3 rounded-lg bg-zinc-950 text-zinc-100 text-xs font-mono overflow-x-auto leading-relaxed">
                                {buildAppsScriptCode(appsScriptSecretInput)}
                              </pre>
                            </details>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="sm:col-span-2">
                              <label
                                htmlFor="apps-script-url"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Google Apps Script web app URL
                              </label>
                              <input
                                id="apps-script-url"
                                type="url"
                                required
                                value={appsScriptUrlInput}
                                onChange={(e) => {
                                  setAppsScriptUrlInput(e.target.value);
                                  if (emailSaveResult) setEmailSaveResult(null);
                                }}
                                placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                                className="saas-input text-[13px] font-mono"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <label
                                  htmlFor="apps-script-secret"
                                  className="block text-xs font-medium text-zinc-700"
                                >
                                  Webhook secret
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAppsScriptSecretInput(generateAppsScriptSecret());
                                    setShowAppsScriptSecret(true);
                                    if (emailSaveResult) setEmailSaveResult(null);
                                  }}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-950"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Generate New Secret</span>
                                </button>
                              </div>
                              <div className="relative">
                                <input
                                  id="apps-script-secret"
                                  type={showAppsScriptSecret ? 'text' : 'password'}
                                  value={appsScriptSecretInput}
                                  onChange={(e) => {
                                    setAppsScriptSecretInput(e.target.value);
                                    if (emailSaveResult) setEmailSaveResult(null);
                                  }}
                                  placeholder={
                                    agentStatus?.emailConfig?.configured &&
                                    agentStatus.emailConfig.deliveryMethod === 'apps_script'
                                      ? 'Saved (leave blank to keep current secret)'
                                      : 'Auto-generated secret matching Code.gs'
                                  }
                                  autoComplete="new-password"
                                  className="saas-input text-[13px] font-mono pr-10"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAppsScriptSecret((prev) => !prev)}
                                  aria-label={showAppsScriptSecret ? 'Hide Webhook Secret' : 'Show Webhook Secret'}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900"
                                >
                                  {showAppsScriptSecret ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </div>
                            <div>
                              <label
                                htmlFor="email-sender-name-as"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Sender display name
                              </label>
                              <input
                                id="email-sender-name-as"
                                type="text"
                                value={emailSenderNameInput}
                                onChange={(e) => setEmailSenderNameInput(e.target.value)}
                                placeholder="HireMe"
                                className="saas-input text-[13px]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="email-sender-addr-as"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Sender Gmail address (optional)
                              </label>
                              <input
                                id="email-sender-addr-as"
                                type="email"
                                value={emailSmtpUserInput}
                                onChange={(e) => {
                                  setEmailSmtpUserInput(e.target.value);
                                  if (emailSaveResult) setEmailSaveResult(null);
                                }}
                                placeholder="Auto-detected on verify"
                                className="saas-input text-[13px] font-mono"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div>
                              <p className="text-[13px] font-semibold text-zinc-950">Google Mail SMTP</p>
                              <p className="text-xs text-zinc-600 mt-0.5">
                                Connects directly to <span className="font-mono">smtp.gmail.com</span>. Some free hosting tiers block outbound SMTP ports.
                              </p>
                            </div>
                            <a
                              href="https://myaccount.google.com/apppasswords"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 underline shrink-0"
                            >
                              <span>Create App Password</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                              <label
                                htmlFor="smtp-gmail-address"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Gmail address
                              </label>
                              <input
                                id="smtp-gmail-address"
                                type="email"
                                required
                                value={emailSmtpUserInput}
                                onChange={(e) => {
                                  setEmailSmtpUserInput(e.target.value);
                                  if (emailSaveResult) setEmailSaveResult(null);
                                }}
                                placeholder="yourname@gmail.com"
                                className="saas-input text-[13px] font-mono"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="smtp-app-password"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Google App Password (16 characters)
                              </label>
                              <div className="relative">
                                <input
                                  id="smtp-app-password"
                                  type={showSmtpPass ? 'text' : 'password'}
                                  value={emailSmtpPassInput}
                                  onChange={(e) => {
                                    setEmailSmtpPassInput(e.target.value);
                                    if (emailSaveResult) setEmailSaveResult(null);
                                  }}
                                  placeholder={
                                    agentStatus?.emailConfig?.configured &&
                                    agentStatus.emailConfig.deliveryMethod !== 'apps_script'
                                      ? 'Saved (leave blank to keep current passkey)'
                                      : 'abcd efgh ijkl mnop'
                                  }
                                  autoComplete="new-password"
                                  className="saas-input text-[13px] font-mono pr-10"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowSmtpPass((prev) => !prev)}
                                  aria-label={showSmtpPass ? 'Hide App Password' : 'Show App Password'}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900"
                                >
                                  {showSmtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                              <p className="text-xs text-zinc-500 mt-1">
                                Spaces are removed automatically. Requires 2-Step Verification.
                              </p>
                            </div>
                            <div>
                              <label
                                htmlFor="smtp-sender-name"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Sender display name
                              </label>
                              <input
                                id="smtp-sender-name"
                                type="text"
                                value={emailSenderNameInput}
                                onChange={(e) => setEmailSenderNameInput(e.target.value)}
                                placeholder="HireMe"
                                className="saas-input text-[13px]"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="smtp-host"
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                SMTP host &amp; port
                              </label>
                              <div className="grid grid-cols-1 min-[360px]:grid-cols-[minmax(0,1fr)_7.75rem] gap-2">
                                <input
                                  id="smtp-host"
                                  type="text"
                                  value={emailSmtpHostInput}
                                  onChange={(e) => setEmailSmtpHostInput(e.target.value)}
                                  placeholder="smtp.gmail.com"
                                  className="saas-input text-[13px] font-mono min-w-0"
                                />
                                <select
                                  value={emailSmtpPortInput}
                                  onChange={(e) => setEmailSmtpPortInput(Number(e.target.value) || 587)}
                                  className="saas-input text-[13px] font-mono"
                                  aria-label="SMTP port"
                                >
                                  <option value={587}>587 (TLS)</option>
                                  <option value={465}>465 (SSL)</option>
                                </select>
                              </div>
                            </div>
                          </div>
                        </>
                      )}

                      <div className="space-y-3 pt-1">
                        <button
                          type="submit"
                          disabled={savingEmailConfig}
                          className="saas-btn-primary py-2.5 px-5 text-[13px] w-full sm:w-auto"
                        >
                          {savingEmailConfig && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>
                            {savingEmailConfig
                              ? 'Verifying & Saving...'
                              : emailDeliveryMethodInput === 'apps_script'
                                ? 'Save & Verify Apps Script'
                                : 'Save & Verify Gmail SMTP'}
                          </span>
                        </button>

                        {emailSaveResult && (
                          <div
                            role="alert"
                            aria-live="polite"
                            className={`rounded-lg px-4 py-3 border text-xs leading-relaxed font-medium ${
                              emailSaveResult.ok
                                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                                : 'bg-red-50 text-red-900 border-red-200'
                            }`}
                          >
                            {emailSaveResult.text}
                          </div>
                        )}
                      </div>
                    </form>

                    {/* Live Test Delivery Box */}
                    <div className="lg:col-span-5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-5 space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-zinc-950">Send test email</h3>
                        <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                          Send a live email through your active driver to verify inbox delivery end-to-end.
                        </p>
                      </div>
                      <div>
                        <label
                          htmlFor="email-test-recipient"
                          className="block text-xs font-medium text-zinc-700 mb-1.5"
                        >
                          Test recipient email
                        </label>
                        <input
                          id="email-test-recipient"
                          type="email"
                          value={emailTestRecipient}
                          onChange={(e) => setEmailTestRecipient(e.target.value)}
                          placeholder={currentEmail || 'admin@gmail.com'}
                          className="saas-input text-[13px] bg-white"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={testingEmailConfig || !agentStatus?.smtpConfigured}
                        onClick={() => void handleSendTestEmail()}
                        className="w-full saas-btn-secondary py-2.5 px-4 text-[13px] disabled:opacity-50"
                      >
                        {testingEmailConfig ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        <span>{testingEmailConfig ? 'Sending Test Email...' : 'Send Test Email'}</span>
                      </button>
                      {!agentStatus?.smtpConfigured && (
                        <p className="text-xs text-zinc-500">
                          Save and verify an email driver first to send a test email.
                        </p>
                      )}
                      {emailTestResult && (
                        <p
                          role="alert"
                          className={`text-xs rounded-lg px-3.5 py-2.5 border font-medium ${
                            emailTestResult.ok
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                              : 'bg-red-50 border-red-200 text-red-900'
                          }`}
                        >
                          {emailTestResult.text}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: AUTOMATED CLEANUP & CRON (ADMIN ONLY) */}
            {activeTab === 'cron' && isAdminUser && (() => {
              const cronEndpointUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}${
                agentStatus?.cronConfig?.endpointPath || '/api/cron/run-retention'
              }`;
              const cronConfigured = Boolean(
                agentStatus?.cronConfig?.configured || agentStatus?.cronConfigured
              );
              const cronSource = agentStatus?.cronConfig?.source || 'none';
              const saReady = Boolean(agentStatus?.serviceAccount?.configured);
              return (
                <div className="space-y-6">
                  <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-200/80">
                      <div className="flex items-start gap-2.5">
                        <Clock className="w-4 h-4 text-zinc-900 mt-1 shrink-0" />
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-display text-base font-semibold text-zinc-950">
                              Retention purge webhook
                            </h2>
                            <span className="text-zinc-300">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                cronConfigured ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {cronConfigured
                                ? cronSource === 'env'
                                  ? 'Configured (Server Env)'
                                  : 'Configured (Admin Panel)'
                                : 'Not Configured'}
                            </span>
                          </div>
                          <p className="text-[13px] text-zinc-600 mt-1 leading-relaxed">
                            Manage the secret key for your hourly 24-hour CV and interview auto-purge webhook right from this panel.
                          </p>
                        </div>
                      </div>
                      {cronSource === 'admin' && (
                        <button
                          type="button"
                          disabled={savingCronConfig}
                          onClick={() => void handleClearCronConfig()}
                          className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors whitespace-nowrap self-start sm:self-auto"
                        >
                          Clear Saved Secret
                        </button>
                      )}
                    </div>

                    {/* Quick Status Strip */}
                    <dl className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-4 py-3 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                      <div>
                        <dt className="text-zinc-500">Webhook secret</dt>
                        <dd className="mt-0.5 font-mono text-zinc-900">
                          {agentStatus?.cronConfig?.secretHint || 'Not set'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-zinc-500">Database service account</dt>
                        <dd
                          className={`mt-0.5 font-semibold ${
                            saReady ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {saReady ? 'Connected' : 'Missing FIREBASE_SERVICE_ACCOUNT_JSON'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-zinc-500">Last cleanup run</dt>
                        <dd className="mt-0.5 text-zinc-900">
                          {agentStatus?.serviceAccount?.lastCronPurgeAt
                            ? `${new Date(
                                agentStatus.serviceAccount.lastCronPurgeAt
                              ).toLocaleString()} (${agentStatus.serviceAccount.lastCronPurgedJobs ?? 0} purged)`
                            : 'No run recorded since boot'}
                        </dd>
                      </div>
                    </dl>

                    {!saReady && (
                      <div className="rounded-lg bg-amber-50 border border-amber-200 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950 leading-relaxed">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          The webhook returns <strong>200 OK</strong> once a secret is configured. Automatic Firestore deletion activates as soon as <strong className="font-mono">FIREBASE_SERVICE_ACCOUNT_JSON</strong> is added to your hosting environment.
                        </span>
                      </div>
                    )}

                    {revealedCronSecret && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[13px] font-semibold text-emerald-950">
                            Copy this cron secret now (shown only once)
                          </p>
                          <button
                            type="button"
                            onClick={() => handleCopyCronText('revealed', revealedCronSecret)}
                            className="saas-btn-secondary py-1.5 px-3 text-xs"
                          >
                            {copiedCronField === 'revealed' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedCronField === 'revealed' ? 'Copied' : 'Copy Secret'}</span>
                          </button>
                        </div>
                        <p className="font-mono text-xs text-emerald-950 break-all bg-white border border-emerald-200 rounded-lg px-3.5 py-2.5">
                          {revealedCronSecret}
                        </p>
                        <p className="text-xs text-emerald-900">
                          Paste this exact value into <strong>cron-job.org → Headers → X-Cron-Secret</strong>, save, and click <strong>Test run</strong>.
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-7 space-y-5">
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <label
                              htmlFor="cron-secret-input"
                              className="text-xs font-medium text-zinc-700"
                            >
                              Custom cron secret (24+ characters, no spaces)
                            </label>
                            <button
                              type="button"
                              disabled={savingCronConfig}
                              onClick={() => void handleSaveCronConfig({ generate: true })}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-900 hover:underline"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Generate &amp; Activate</span>
                            </button>
                          </div>
                          <div className="relative">
                            <input
                              id="cron-secret-input"
                              type={showCronSecret ? 'text' : 'password'}
                              value={cronSecretInput}
                              onChange={(e) => setCronSecretInput(e.target.value)}
                              placeholder="Paste a 24+ character random secret..."
                              className="saas-input text-[13px] font-mono pr-10"
                              autoComplete="new-password"
                            />
                            <button
                              type="button"
                              onClick={() => setShowCronSecret((v) => !v)}
                              aria-label={showCronSecret ? 'Hide cron secret' : 'Show cron secret'}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900"
                            >
                              {showCronSecret ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          {cronSource === 'env' && (
                            <p className="text-xs text-zinc-600 mt-1.5">
                              A <span className="font-mono">CRON_SECRET</span> environment variable is set on the server and takes priority over Admin Panel values.
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            disabled={savingCronConfig}
                            onClick={() => void handleSaveCronConfig()}
                            className="saas-btn-primary py-2.5 px-5 text-[13px]"
                          >
                            {savingCronConfig && <Loader2 className="w-4 h-4 animate-spin" />}
                            <span>{savingCronConfig ? 'Saving...' : 'Save & Activate Secret'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={testingCron}
                            onClick={() => void handleRunCronTest()}
                            className="saas-btn-secondary py-2.5 px-4 text-[13px]"
                          >
                            {testingCron ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <RotateCcw className="w-4 h-4" />
                            )}
                            <span>{testingCron ? 'Running Cleanup...' : 'Run Cleanup Now'}</span>
                          </button>
                        </div>

                        {cronSaveResult && (
                          <p
                            role="alert"
                            className={`text-xs rounded-lg px-4 py-3 border font-medium ${
                              cronSaveResult.ok
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-red-50 border-red-200 text-red-900'
                            }`}
                          >
                            {cronSaveResult.text}
                          </p>
                        )}
                        {cronTestResult && (
                          <p
                            role="alert"
                            className={`text-xs rounded-lg px-4 py-3 border font-medium ${
                              cronTestResult.ok
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                : 'bg-amber-50 border-amber-200 text-amber-900'
                            }`}
                          >
                            {cronTestResult.text}
                          </p>
                        )}
                      </div>

                      {/* Copyable cron-job.org Setup Card */}
                      <div className="lg:col-span-5 rounded-xl border border-zinc-200/80 bg-zinc-50 p-5 space-y-3">
                        <h3 className="text-sm font-semibold text-zinc-950">
                          cron-job.org setup values
                        </h3>
                        <div className="space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2 bg-white rounded-lg border border-zinc-200 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <div className="text-zinc-500">URL</div>
                              <div className="font-mono text-zinc-950 truncate mt-0.5">
                                {cronEndpointUrl}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyCronText('url', cronEndpointUrl)}
                              className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 shrink-0"
                              aria-label="Copy cron URL"
                            >
                              {copiedCronField === 'url' ? (
                                <Check className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="bg-white rounded-lg border border-zinc-200 px-3.5 py-2.5">
                              <div className="text-zinc-500">Method</div>
                              <div className="font-mono font-semibold text-zinc-950 mt-0.5">POST</div>
                            </div>
                            <div className="bg-white rounded-lg border border-zinc-200 px-3.5 py-2.5">
                              <div className="text-zinc-500">Schedule</div>
                              <div className="font-semibold text-zinc-950 mt-0.5">Every 1 hour</div>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-white rounded-lg border border-zinc-200 px-3.5 py-2.5">
                            <div>
                              <div className="text-zinc-500">Header name</div>
                              <div className="font-mono font-semibold text-zinc-950 mt-0.5">
                                X-Cron-Secret
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyCronText('header', 'X-Cron-Secret')}
                              className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 shrink-0"
                              aria-label="Copy header name"
                            >
                              {copiedCronField === 'header' ? (
                                <Check className="w-4 h-4 text-emerald-700" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* TAB: AI AGENTS (ADMIN ONLY) */}
            {activeTab === 'agents' && isAdminUser && (
              <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden divide-y divide-zinc-100">
                <div className="px-6 py-4 bg-zinc-50/70">
                  <p className="text-[13px] text-zinc-600">
                    Each agent uses your rotating API key pool by default. Toggle workers on or off, or open <strong className="font-medium text-zinc-900">Configure</strong> to override a model, temperature, or instruction prompt.
                  </p>
                </div>

                {(agentStatus?.agentConfigs || []).map((agent) => {
                  const isEditing = editingAgentId === agent.id && agentDraft !== null;
                  const busy = savingAgentId === agent.id;
                  const testing = testingAgentId === agent.id;
                  const activeEditProvider =
                    (agentDraft?.providerOverride || agentStatus?.keyRotation.provider || 'groq') as AIProvider;
                  const presetList =
                    agentStatus?.keyRotation.providers.find((p) => p.id === activeEditProvider)
                      ?.presetModels || [];
                  const testOut = agentTestResults[agent.id];

                  return (
                    <div key={agent.id} className="px-6 py-5 space-y-4">
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-zinc-950">{agent.name}</h3>
                            <span className="text-zinc-300">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                agent.enabled ? 'text-emerald-700' : 'text-zinc-500'
                              }`}
                            >
                              {agent.enabled ? 'Active' : 'Paused'}
                            </span>
                            {agent.isCustomized && (
                              <>
                                <span className="text-zinc-300">·</span>
                                <span className="text-xs font-medium text-zinc-700">Customized</span>
                              </>
                            )}
                          </div>
                          <p className="text-[13px] text-zinc-600">{agent.description}</p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 pt-0.5">
                            <span className="font-mono text-zinc-700">
                              {!agent.providerOverride &&
                              !agent.modelOverride &&
                              agentStatus?.keyRotation.rotationScope === 'unified'
                                ? 'Unified Pool · Per-Key Model'
                                : `${agent.resolvedProvider} · ${agent.resolvedModel}`}
                            </span>
                            <span className="text-zinc-300">·</span>
                            <span className="tabular-nums">temp {agent.temperature.toFixed(2)}</span>
                            <span className="text-zinc-300">·</span>
                            <span className="tabular-nums">
                              {agent.calls || 0} calls · {agent.errors || 0} errors
                            </span>
                          </div>
                          {agent.lastError && (
                            <p className="pt-0.5 text-xs text-red-700 font-mono truncate">
                              Last error: {agent.lastError}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={agent.enabled}
                            aria-label={`${agent.enabled ? 'Pause' : 'Enable'} ${agent.name}`}
                            disabled={busy}
                            onClick={() => void handleToggleAgentEnabled(agent)}
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 focus:ring-offset-2 disabled:opacity-50 ${
                              agent.enabled ? 'bg-zinc-950' : 'bg-zinc-200'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                                agent.enabled ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            disabled={testing || !agent.enabled}
                            onClick={() => void handleTestSingleAgent(agent)}
                            className="saas-btn-secondary px-3 py-1.5 text-xs disabled:opacity-45 whitespace-nowrap"
                          >
                            {testing ? 'Testing...' : 'Test'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenAgentEditor(agent)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                              isEditing
                                ? 'border-zinc-950 bg-zinc-100 text-zinc-950'
                                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950'
                            }`}
                          >
                            {isEditing ? 'Close' : 'Configure'}
                          </button>
                        </div>
                      </div>

                      {testOut && (
                        <p
                          className={`text-xs font-mono rounded-lg px-3.5 py-2.5 border font-medium ${
                            testOut.startsWith('Failed')
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : testOut === 'Testing...'
                                ? 'bg-zinc-50 border-zinc-200 text-zinc-700'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          }`}
                        >
                          {testOut}
                        </p>
                      )}

                      {isEditing && agentDraft && (
                        <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 space-y-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <label
                                htmlFor={`agent-provider-${agent.id}`}
                                className="block text-xs font-medium text-zinc-700 mb-1.5"
                              >
                                Provider routing
                              </label>
                              <select
                                id={`agent-provider-${agent.id}`}
                                value={agentDraft.providerOverride}
                                onChange={(e) =>
                                  setAgentDraft({
                                    ...agentDraft,
                                    providerOverride: e.target.value as AIProvider | '',
                                  })
                                }
                                className="saas-input text-[13px] bg-white"
                              >
                                <option value="">Use Unified Key Pool (Recommended)</option>
                                <option value="groq">Groq Cloud Only</option>
                                <option value="openai_compatible">OpenRouter Only</option>
                              </select>
                            </div>
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <label
                                  htmlFor={`agent-model-${agent.id}`}
                                  className="block text-xs font-medium text-zinc-700"
                                >
                                  Model override (optional)
                                </label>
                                <button
                                  type="button"
                                  disabled={fetchingModels}
                                  onClick={() => void handleFetchModels(activeEditProvider)}
                                  className="text-xs font-medium text-zinc-800 hover:text-zinc-950 underline"
                                >
                                  Load Live Models
                                </button>
                              </div>
                              <input
                                id={`agent-model-${agent.id}`}
                                type="text"
                                list={`agent-models-${agent.id}`}
                                value={agentDraft.modelOverride}
                                onChange={(e) =>
                                  setAgentDraft({ ...agentDraft, modelOverride: e.target.value })
                                }
                                placeholder="Leave blank to use each key's own model"
                                className="saas-input text-[13px] font-mono bg-white"
                              />
                              <datalist id={`agent-models-${agent.id}`}>
                                {Array.from(
                                  new Set([
                                    ...(fetchedModelsByProvider[activeEditProvider] || []),
                                    ...presetList,
                                  ])
                                ).map((m) => (
                                  <option key={m} value={m} />
                                ))}
                              </datalist>
                            </div>
                          </div>

                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <label
                                htmlFor={`agent-temp-${agent.id}`}
                                className="text-xs font-medium text-zinc-700"
                              >
                                Temperature
                              </label>
                              <span className="font-mono text-xs text-zinc-700 tabular-nums">
                                {agentDraft.temperature.toFixed(2)}
                              </span>
                            </div>
                            <input
                              id={`agent-temp-${agent.id}`}
                              type="range"
                              min={0}
                              max={1}
                              step={0.05}
                              value={agentDraft.temperature}
                              onChange={(e) =>
                                setAgentDraft({
                                  ...agentDraft,
                                  temperature: Number(e.target.value),
                                })
                              }
                              className="w-full accent-zinc-950"
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <label
                                htmlFor={`agent-prompt-${agent.id}`}
                                className="block text-xs font-medium text-zinc-700"
                              >
                                System instruction
                              </label>
                              <span className="text-xs text-zinc-500 tabular-nums">
                                {agentDraft.systemInstruction.length.toLocaleString()} chars
                              </span>
                            </div>
                            <textarea
                              id={`agent-prompt-${agent.id}`}
                              rows={6}
                              value={agentDraft.systemInstruction}
                              onChange={(e) =>
                                setAgentDraft({
                                  ...agentDraft,
                                  systemInstruction: e.target.value,
                                })
                              }
                              className="saas-input text-[13px] font-mono leading-relaxed bg-white"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResetAgentConfig(agent.id)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset Default</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveAgentConfig(agent.id)}
                              className="saas-btn-primary px-5 py-2 text-[13px]"
                            >
                              {busy ? 'Saving...' : 'Save Changes'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* TAB: JOBS & ARCHIVES (ADMIN + MODERATOR) */}
            {activeTab === 'jobs' && (
              <div className="space-y-6">
                {/* Platform Jobs */}
                <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Platform jobs
                      </h2>
                      <span className="text-xs font-medium text-zinc-500 tabular-nums">
                        ({filteredJobs.length})
                      </span>
                    </div>
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <div className="relative">
                        <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={jobSearch}
                          onChange={(e) => setJobSearch(e.target.value)}
                          placeholder="Search jobs..."
                          className="saas-input pl-9 py-2 text-[13px] w-full sm:w-56"
                        />
                      </div>
                      <select
                        value={jobStatusFilter}
                        onChange={(e) => setJobStatusFilter(e.target.value as 'all' | JobStatus)}
                        className="saas-input py-2 px-3 text-[13px] w-full sm:w-44"
                        aria-label="Filter jobs by status"
                      >
                        <option value="all">All statuses</option>
                        <option value="draft">Draft</option>
                        <option value="published">Accepting CVs</option>
                        <option value="screening">Screening</option>
                        <option value="mock_interview">Mock Interviews</option>
                        <option value="final_interview">Final Interview</option>
                        <option value="completed">24h Purge</option>
                        <option value="purged">Purged</option>
                      </select>
                    </div>
                  </div>
                  <div className="divide-y divide-zinc-100">
                    {filteredJobs.slice(0, 40).map((job) => {
                      const busy = busyJobId === job.id;
                      const stageMeta = getJobStageMeta(job.status);
                      return (
                        <div
                          key={job.id}
                          className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-zinc-950 text-sm truncate">{job.title}</p>
                            <p className="text-xs text-zinc-600 truncate">
                              {job.companyName} ·{' '}
                              <span className={`font-medium ${stageMeta.toneClass}`}>
                                {stageMeta.shortLabel}
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                            {job.status === 'published' && (
                              <button
                                type="button"
                                onClick={() => onNavigate(`/apply/${job.id}`)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                            )}
                            {isJobEditable(job.status) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleJobPublish(job)}
                                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 disabled:opacity-50"
                              >
                                {job.status === 'published' ? 'Unpublish' : 'Publish'}
                              </button>
                            )}
                            {isAdminUser && (
                              job.status !== 'purged' ? (
                                confirmPurgeJobId === job.id ? (
                                  <span className="inline-flex items-center gap-2 pl-1">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setConfirmPurgeJobId(null);
                                        void handleAdminPurgeJob(job);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white font-medium hover:bg-red-800 whitespace-nowrap"
                                    >
                                      Confirm Purge
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmPurgeJobId(null)}
                                      className="px-2 py-1.5 font-medium text-zinc-600 hover:text-zinc-950 whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmPurgeJobId(job.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Force Purge</span>
                                  </button>
                                )
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleAdminDeleteJob(job)}
                                  className="px-2.5 py-1.5 rounded-lg font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 disabled:opacity-50"
                                >
                                  Delete
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {filteredJobs.length === 0 && (
                      <div className="p-10 text-center space-y-1">
                        <p className="text-sm font-medium text-zinc-900">No matching jobs</p>
                        <p className="text-xs text-zinc-500">Try a different search query or status filter.</p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Archived Hiring Histories */}
                <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                  <div className="px-6 py-4 border-b border-zinc-200/80 flex items-center justify-between gap-3">
                    <h2 className="font-display text-base font-semibold text-zinc-950">
                      Archived hiring histories
                    </h2>
                    <span className="text-xs font-medium text-zinc-500 tabular-nums">
                      {allHistories.length} records
                    </span>
                  </div>
                  {allHistories.length === 0 ? (
                    <div className="p-10 text-center space-y-1">
                      <p className="text-sm font-medium text-zinc-900">No completed archives yet</p>
                      <p className="text-xs text-zinc-500">Completed hiring cycles appear here once finalized.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-100">
                      {allHistories.slice(0, 30).map((h) => (
                        <div
                          key={h.id}
                          className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="font-semibold text-zinc-950 text-sm truncate">
                              {h.jobTitle} <span className="text-zinc-400 font-normal">·</span>{' '}
                              <span className="text-zinc-600 font-normal">{h.companyName}</span>
                            </p>
                            <p className="text-xs text-zinc-600 tabular-nums">
                              {h.totalApplicants} CVs · {h.shortlistedCount} shortlisted · {h.invitedTopCount} invited ·{' '}
                              <span
                                className={
                                  h.retentionStatus === 'purged'
                                    ? 'text-zinc-950 font-semibold'
                                    : 'text-amber-700 font-medium'
                                }
                              >
                                {h.retentionStatus === 'purged' ? 'Purged' : '24h Timer'}
                              </span>
                            </p>
                          </div>
                          {isAdminUser && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteHistory(h)}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 transition-colors shrink-0 self-start sm:self-center"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: POLICIES & SYSTEM RUNTIME (ADMIN ONLY) */}
            {activeTab === 'platform' && isAdminUser && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleSaveGlobalSettings}
                  className="lg:col-span-6 rounded-xl border border-zinc-200 bg-white p-6 space-y-5"
                >
                  <div className="pb-4 border-b border-zinc-200/80">
                    <h2 className="font-display text-base font-semibold text-zinc-950">
                      Platform policies
                    </h2>
                    <p className="text-xs text-zinc-600 mt-1">
                      Global retention, submission limits, and company sign-in settings.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="policy-retention-hours"
                        className="block text-xs font-medium text-zinc-700 mb-1.5"
                      >
                        Auto-purge window (hours)
                      </label>
                      <input
                        id="policy-retention-hours"
                        type="number"
                        min={1}
                        max={168}
                        value={settings.retentionHours}
                        onChange={(e) =>
                          setSettings({ ...settings, retentionHours: Number(e.target.value) || 24 })
                        }
                        className="saas-input text-[13px] tabular-nums"
                      />
                      <p className="text-xs text-zinc-500 mt-1">
                        How long candidate data stays after a job completes.
                      </p>
                    </div>
                    <div>
                      <label
                        htmlFor="policy-max-apps"
                        className="block text-xs font-medium text-zinc-700 mb-1.5"
                      >
                        Max CVs per job
                      </label>
                      <input
                        id="policy-max-apps"
                        type="number"
                        min={5}
                        max={500}
                        value={settings.maxAppsPerJob}
                        onChange={(e) =>
                          setSettings({ ...settings, maxAppsPerJob: Number(e.target.value) || 100 })
                        }
                        className="saas-input text-[13px] tabular-nums"
                      />
                      <p className="text-xs text-zinc-500 mt-1">
                        Maximum applications accepted on a single posting.
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-[13px] font-medium text-zinc-950">
                        Allow new company onboarding
                      </p>
                      <p className="text-xs text-zinc-600 mt-0.5">
                        Let new organizations sign up via Google Sign-In.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.allowPublicSignups}
                      aria-label="Allow new company onboarding via Google Sign-In"
                      onClick={() =>
                        setSettings({ ...settings, allowPublicSignups: !settings.allowPublicSignups })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 focus:ring-offset-2 ${
                        settings.allowPublicSignups ? 'bg-zinc-950' : 'bg-zinc-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          settings.allowPublicSignups ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="pt-1">
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="w-full sm:w-auto saas-btn-primary py-2.5 px-5 text-[13px]"
                    >
                      {savingSettings ? 'Saving Policies...' : 'Save Policies'}
                    </button>
                  </div>
                </form>

                <div className="lg:col-span-6 space-y-6">
                  {/* System Runtime Summary */}
                  <div className="rounded-xl border border-zinc-200 bg-white p-6 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        System runtime
                      </h2>
                      <span
                        className={`text-xs font-semibold ${
                          agentStatus?.serviceAccount?.configured
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {agentStatus?.serviceAccount?.configured
                          ? 'Service Account Ready'
                          : 'Env Only'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5 space-y-1">
                        <p className="text-zinc-500">Email delivery</p>
                        <p className="text-[13px] font-semibold text-zinc-950">
                          {agentStatus?.smtpConfigured ? 'Configured' : 'Not Configured'}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectTab('email')}
                          className="text-xs font-medium text-zinc-800 underline hover:text-zinc-950"
                        >
                          Manage email settings
                        </button>
                      </div>

                      <div className="rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5 space-y-1">
                        <p className="text-zinc-500">Retention cron</p>
                        <p className="text-[13px] font-semibold text-zinc-950">
                          {agentStatus?.cronConfigured ? 'Configured' : 'Not Configured'}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleSelectTab('cron')}
                          className="text-xs font-medium text-zinc-800 underline hover:text-zinc-950"
                        >
                          Manage cleanup schedule
                        </button>
                      </div>

                      <div className="sm:col-span-2 rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5 space-y-1">
                        <p className="text-zinc-500">Boot secret hydration</p>
                        <p className="text-[13px] font-semibold text-zinc-950">
                          {agentStatus?.serviceAccount?.hydratedFromFirestore
                            ? 'Hydrated from Firestore'
                            : agentStatus?.serviceAccount?.configured
                              ? 'Standby / Pending Sync'
                              : 'Inactive (Missing service account JSON)'}
                        </p>
                        <p className="text-xs text-zinc-600 truncate">
                          {agentStatus?.serviceAccount?.hydratedAt
                            ? `Synced: ${new Date(agentStatus.serviceAccount.hydratedAt).toLocaleString()}`
                            : agentStatus?.serviceAccount?.projectId
                              ? `Project: ${agentStatus.serviceAccount.projectId}`
                              : 'Add FIREBASE_SERVICE_ACCOUNT_JSON on host to enable automatic sync'}
                        </p>
                        {agentStatus?.serviceAccount?.lastHydrationError && (
                          <p className="text-xs text-red-700 font-medium break-words">
                            {agentStatus.serviceAccount.lastHydrationError}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Python Workers */}
                  <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
                    <div className="px-6 py-4 border-b border-zinc-200/80 flex items-center justify-between">
                      <h2 className="font-display text-base font-semibold text-zinc-950">
                        Python workers
                      </h2>
                      <span className="font-mono text-xs text-zinc-600">
                        {agentStatus?.pythonRuntime || 'Python 3.11'}
                      </span>
                    </div>
                    <div className="divide-y divide-zinc-100 text-xs px-6">
                      {(agentStatus?.agents || []).map((name) => {
                        const stats = agentStatus?.agentTelemetry?.[name];
                        return (
                          <div key={name} className="py-3 flex items-center justify-between gap-4">
                            <span className="font-mono text-zinc-900">{name}.py</span>
                            <span className="text-zinc-600 tabular-nums">
                              {stats?.calls || 0} calls
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
        </main>
      </div>

      {/* Slide-over User / Company Inspector Drawer */}
      {inspectedUser && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
            onClick={() => setInspectedUser(null)}
          />
          <aside className="relative z-10 w-full max-w-lg bg-white h-full border-l border-zinc-200 shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-zinc-200/80 flex items-start justify-between gap-4 bg-white sticky top-0 z-10">
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-500">
                  Company Workspace Review
                </p>
                <h3 className="font-display text-lg font-bold text-zinc-950 truncate mt-0.5">
                  {inspectedUser.companyName || 'Unnamed Company'}
                </h3>
                <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
                  <p className="text-[13px] text-zinc-600 truncate">{inspectedUser.email}</p>
                  {inspectedUser.email && (
                    <button
                      type="button"
                      onClick={() => copyDrawerValue('email', inspectedUser.email || '')}
                      className="p-1 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 shrink-0"
                      aria-label="Copy company email"
                      title="Copy email"
                    >
                      {copiedDrawerField === 'email' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedUser(null)}
                className="p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 rounded-lg"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {(isAdminUser || (!getUserStaffBadge(inspectedUser) && !isBootstrapAdminEmail(inspectedUser.email))) &&
                inspectedUser.uid !== user.uid && (
                  <div className="rounded-xl bg-zinc-50 p-3.5 flex flex-wrap items-center gap-2">
                    {inspectedUser.verificationStatus === 'pending_review' ? (
                      <>
                        <button
                          type="button"
                          disabled={busyUserUid === inspectedUser.uid}
                          onClick={() => void handleApproveUser(inspectedUser)}
                          className="flex-1 px-3 py-2 rounded-lg bg-emerald-700 text-white font-medium hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                        >
                          Approve &amp; Activate Account
                        </button>
                        <button
                          type="button"
                          disabled={busyUserUid === inspectedUser.uid}
                          onClick={() => openRejectUserModal(inspectedUser)}
                          className="px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-800 font-medium hover:bg-red-100 disabled:opacity-50 transition-colors"
                        >
                          Reject with Reason
                        </button>
                      </>
                    ) : inspectedUser.verificationStatus === 'rejected' ? (
                      <button
                        type="button"
                        disabled={busyUserUid === inspectedUser.uid}
                        onClick={() => void handleApproveUser(inspectedUser)}
                        className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 text-white font-medium hover:bg-zinc-800 disabled:opacity-50 transition-colors"
                      >
                        Approve &amp; Activate Account
                      </button>
                    ) : (
                      <>
                        {inspectedUser.status === 'active' &&
                          inspectedUser.verificationStatus !== 'under_review' && (
                            <button
                              type="button"
                              disabled={busyUserUid === inspectedUser.uid}
                              onClick={() => openUnderReviewModal(inspectedUser)}
                              className="px-3 py-2 rounded-lg border border-sky-200 bg-sky-50 text-sky-900 font-medium hover:bg-sky-100 disabled:opacity-50 transition-colors text-xs"
                            >
                              Under Review
                            </button>
                          )}
                        {inspectedUser.status === 'active' &&
                          inspectedUser.verificationStatus === 'under_review' && (
                            <button
                              type="button"
                              disabled={busyUserUid === inspectedUser.uid}
                              onClick={() => void handleClearUnderReview(inspectedUser)}
                              className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 font-medium hover:bg-emerald-100 disabled:opacity-50 transition-colors text-xs"
                            >
                              Complete Review
                            </button>
                          )}
                        <button
                          type="button"
                          disabled={busyUserUid === inspectedUser.uid}
                          onClick={() =>
                            openStatusModal(
                              inspectedUser,
                              inspectedUser.status === 'suspended' ? 'reactivate' : 'suspend'
                            )
                          }
                          className={`flex-1 px-3 py-2 rounded-lg font-medium border transition-colors disabled:opacity-50 ${
                            inspectedUser.status === 'suspended'
                              ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          {inspectedUser.status === 'suspended' ? 'Reactivate with Reason' : 'Suspend with Reason'}
                        </button>
                      </>
                    )}
                  </div>
                )}

              {inspectedUser.verificationStatus === 'rejected' && inspectedUser.rejectionReason && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
                  <p className="font-semibold">Rejection Reason</p>
                  <p className="mt-0.5 leading-relaxed whitespace-pre-line">{inspectedUser.rejectionReason}</p>
                </div>
              )}

              {inspectedUser.verificationStatus === 'under_review' && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
                  <p className="font-semibold">Under Review</p>
                  <p className="mt-0.5 leading-relaxed whitespace-pre-line">
                    {inspectedUser.reviewReason || 'Routine verification review in progress (account remains active).'}
                  </p>
                </div>
              )}

              {inspectedUser.status === 'suspended' &&
                inspectedUser.verificationStatus !== 'rejected' &&
                inspectedUser.suspensionReason && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    <p className="font-semibold">Suspension Reason</p>
                    <p className="mt-0.5 leading-relaxed whitespace-pre-line">{inspectedUser.suspensionReason}</p>
                  </div>
                )}

              {inspectedUser.status === 'active' && inspectedUser.reactivationReason && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950">
                  <p className="font-semibold">Reactivation Reason</p>
                  <p className="mt-0.5 leading-relaxed whitespace-pre-line">{inspectedUser.reactivationReason}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 bg-zinc-50 rounded-xl p-4">
                <div>
                  <p className="text-zinc-500">Account Status</p>
                  <p
                    className={`mt-0.5 font-semibold ${
                      inspectedUser.verificationStatus === 'pending_review'
                        ? 'text-amber-800'
                        : inspectedUser.verificationStatus === 'rejected'
                          ? 'text-red-700'
                          : inspectedUser.status === 'suspended'
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                    }`}
                  >
                    {inspectedUser.verificationStatus === 'pending_review'
                      ? 'Pending Approval'
                      : inspectedUser.verificationStatus === 'rejected'
                        ? 'Rejected'
                        : inspectedUser.status === 'suspended'
                          ? 'Suspended'
                          : 'Active'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Verification</p>
                  <p
                    className={`font-medium mt-0.5 ${
                      inspectedUser.verificationStatus === 'rejected'
                        ? 'text-red-700 font-semibold'
                        : inspectedUser.verificationStatus === 'pending_review'
                          ? 'text-amber-800 font-semibold'
                          : inspectedUser.verificationStatus === 'under_review'
                            ? 'text-sky-800 font-semibold'
                            : 'text-zinc-900'
                    }`}
                  >
                    {inspectedUser.verificationStatus === 'pending_review'
                      ? 'Awaiting Review'
                      : inspectedUser.verificationStatus === 'under_review'
                        ? 'Under Review'
                        : inspectedUser.verificationStatus === 'rejected'
                          ? 'Rejected'
                          : inspectedUser.verificationStatus === 'domain_verified'
                            ? 'Domain Verified'
                            : 'Approved'}
                  </p>
                </div>
                {(typeof inspectedUser.domainMatch === 'boolean' ||
                  typeof inspectedUser.websiteReachable === 'boolean' ||
                  duplicateCompanySignals.has(inspectedUser.uid)) && (
                  <div className="col-span-2 pt-2 border-t border-zinc-200/80 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {typeof inspectedUser.domainMatch === 'boolean' && (
                      <span className={inspectedUser.domainMatch ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                        Email domain: {inspectedUser.domainMatch ? 'Matches website' : 'Does not match'}
                      </span>
                    )}
                    {typeof inspectedUser.websiteReachable === 'boolean' && inspectedUser.companyWebsite && (
                      <span className={inspectedUser.websiteReachable ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
                        Website: {inspectedUser.websiteReachable ? 'Reachable' : 'Unreachable'}
                      </span>
                    )}
                    {duplicateCompanySignals.has(inspectedUser.uid) && (
                      <span className="text-red-700 font-medium">
                        Flag: Possible {duplicateCompanySignals.get(inspectedUser.uid)}
                      </span>
                    )}
                  </div>
                )}
                {inspectedUser.email && (
                  <div className="col-span-2 pt-2 border-t border-zinc-200/80 flex items-center justify-between gap-2 text-xs">
                    <span className="text-zinc-500">
                      Last email:{' '}
                      <span
                        className={
                          inspectedUser.lastEmailStatus === 'sent'
                            ? 'text-emerald-700 font-medium'
                            : inspectedUser.lastEmailStatus === 'failed'
                              ? 'text-red-700 font-medium'
                              : 'text-zinc-700 font-medium'
                        }
                      >
                        {inspectedUser.lastEmailStatus === 'sent'
                          ? 'Sent'
                          : inspectedUser.lastEmailStatus === 'failed'
                            ? `Failed${inspectedUser.lastEmailError ? ` (${inspectedUser.lastEmailError})` : ''}`
                            : inspectedUser.lastEmailStatus === 'not_configured'
                              ? 'Not configured'
                              : 'None recorded'}
                      </span>
                    </span>
                    {(Boolean(inspectedUser.lastEmailDecision) ||
                      getAccountBucket(inspectedUser) !== 'pending_review') && (
                      <button
                        type="button"
                        disabled={busyUserUid === inspectedUser.uid}
                        onClick={() => void handleResendLastEmail(inspectedUser)}
                        className="px-2.5 py-1 rounded-md border border-zinc-950/[0.12] bg-white text-zinc-800 font-medium hover:bg-zinc-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        Resend Email
                      </button>
                    )}
                  </div>
                )}
                <div>
                  <p className="text-zinc-500">Jobs Posted</p>
                  <p className="font-mono font-semibold text-zinc-900 mt-0.5 tabular-nums">
                    {allJobs.filter((j) => j.companyId === inspectedUser.uid).length}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Completed Cycles</p>
                  <p className="font-mono font-semibold text-zinc-900 mt-0.5 tabular-nums">
                    {allHistories.filter((h) => h.companyId === inspectedUser.uid).length}
                  </p>
                </div>
              </div>

              {isAdminUser && (
                <div className="space-y-2">
                  <label className="block font-medium text-zinc-600">Company Name</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={editCompanyName}
                      onChange={(e) => setEditCompanyName(e.target.value)}
                      className="saas-input text-xs"
                    />
                    <button
                      type="button"
                      disabled={busyUserUid === inspectedUser.uid}
                      onClick={() => void handleSaveInspectedCompanyName()}
                      className="saas-btn-primary px-3.5 py-2 text-xs shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5 pt-2 border-t border-zinc-200/80">
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Recruiter</span>
                  <span className="text-zinc-800 text-right">
                    {inspectedUser.displayName} ({inspectedUser.recruiterRole || 'Recruiter'})
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Location</span>
                  <span className="text-zinc-800 text-right">{inspectedUser.country || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-zinc-500">Industry &amp; Size</span>
                  <span className="text-zinc-800 text-right">
                    {inspectedUser.industry || '—'} · {inspectedUser.companySize || '—'}
                  </span>
                </div>
                {inspectedUser.companyWebsite && /^https?:\/\//i.test(inspectedUser.companyWebsite) && (
                  <div className="flex justify-between gap-4">
                    <span className="text-zinc-500">Website</span>
                    <a
                      href={inspectedUser.companyWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-zinc-900 underline truncate"
                    >
                      {inspectedUser.companyWebsite}
                    </a>
                  </div>
                )}
                {inspectedUser.linkedInUrl && (() => {
                  try {
                    const parsed = new URL(inspectedUser.linkedInUrl);
                    const safeLi =
                      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
                      (parsed.hostname.toLowerCase() === 'linkedin.com' ||
                        parsed.hostname.toLowerCase().endsWith('.linkedin.com'));
                    if (!safeLi) return null;
                    return (
                      <div className="flex justify-between gap-4">
                        <span className="text-zinc-500">LinkedIn</span>
                        <a
                          href={parsed.toString()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-zinc-900 underline truncate"
                        >
                          Open Profile
                        </a>
                      </div>
                    );
                  } catch {
                    return null;
                  }
                })()}
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-500">UID</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-xs text-zinc-700 truncate">{inspectedUser.uid}</span>
                    <button
                      type="button"
                      onClick={() => copyDrawerValue('uid', inspectedUser.uid)}
                      className="p-1 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-950 shrink-0"
                      aria-label="Copy user ID"
                      title="Copy UID"
                    >
                      {copiedDrawerField === 'uid' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-zinc-200/80">
                <p className="text-[13px] font-semibold text-zinc-950">Admin action history</p>
                {loadingAccountHistory ? (
                  <p className="text-xs text-zinc-500 py-2">Loading action history...</p>
                ) : accountHistory.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No status transitions recorded yet.</p>
                ) : (
                  <div className="space-y-2.5 border-l border-zinc-200 pl-4 ml-1">
                    {accountHistory.map((entry) => {
                      const ts = entry.createdAt?.toDate ? entry.createdAt.toDate() : null;
                      const formattedTime = ts
                        ? ts.toLocaleString(undefined, {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'Just now';
                      const actionLabelMap: Record<AccountActionType, string> = {
                        approved: 'Approved',
                        rejected: 'Rejected',
                        suspended: 'Suspended',
                        reactivated: 'Reactivated',
                        under_review: 'Placed Under Review',
                        review_cleared: 'Review Completed',
                        removed: 'Account Removed',
                      };
                      const formatState = (st: string) =>
                        st.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
                      return (
                        <div
                          key={entry.id}
                          className="relative rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3.5 space-y-1.5"
                        >
                          <span className="absolute -left-[21px] top-4 h-2 w-2 rounded-full bg-zinc-400 ring-4 ring-white" />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold text-zinc-950">
                              {actionLabelMap[entry.action] || formatState(entry.action)}
                            </span>
                            <span className="text-xs text-zinc-500 whitespace-nowrap tabular-nums">
                              {formattedTime}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-zinc-600">
                            {formatState(entry.previousStatus)} → {formatState(entry.nextStatus)}
                          </p>
                          {entry.reason && (
                            <p className="text-xs text-zinc-700 leading-relaxed whitespace-pre-line">
                              {entry.reason}
                            </p>
                          )}
                          <p className="text-xs text-zinc-500">
                            By {entry.actorEmail} ({entry.actorRole === 'super_admin' ? 'Super Admin' : 'Moderator'})
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </aside>
        </div>
      )}

      <RejectionReasonModal
        open={Boolean(rejectTargetUser)}
        title="Reject Company Account"
        companyName={rejectTargetUser?.companyName || 'Unnamed Company'}
        recipientEmail={rejectTargetUser?.email || ''}
        description={`Select rejection reason(s). Access will be blocked and an email sent to ${rejectTargetUser?.email || 'the company email'}.`}
        presets={COMPANY_REJECTION_REASONS}
        initialReason={rejectTargetUser?.rejectionReason || ''}
        submitting={Boolean(rejectTargetUser && busyUserUid === rejectTargetUser.uid)}
        error={rejectError}
        onClose={() => {
          setRejectTargetUser(null);
          setRejectError('');
        }}
        onConfirm={(reason) => void handleConfirmRejectUser(reason)}
      />

      <RejectionReasonModal
        open={Boolean(statusModalTarget)}
        tone={statusModalTarget?.mode === 'reactivate' ? 'success' : 'warning'}
        title={
          statusModalTarget?.mode === 'reactivate'
            ? 'Unsuspend / Restore Account'
            : 'Suspend Company Account'
        }
        companyName={statusModalTarget?.user.companyName || 'Unnamed Company'}
        recipientEmail={statusModalTarget?.user.email || ''}
        description={
          statusModalTarget?.mode === 'reactivate'
            ? `Select a reactivation reason. Access will be restored and an email sent to ${statusModalTarget?.user.email || 'the company email'}.`
            : `Select suspension reason(s). Access will be paused and an email sent to ${statusModalTarget?.user.email || 'the company email'}.`
        }
        presets={
          statusModalTarget?.mode === 'reactivate'
            ? ACCOUNT_REACTIVATION_REASONS
            : ACCOUNT_SUSPENSION_REASONS
        }
        pickerLabel={
          statusModalTarget?.mode === 'reactivate'
            ? 'Choose reactivation reason(s)'
            : 'Choose suspension reason(s)'
        }
        previewLabel={
          statusModalTarget?.mode === 'reactivate'
            ? 'Will be included in the reactivation email'
            : 'Will be included in the suspension email'
        }
        notePlaceholder={
          statusModalTarget?.mode === 'reactivate'
            ? 'Add a clear note explaining why access is being restored...'
            : 'Add specific details explaining why this account is being suspended...'
        }
        submitLabel={
          statusModalTarget?.mode === 'reactivate'
            ? 'Reactivate & Send Email'
            : 'Suspend & Send Email'
        }
        busyLabel={
          statusModalTarget?.mode === 'reactivate'
            ? 'Reactivating & Sending...'
            : 'Suspending & Sending...'
        }
        submitting={Boolean(statusModalTarget && busyUserUid === statusModalTarget.user.uid)}
        error={statusModalError}
        onClose={() => {
          setStatusModalTarget(null);
          setStatusModalError('');
        }}
        onConfirm={(reason) => void handleConfirmStatusChange(reason)}
      />

      <RejectionReasonModal
        open={Boolean(underReviewTargetUser)}
        tone="warning"
        title="Place Account Under Review"
        companyName={underReviewTargetUser?.companyName || 'Unnamed Company'}
        recipientEmail={underReviewTargetUser?.email || ''}
        description={`Access stays active during review. A notification email will be sent to ${underReviewTargetUser?.email || 'the company email'}.`}
        presets={ACCOUNT_UNDER_REVIEW_REASONS}
        pickerLabel="Choose review reason(s)"
        previewLabel="Included in review email & history"
        notePlaceholder="Add any specific verification items to check..."
        submitLabel="Set Under Review & Send Email"
        busyLabel="Updating & Sending..."
        submitting={Boolean(underReviewTargetUser && busyUserUid === underReviewTargetUser.uid)}
        error={underReviewError}
        onClose={() => {
          setUnderReviewTargetUser(null);
          setUnderReviewError('');
        }}
        onConfirm={(reason) => void handleConfirmUnderReview(reason)}
      />

      {removeTargetUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-company-modal-title"
        >
          <div
            className="fixed inset-0 bg-zinc-950/40 backdrop-blur-[1px]"
            onClick={() => {
              if (busyUserUid !== removeTargetUser.uid) setRemoveTargetUser(null);
            }}
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-zinc-950/10 bg-white shadow-2xl p-6 space-y-4">
            <div className="space-y-1">
              <h3
                id="remove-company-modal-title"
                className="font-display text-base font-bold text-zinc-950"
              >
                Remove Company Account
              </h3>
              <p className="text-xs text-zinc-600 leading-relaxed">
                Permanently removes workspace access for{' '}
                <span className="font-semibold text-zinc-950">
                  {removeTargetUser.companyName || 'Unnamed Company'}
                </span>{' '}
                ({removeTargetUser.email}). Audit history is preserved.
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900">
              {jobCountByCompanyId.get(removeTargetUser.uid) || 0} job(s) linked. Use{' '}
              <span className="font-semibold">Suspend</span> to restore access later.
            </div>
            <label className="flex items-start gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={removeCascadeArchive}
                onChange={(e) => setRemoveCascadeArchive(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Also delete company profile &amp; pause any live published jobs</span>
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyUserUid === removeTargetUser.uid}
                onClick={() => {
                  setRemoveTargetUser(null);
                  setRemoveCascadeArchive(true);
                }}
                className="px-3.5 py-2 rounded-lg border border-zinc-950/10 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyUserUid === removeTargetUser.uid}
                onClick={() => void handleRemoveUser(removeTargetUser)}
                className="px-3.5 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 disabled:opacity-50"
              >
                {busyUserUid === removeTargetUser.uid ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
