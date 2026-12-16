import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ExternalLink,
  KeyRound,
  Mail,
  RefreshCw,
  Loader2,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Send,
  Shield,
  Trash2,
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
  apiClearAdminEmailConfig,
  apiClearUserAuthCache,
  apiDeleteRuntimeApiKey,
  apiFetchProviderModels,
  apiGetAdminAgentStatus,
  apiSaveAdminEmailConfig,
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
  type EmailProviderChoice,
  type RotationScope,
} from '../lib/api';
import {
  SUPER_ADMIN_EMAIL,
  isBootstrapAdminEmail,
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

interface SuperAdminPanelProps {
  user: User;
  initialStaffRole?: StaffRole | null;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

type AdminTab = 'users' | 'roles' | 'keys' | 'agents' | 'platform';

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
    aiProvider: 'gemini',
    aiModel: 'gemini-2.5-flash',
    aiBaseUrl: 'https://api.openai.com/v1',
  });

  const [newKeyProvider, setNewKeyProvider] = useState<AIProvider>('groq');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [newKeyModel, setNewKeyModel] = useState('llama-3.3-70b-versatile');
  const [newKeyBaseUrl, setNewKeyBaseUrl] = useState('');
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

  const [emailProviderChoice, setEmailProviderChoice] = useState<EmailProviderChoice>('brevo');
  const [emailApiKeyInput, setEmailApiKeyInput] = useState('');
  const [emailSenderInput, setEmailSenderInput] = useState('');
  const [emailSenderNameInput, setEmailSenderNameInput] = useState('HireMe');
  const [emailSmtpHostInput, setEmailSmtpHostInput] = useState('');
  const [emailSmtpPortInput, setEmailSmtpPortInput] = useState(587);
  const [emailSmtpUserInput, setEmailSmtpUserInput] = useState('');
  const [emailSmtpPassInput, setEmailSmtpPassInput] = useState('');
  const [emailTestRecipient, setEmailTestRecipient] = useState(currentEmail);
  const [savingEmailConfig, setSavingEmailConfig] = useState(false);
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
  const [agentTestResults, setAgentTestResults] = useState<Record<string, string>>({});

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<
    'all' | 'active' | 'suspended' | 'pending_review' | 'admins'
  >('all');
  const [busyUserUid, setBusyUserUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);
  const [inspectedUser, setInspectedUser] = useState<UserProfile | null>(null);
  const [editCompanyName, setEditCompanyName] = useState('');

  const [jobSearch, setJobSearch] = useState('');
  const [jobStatusFilter, setJobStatusFilter] = useState<'all' | JobStatus>('all');
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const autoPurgedJobIdsRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [pingResult, setPingResult] = useState<string>('');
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
      const [
        statusData,
        usersSnap,
        jobsSnap,
        histSnap,
        settingsSnap,
        adminsSnap,
        invitesSnap,
      ] = await Promise.all([
        isAdminUser ? apiGetAdminAgentStatus() : Promise.resolve(null),
        getDocs(query(collection(db, 'users'), limit(150))),
        getDocs(query(collection(db, 'jobs'), limit(150))),
        getDocs(query(collection(db, 'hiring_histories'), limit(100))),
        getDoc(doc(db, 'system_settings', 'global')),
        isAdminUser ? getDocs(query(collection(db, 'admins'), limit(100))) : Promise.resolve(null),
        isAdminUser ? getDocs(query(collection(db, 'role_invites'), limit(100))) : Promise.resolve(null),
      ]);

      setAgentStatus(statusData);
      if (statusData) {
        const initialProvider = statusData.keyRotation.provider;
        setNewKeyProvider(initialProvider);
        const defaultModelForInitial =
          statusData.keyRotation.providers.find((p) => p.id === initialProvider)?.defaultModel ||
          statusData.keyRotation.model;
        if (defaultModelForInitial) {
          setNewKeyModel(defaultModelForInitial);
        }
        if (statusData.emailConfig) {
          const ec = statusData.emailConfig;
          if (ec.primaryProvider === 'brevo' || ec.primaryProvider === 'resend') {
            setEmailProviderChoice(ec.primaryProvider);
            setEmailSenderInput(ec.senderEmail || '');
            setEmailSenderNameInput(ec.senderName || 'HireMe');
          } else if (ec.primaryProvider === 'python_smtp') {
            setEmailProviderChoice('smtp');
            setEmailSmtpHostInput(ec.smtpHost || '');
            setEmailSmtpPortInput(ec.smtpPort || 587);
            setEmailSmtpUserInput(ec.smtpUser || '');
            setEmailSenderInput(ec.senderEmail || '');
          }
        }
      }

      if (adminsSnap) {
        setAdminsList(
          adminsSnap.docs.map((d) => d.data() as AdminMemberRecord)
        );
      } else {
        setAdminsList([]);
      }

      if (invitesSnap) {
        setRoleInvites(
          invitesSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<RoleInviteRecord, 'id'>) }))
            .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0))
        );
      } else {
        setRoleInvites([]);
      }

      setUsersList(
        usersSnap.docs
          .map((d) => d.data() as UserProfile)
          .sort((a, b) => {
            if (a.verificationStatus === 'pending_review' && b.verificationStatus !== 'pending_review') return -1;
            if (b.verificationStatus === 'pending_review' && a.verificationStatus !== 'pending_review') return 1;
            return (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);
          })
      );
      setAllJobs(
        jobsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
      );
      setAllHistories(
        histSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
      );

      let resolvedProvider = statusData?.keyRotation.provider || 'gemini';
      let resolvedModel = statusData?.keyRotation.model || 'gemini-2.5-flash';
      let resolvedBaseUrl = statusData?.keyRotation.customBaseUrl || 'https://api.openai.com/v1';
      let resolvedStrategy = statusData?.keyRotation.strategy || 'round_robin';

      if (settingsSnap.exists()) {
        const s = settingsSnap.data() as SystemSettings;
        resolvedStrategy = s.rotationStrategy || resolvedStrategy;
        if (s.aiProvider) resolvedProvider = s.aiProvider;
        if (s.aiModel) resolvedModel = s.aiModel;
        if (s.aiBaseUrl) resolvedBaseUrl = s.aiBaseUrl;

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

  const userIsAdmin = useCallback(
    (u: UserProfile) => getUserStaffBadge(u) === 'admin',
    [getUserStaffBadge]
  );

  const userCounts = useMemo(() => {
    let active = 0;
    let suspended = 0;
    let pending_review = 0;
    let admins = 0;
    for (const u of usersList) {
      if (u.status === 'active') active += 1;
      else if (u.status === 'suspended') suspended += 1;
      if (u.verificationStatus === 'pending_review') pending_review += 1;
      if (getUserStaffBadge(u)) admins += 1;
    }
    return { all: usersList.length, active, suspended, pending_review, admins };
  }, [usersList, getUserStaffBadge]);

  const jobCountByCompanyId = useMemo(() => {
    const map = new Map<string, number>();
    for (const j of allJobs) {
      map.set(j.companyId, (map.get(j.companyId) || 0) + 1);
    }
    return map;
  }, [allJobs]);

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
      if (userFilter === 'active' && u.status !== 'active') return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (userFilter === 'pending_review' && u.verificationStatus !== 'pending_review') return false;
      if (userFilter === 'admins' && !getUserStaffBadge(u)) return false;
      if (!q) return true;
      return (userSearchIndex.get(u.uid) || '').includes(q);
    });
  }, [usersList, userFilter, userSearch, getUserStaffBadge, userSearchIndex]);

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

  const getDefaultModelForProvider = (provider: AIProvider): string => {
    return (
      agentStatus?.keyRotation.providers.find((p) => p.id === provider)?.defaultModel ||
      (provider === 'groq'
        ? 'llama-3.3-70b-versatile'
        : provider === 'gemini'
          ? 'gemini-2.5-flash'
          : 'gpt-4o-mini')
    );
  };

  const handleNewKeyProviderChange = (nextProvider: AIProvider) => {
    setNewKeyProvider(nextProvider);
    if (!modelManuallyEdited) {
      setNewKeyModel(getDefaultModelForProvider(nextProvider));
    }
    if (nextProvider === 'openai_compatible' && !newKeyBaseUrl.trim()) {
      setNewKeyBaseUrl('https://openrouter.ai/api/v1');
    }
  };

  const handleKeyInputChange = (raw: string) => {
    setNewKeyValue(raw);
    const trimmed = raw.trim();
    let detected: AIProvider | null = null;
    if (trimmed.startsWith('gsk_')) {
      detected = 'groq';
    } else if (trimmed.startsWith('AIza')) {
      detected = 'gemini';
    } else if (trimmed.startsWith('sk-or-')) {
      detected = 'openai_compatible';
      if (!newKeyBaseUrl.trim()) {
        setNewKeyBaseUrl('https://openrouter.ai/api/v1');
      }
    } else if (trimmed.startsWith('sk-')) {
      detected = 'openai_compatible';
    }

    if (detected && detected !== newKeyProvider) {
      setNewKeyProvider(detected);
      if (!modelManuallyEdited) {
        setNewKeyModel(getDefaultModelForProvider(detected));
      }
    }
  };

  const handleFetchModels = async (provider: AIProvider, apiKey?: string, baseUrl?: string) => {
    setFetchingModels(true);
    try {
      const res = await apiFetchProviderModels({
        provider,
        apiKey: apiKey?.trim() || undefined,
        baseUrl: baseUrl?.trim() || undefined,
      });
      setFetchedModelsByProvider((prev) => ({ ...prev, [provider]: res.models }));
      if (res.source === 'live' && res.models.length > 0) {
        setNotice({
          type: 'info',
          text: `Loaded ${res.models.length} live models from ${provider.toUpperCase()} API.`,
        });
      } else if (res.error) {
        setNotice({
          type: 'info',
          text: `${res.error} Showing preset suggestions.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to fetch models.',
      });
    } finally {
      setFetchingModels(false);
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
            ? 'Unified Cross-Provider Rotation enabled across all active keys.'
            : 'Single-provider isolation enabled.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update pool mode.',
      });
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
      setNotice({ type: 'info', text: `Rotation strategy set to ${strategy.replace('_', ' ')}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update strategy.' });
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
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to toggle key slot.' });
    }
  };

  const handleResetCooldowns = async () => {
    try {
      const res = await apiUpdateRotationStrategy({ resetCooldowns: true });
      setAgentStatus((prev) =>
        prev
          ? {
              ...prev,
              keyRotation: res.keyRotation,
              ...(res.firestoreSync ? { firestoreSync: res.firestoreSync } : {}),
            }
          : prev
      );
      setNotice({ type: 'info', text: 'All key cooldowns reset.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to clear cooldowns.' });
    }
  };

  const handleTestRotation = async () => {
    setPinging(true);
    setPingResult('');
    try {
      const res = await apiTestRotationPing();
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      setPingResult(
        `OK (${res.latencyMs}ms) · ${res.usedProvider} / ${res.usedModel} · ${res.usedSlotId}`
      );
    } catch (err) {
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
    if (!newKeyValue.trim()) {
      setNotice({ type: 'error', text: 'Paste an API key first.' });
      return;
    }
    const chosenModel = newKeyModel.trim() || getDefaultModelForProvider(newKeyProvider);
    setAddingKey(true);
    try {
      const res = await apiAddRuntimeApiKey({
        provider: newKeyProvider,
        apiKey: newKeyValue.trim(),
        label: newKeyLabel.trim() || undefined,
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
      setNewKeyLabel('');
      setModelManuallyEdited(false);
      setNotice({
        type: 'info',
        text: `Added ${res.slot.provider.toUpperCase()} key (${res.slot.model}) to the Unified Pool${
          res.firestoreSync?.synced ? ' & saved permanently in Firebase.' : '.'
        }`,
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
      setNotice({ type: 'info', text: 'Removed API key from pool & Firebase.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to remove API key.',
      });
    }
  };

  const handleSaveEmailConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEmailConfig(true);
    setEmailTestResult(null);
    try {
      const res = await apiSaveAdminEmailConfig(
        emailProviderChoice === 'smtp'
          ? {
              provider: 'smtp',
              smtpHost: emailSmtpHostInput.trim(),
              smtpPort: Number(emailSmtpPortInput) || 587,
              smtpUser: emailSmtpUserInput.trim(),
              smtpPass: emailSmtpPassInput,
              smtpFrom: emailSenderInput.trim() || emailSmtpUserInput.trim(),
            }
          : {
              provider: emailProviderChoice,
              apiKey: emailApiKeyInput.trim(),
              senderEmail: emailSenderInput.trim(),
              senderName: emailSenderNameInput.trim() || 'HireMe',
            }
      );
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
      setEmailApiKeyInput('');
      setEmailSmtpPassInput('');
      setNotice({
        type: 'info',
        text: `Email delivery configured: ${res.emailConfig.providerLabel}. Run "Send Test Email" to verify live delivery.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save email API configuration.',
      });
    } finally {
      setSavingEmailConfig(false);
    }
  };

  const handleClearEmailConfig = async () => {
    setSavingEmailConfig(true);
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
      setNotice({
        type: 'info',
        text: 'Cleared Admin Panel email override. Reverted to server environment config.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to reset email configuration.',
      });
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

  const handleToggleUserStatus = async (target: UserProfile) => {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    setBusyUserUid(target.uid);
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, status: nextStatus } : u))
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({ ...inspectedUser, status: nextStatus });
      }
      setNotice({
        type: 'info',
        text: `${target.companyName} (${target.email}) is now ${nextStatus}.`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update user status.' });
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleApproveUser = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    try {
      const nextVerification =
        target.verificationStatus === 'domain_verified' ? 'domain_verified' : 'website_verified';
      await updateDoc(doc(db, 'users', target.uid), {
        verificationStatus: nextVerification,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? { ...u, verificationStatus: nextVerification, status: 'active' }
            : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({
          ...inspectedUser,
          verificationStatus: nextVerification,
          status: 'active',
        });
      }
      setNotice({
        type: 'info',
        text: `${target.companyName} approved and activated.`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to approve user.' });
    } finally {
      setBusyUserUid(null);
    }
  };

  const handleFlagPendingUser = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        verificationStatus: 'pending_review',
        updatedAt: serverTimestamp(),
      });
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) =>
        prev.map((u) =>
          u.uid === target.uid ? { ...u, verificationStatus: 'pending_review' } : u
        )
      );
      if (inspectedUser?.uid === target.uid) {
        setInspectedUser({ ...inspectedUser, verificationStatus: 'pending_review' });
      }
      setNotice({
        type: 'info',
        text: `${target.companyName} marked as pending review.`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update verification status.' });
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
    try {
      await deleteDoc(doc(db, 'users', target.uid));
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) => prev.filter((u) => u.uid !== target.uid));
      setConfirmRemoveUid(null);
      if (inspectedUser?.uid === target.uid) setInspectedUser(null);
      setNotice({
        type: 'info',
        text: `Removed workspace access for ${target.companyName} (${target.email}).`,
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
      text: `${cleanEmail} now has ${targetRole === 'admin' ? 'Admin (Full Power)' : 'Moderator'} access${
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
          ['shortlisted', 'interview_sent', 'invited_main'].includes(String(a.status || ''))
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
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="text-center">
          <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
          <p className="text-xs font-medium text-neutral-500">Verifying admin permissions...</p>
        </div>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
          <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
            Admin Access Restricted
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Reserved for verified platform Admins and Moderators.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="mt-6 px-4 py-2 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors"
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

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900">
      <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-md border-b border-black/[0.06] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-[13px] min-w-0">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-neutral-950 whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[11px] font-bold text-white">
              H
            </span>
            <span className="hidden sm:inline">HireMe</span>
          </a>
          <span className="text-neutral-300">/</span>
          <h1 className="font-display font-semibold text-neutral-950 truncate">
            {isAdminUser ? 'Super Admin' : 'Moderation Console'}
          </h1>
          <span
            className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium ${
              isAdminUser
                ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                : 'bg-neutral-100 text-neutral-700 border border-black/[0.08]'
            }`}
          >
            {isAdminUser ? 'Admin · Full Power' : 'Moderator'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline text-xs font-mono text-neutral-400 mr-1 truncate max-w-[200px]">
            {currentEmail}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 bg-white border border-black/[0.08] rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Workspace</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAllAdminData()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 bg-white border border-black/[0.08] rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 bg-white border border-black/[0.08] rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-7 space-y-6">
        {notice && (
          <div
            className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-4 text-[13px] ${
              notice.type === 'error'
                ? 'bg-red-50/80 border-red-200/80 text-red-800'
                : 'bg-white border-black/[0.08] text-neutral-800'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-medium text-neutral-500 hover:text-neutral-950 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-black/[0.07] rounded-xl p-12 text-center">
            <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
            <p className="text-xs text-neutral-500">Loading Super Admin...</p>
          </div>
        ) : (
          <>
            {/* Compact Symmetrical KPI Strip */}
            <div
              className={`saas-grid-frame rounded-xl overflow-hidden grid grid-cols-2 ${
                isAdminUser ? 'lg:grid-cols-4' : 'lg:grid-cols-2'
              } gap-px`}
            >
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Users / Companies</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {usersList.length}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                  {userCounts.active} active · {userCounts.suspended} suspended · {userCounts.pending_review} pending
                </p>
              </div>
              {isAdminUser && (
                <div className="bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-neutral-500">Unified AI Key Pool</p>
                  <p
                    className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                      activeProviderHasNoKeys ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {agentStatus?.keyRotation.activeSlots || 0} / {agentStatus?.keyRotation.totalConfiguredSlots || 0}
                  </p>
                  <p className="mt-1 text-[11px] font-mono text-neutral-400 truncate">
                    {agentStatus?.keyRotation.rotationScope === 'unified'
                      ? 'All Providers Rotating'
                      : agentStatus?.keyRotation.provider.toUpperCase()}{' '}
                    · {agentStatus?.keyRotation.strategy.replace('_', ' ')}
                  </p>
                </div>
              )}
              {isAdminUser && (
                <div className="bg-white p-4 sm:p-5">
                  <p className="text-xs font-medium text-neutral-500">Active AI Agents</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                    {(agentStatus?.agentConfigs || []).filter((a) => a.enabled).length} / {(agentStatus?.agentConfigs || []).length}
                  </p>
                  <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                    {(agentStatus?.agentConfigs || []).reduce((sum, a) => sum + (a.calls || 0), 0)} AI calls
                  </p>
                </div>
              )}
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Jobs / Archived</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {allJobs.length} / {allHistories.length}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                  {allJobs.filter((j) => isJobPipelineActive(j.status)).length} active
                  {isAdminUser
                    ? ` · ${
                        agentStatus?.smtpConfigured
                          ? `Mail ${agentStatus.emailProvider || 'SMTP'}`
                          : 'Mail Free/Web'
                      }`
                    : ''}
                </p>
              </div>
            </div>

            {/* Clean Segmented Navigation Tabs */}
            <div className="flex items-center gap-1 p-1 bg-neutral-200/60 rounded-xl w-fit overflow-x-auto max-w-full">
              {(
                isAdminUser
                  ? ([
                      ['users', `Users & Approvals (${usersList.length})`],
                      ['roles', `Admins & Moderators (${roleInvites.length + legacyAdminsWithoutInvite.length + 1})`],
                      ['keys', 'API Keys & Provider'],
                      ['agents', `AI Agents (${agentStatus?.agentConfigs.length || 6})`],
                      ['platform', 'Jobs, Archive & Policies'],
                    ] as const)
                  : ([
                      ['users', `Users & Approvals (${usersList.length})`],
                      ['platform', 'Jobs & Archives'],
                    ] as const)
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tabKey
                      ? 'bg-white text-neutral-950 shadow-2xs'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* TAB 1: USERS & APPROVALS */}
            {activeTab === 'users' && (
              <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                {userCounts.pending_review > 0 && (
                  <div className="px-6 py-3 bg-amber-50/80 border-b border-amber-200/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-amber-900">
                      {userCounts.pending_review} new company account(s) waiting for Admin preview & approval.
                    </span>
                    <button
                      type="button"
                      onClick={() => setUserFilter('pending_review')}
                      className="px-3 py-1 rounded-md bg-amber-900 text-white font-medium hover:bg-amber-950 transition-colors"
                    >
                      Review Pending
                    </button>
                  </div>
                )}
                <div className="px-6 py-4 border-b border-black/[0.06] flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search company, name, email, or country..."
                      className="saas-input pl-8 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1 p-0.5 bg-neutral-100 rounded-lg text-xs">
                    {(
                      [
                        ['all', `All (${userCounts.all})`],
                        ['active', `Active (${userCounts.active})`],
                        ['suspended', `Suspended (${userCounts.suspended})`],
                        ['pending_review', `Pending (${userCounts.pending_review})`],
                        ['admins', `Admins (${userCounts.admins})`],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setUserFilter(val)}
                        className={`px-2.5 py-1 font-medium rounded-md transition-colors whitespace-nowrap ${
                          userFilter === val
                            ? 'bg-white text-neutral-950 shadow-2xs'
                            : 'text-neutral-500 hover:text-neutral-950'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="divide-y divide-black/[0.05] text-xs">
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
                    const isAdminAccount = userStaffBadge === 'admin' || isBootstrapAdminEmail(u.email);
                    const canModifyTarget = !isSelf && (isAdminUser || !isAdminAccount);
                    const isSuspended = u.status === 'suspended';
                    const needsApproval = vStatus === 'pending_review' || isSuspended;
                    const rowBusy = busyUserUid === u.uid;
                    const confirmingDelete = confirmRemoveUid === u.uid;
                    const userJobsCount = jobCountByCompanyId.get(u.uid) || 0;

                    return (
                      <div
                        key={u.uid}
                        className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setInspectedUser(u);
                                setEditCompanyName(u.companyName || '');
                              }}
                              className="font-medium text-neutral-950 text-[13px] hover:text-blue-600 transition-colors truncate text-left"
                            >
                              {u.companyName || 'Unnamed Company'}
                            </button>
                            <span
                              className={`text-[11px] font-medium ${
                                isSuspended ? 'text-red-600' : 'text-emerald-700'
                              }`}
                            >
                              {isSuspended ? 'Suspended' : 'Active'}
                            </span>
                            <span className="text-neutral-300">·</span>
                            <span
                              className={`text-[11px] font-medium ${
                                vStatus === 'pending_review' ? 'text-amber-700' : 'text-neutral-500'
                              }`}
                            >
                              {vStatus === 'domain_verified'
                                ? 'Domain Verified'
                                : vStatus === 'website_verified'
                                  ? 'Approved'
                                  : vStatus === 'pending_review'
                                    ? 'Pending Approval'
                                    : 'Verified'}
                            </span>
                            {userStaffBadge && (
                              <>
                                <span className="text-neutral-300">·</span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                    userStaffBadge === 'admin' ? 'text-blue-700' : 'text-neutral-700'
                                  }`}
                                >
                                  <Shield className="w-3 h-3" />
                                  <span>{userStaffBadge === 'admin' ? 'Admin' : 'Moderator'}</span>
                                </span>
                              </>
                            )}
                            {u.onboardingCompleted === false && (
                              <>
                                <span className="text-neutral-300">·</span>
                                <span className="text-[11px] font-medium text-amber-700">
                                  Onboarding Incomplete
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-neutral-500 truncate">
                            {u.displayName}
                            {u.recruiterRole ? ` · ${u.recruiterRole}` : ''} · {u.email}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2.5 text-[11px] text-neutral-400">
                            <span className="font-mono tabular-nums">{userJobsCount} job(s)</span>
                            {u.country && <span>· {u.country}</span>}
                            {u.industry && <span>· {u.industry}</span>}
                            {safeWebsite && (
                              <a
                                href={safeWebsite}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-neutral-600 hover:text-neutral-950 underline"
                              >
                                <span>{safeWebsite.replace(/^https?:\/\//i, '')}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedUser(u);
                              setEditCompanyName(u.companyName || '');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] text-neutral-600 hover:text-neutral-950 hover:bg-neutral-50 transition-colors whitespace-nowrap"
                          >
                            {vStatus === 'pending_review' ? 'Preview' : 'Details'}
                          </button>

                          {isSelf ? (
                            <span className="text-[11px] font-mono text-neutral-400 pl-1">Your Account</span>
                          ) : !canModifyTarget ? (
                            <span className="text-[11px] font-mono text-neutral-400 pl-1">Protected Admin</span>
                          ) : (
                            <>
                              {needsApproval && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleApproveUser(u)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-medium hover:bg-emerald-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                                >
                                  Approve
                                </button>
                              )}
                              {!isSuspended && vStatus !== 'pending_review' && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleFlagPendingUser(u)}
                                  className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] text-neutral-600 hover:text-amber-700 hover:bg-neutral-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                                >
                                  Mark Pending
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={rowBusy}
                                onClick={() => void handleToggleUserStatus(u)}
                                className={`px-3 py-1.5 rounded-lg font-medium border transition-colors disabled:opacity-50 whitespace-nowrap ${
                                  isSuspended
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100'
                                }`}
                              >
                                {isSuspended ? 'Activate' : 'Suspend'}
                              </button>
                              {isAdminUser && (
                                confirmingDelete ? (
                                  <span className="inline-flex items-center gap-2 pl-1">
                                    <button
                                      type="button"
                                      disabled={rowBusy}
                                      onClick={() => void handleRemoveUser(u)}
                                      className="font-medium text-red-600 hover:text-red-800 whitespace-nowrap"
                                    >
                                      Confirm Remove
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRemoveUid(null)}
                                      className="font-medium text-neutral-400 hover:text-neutral-700 whitespace-nowrap"
                                    >
                                      Cancel
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={rowBusy}
                                    onClick={() => setConfirmRemoveUid(u.uid)}
                                    className="px-2.5 py-1.5 rounded-lg text-neutral-400 hover:text-red-600 transition-colors whitespace-nowrap"
                                  >
                                    Remove
                                  </button>
                                )
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <p className="p-10 text-neutral-500 text-center">No matching users found.</p>
                  )}
                </div>
              </div>
            )}

            {/* TAB 1B: MANUAL GMAIL ADMIN & MODERATOR ACCESS CONTROL (ADMIN ONLY) */}
            {activeTab === 'roles' && isAdminUser && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleGrantRoleSubmit}
                  className="lg:col-span-5 bg-white border border-black/[0.07] rounded-xl p-6 space-y-4"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-blue-700" />
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Add Admin or Moderator by Gmail
                      </h2>
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-1 leading-relaxed">
                      Enter any Gmail address to grant Admin (highest power) or Moderator access. Works immediately for existing accounts and activates automatically on first Google sign-in for new accounts.
                    </p>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                      Gmail / Google Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={newStaffEmail}
                      onChange={(e) => setNewStaffEmail(e.target.value)}
                      placeholder="teammate@gmail.com"
                      className="saas-input text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 mb-1.5">
                      Access Role *
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewStaffRole('moderator')}
                        className={`text-left px-3 py-2.5 rounded-lg border text-xs transition-colors ${
                          newStaffRole === 'moderator'
                            ? 'bg-neutral-950 border-neutral-950 text-white'
                            : 'bg-white border-black/[0.08] text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <div className="font-semibold">Moderator</div>
                        <div
                          className={`text-[10px] mt-0.5 leading-snug ${
                            newStaffRole === 'moderator' ? 'text-neutral-300' : 'text-neutral-500'
                          }`}
                        >
                          Approve companies & moderate jobs
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewStaffRole('admin')}
                        className={`text-left px-3 py-2.5 rounded-lg border text-xs transition-colors ${
                          newStaffRole === 'admin'
                            ? 'bg-blue-700 border-blue-700 text-white'
                            : 'bg-white border-black/[0.08] text-neutral-700 hover:bg-neutral-50'
                        }`}
                      >
                        <div className="font-semibold">Admin (Full Power)</div>
                        <div
                          className={`text-[10px] mt-0.5 leading-snug ${
                            newStaffRole === 'admin' ? 'text-blue-100' : 'text-neutral-500'
                          }`}
                        >
                          Manage team, API keys, agents & delete
                        </div>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={savingStaffRole}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                  >
                    {savingStaffRole ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>{savingStaffRole ? 'Granting Access...' : 'Grant Access'}</span>
                  </button>
                </form>

                <div className="lg:col-span-7 bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-black/[0.06] flex items-center justify-between">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Admin & Moderator Directory
                      </h2>
                      <p className="text-[11px] text-neutral-500 mt-0.5">
                        Admins hold highest platform authority. Moderators cannot alter roles, API keys, AI agents, or Admin accounts.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-neutral-400 tabular-nums">
                      {roleInvites.length + legacyAdminsWithoutInvite.length + 1}
                    </span>
                  </div>

                  <div className="divide-y divide-black/[0.05] text-xs">
                    {/* Immutable Primary Owner */}
                    <div className="px-6 py-3.5 flex items-center justify-between gap-4 bg-blue-50/30">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-neutral-950 truncate">
                            {SUPER_ADMIN_EMAIL}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200/80">
                            <Shield className="w-2.5 h-2.5" />
                            <span>Primary Owner · Admin</span>
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          Highest power · Protected from demotion or removal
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
                          className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-neutral-950 truncate">
                                {inv.email}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                  inv.role === 'admin'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                    : 'bg-neutral-100 text-neutral-700 border-black/[0.08]'
                                }`}
                              >
                                {inv.role === 'admin' ? 'Admin' : 'Moderator'}
                              </span>
                              <span
                                className={`text-[11px] font-medium ${
                                  claimed ? 'text-emerald-700' : 'text-amber-700'
                                }`}
                              >
                                {claimed ? 'Active' : 'Pending Sign-In'}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-400 mt-0.5 truncate">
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
                                className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 transition-colors whitespace-nowrap"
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
                                className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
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
                          className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-neutral-950 truncate">
                                {adm.email}
                              </span>
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                  admRole === 'admin'
                                    ? 'bg-blue-50 text-blue-700 border-blue-200/80'
                                    : 'bg-neutral-100 text-neutral-700 border-black/[0.08]'
                                }`}
                              >
                                {admRole === 'admin' ? 'Admin' : 'Moderator'}
                              </span>
                            </div>
                            <p className="text-[11px] text-neutral-400 mt-0.5 font-mono truncate">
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
                                className="px-2.5 py-1.5 rounded-lg border border-black/[0.08] text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 transition-colors whitespace-nowrap"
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
                                className="px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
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
              </div>
            )}

            {/* TAB 2: UNIFIED AI KEY POOL & EMAIL API (ADMIN ONLY) */}
            {activeTab === 'keys' && isAdminUser && (
              <div className="space-y-6">
                {activeProviderHasNoKeys && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-5 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      No active AI API keys in the pool yet. Paste a Groq, Gemini, or OpenAI/OpenRouter key below — every AI agent across the platform will start working immediately.
                    </span>
                  </div>
                )}

                {/* Firebase Permanent Sync Status Bar */}
                <div className="bg-white border border-black/[0.07] rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 font-medium text-neutral-950">
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${
                          agentStatus?.firestoreSync?.synced
                            ? 'bg-emerald-600'
                            : agentStatus?.firestoreSync?.rulesUpdateRequired
                              ? 'bg-amber-500'
                              : 'bg-neutral-400'
                        }`}
                      />
                      <span>
                        {agentStatus?.firestoreSync?.synced
                          ? 'Permanent Firebase Storage Active (Saved until you delete)'
                          : agentStatus?.firestoreSync?.rulesUpdateRequired
                            ? 'Firestore Rules Update Needed for Permanent Firebase Sync'
                            : 'Local Runtime Storage Active'}
                      </span>
                    </div>
                    <p className="text-neutral-500">
                      {agentStatus?.firestoreSync?.warning
                        ? agentStatus.firestoreSync.warning
                        : 'All keys added below stay saved permanently in Firebase Firestore and rotate across every AI agent automatically.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pinging}
                    onClick={() => void handleTestRotation()}
                    className="px-3.5 py-1.5 rounded-lg border border-black/[0.1] bg-neutral-50 hover:bg-neutral-100 text-neutral-900 font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    {pinging ? 'Testing Pool...' : 'Test Unified AI Ping'}
                  </button>
                </div>

                {pingResult && (
                  <div className="text-xs font-mono bg-neutral-950 text-white rounded-xl px-4 py-2.5 flex items-center justify-between gap-3">
                    <span>{pingResult}</span>
                    <button
                      type="button"
                      onClick={() => setPingResult('')}
                      className="text-neutral-400 hover:text-white text-[11px]"
                    >
                      Clear
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Left: Ultra-Simple Add Key Form */}
                  <form
                    onSubmit={handleAddRuntimeKey}
                    className="lg:col-span-5 bg-white border border-black/[0.07] rounded-xl p-6 space-y-4"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-neutral-700" />
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Step 1 · Add LLM API Key
                        </h2>
                      </div>
                      <p className="text-[11px] text-neutral-500 mt-1 leading-relaxed">
                        Paste any Groq (<span className="font-mono">gsk_...</span>), Gemini (<span className="font-mono">AIza...</span>), or OpenRouter/OpenAI (<span className="font-mono">sk-...</span>) key. Type any model ID you want — no model restrictions.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                        API Key * (Auto-detects provider)
                      </label>
                      <input
                        type="password"
                        value={newKeyValue}
                        onChange={(e) => handleKeyInputChange(e.target.value)}
                        placeholder="Paste gsk_..., AIza..., or sk-..."
                        autoComplete="off"
                        className="saas-input text-xs font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          Provider
                        </label>
                        <select
                          value={newKeyProvider}
                          onChange={(e) => handleNewKeyProviderChange(e.target.value as AIProvider)}
                          className="saas-input text-xs"
                        >
                          <option value="groq">Groq Cloud (gsk_)</option>
                          <option value="gemini">Google Gemini (AIza)</option>
                          <option value="openai_compatible">OpenAI / OpenRouter / Custom</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          Label (Optional)
                        </label>
                        <input
                          type="text"
                          value={newKeyLabel}
                          onChange={(e) => setNewKeyLabel(e.target.value)}
                          placeholder="e.g. Groq Key 1"
                          className="saas-input text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-[11px] font-medium text-neutral-600">
                          Model ID * (Type ANY model name)
                        </label>
                        <button
                          type="button"
                          disabled={fetchingModels}
                          onClick={() =>
                            void handleFetchModels(newKeyProvider, newKeyValue, newKeyBaseUrl)
                          }
                          className="text-[11px] font-medium text-neutral-700 hover:text-neutral-950 underline disabled:opacity-50"
                        >
                          {fetchingModels ? 'Loading models...' : 'Load Live Models'}
                        </button>
                      </div>
                      <input
                        type="text"
                        list={`model-suggestions-${newKeyProvider}`}
                        value={newKeyModel}
                        onChange={(e) => {
                          setModelManuallyEdited(true);
                          setNewKeyModel(e.target.value);
                        }}
                        placeholder="e.g. llama-3.3-70b-versatile or any new model ID"
                        className="saas-input text-xs font-mono"
                      />
                      <datalist id={`model-suggestions-${newKeyProvider}`}>
                        {Array.from(
                          new Set([
                            ...(fetchedModelsByProvider[newKeyProvider] || []),
                            ...(agentStatus?.keyRotation.providers.find(
                              (p) => p.id === newKeyProvider
                            )?.presetModels || []),
                          ])
                        ).map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                      {(fetchedModelsByProvider[newKeyProvider] || []).length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) {
                              setModelManuallyEdited(true);
                              setNewKeyModel(e.target.value);
                            }
                          }}
                          className="saas-input text-[11px] font-mono mt-1.5 text-neutral-600"
                        >
                          <option value="">
                            Pick from {(fetchedModelsByProvider[newKeyProvider] || []).length} live models...
                          </option>
                          {(fetchedModelsByProvider[newKeyProvider] || []).map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    {newKeyProvider === 'openai_compatible' && (
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          API Base URL (OpenAI / OpenRouter / Custom)
                        </label>
                        <input
                          type="url"
                          value={newKeyBaseUrl}
                          onChange={(e) => setNewKeyBaseUrl(e.target.value)}
                          placeholder="https://openrouter.ai/api/v1"
                          className="saas-input text-xs font-mono"
                        />
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={addingKey}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{addingKey ? 'Saving to Firebase...' : 'Add Key to Unified Pool'}</span>
                    </button>
                  </form>

                  {/* Right: Unified Key Rotation Pool */}
                  <div className="lg:col-span-7 bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Unified Key Rotation Pool
                        </h2>
                        <p className="text-[11px] text-neutral-500 mt-0.5">
                          Every enabled key below rotates automatically across all AI tasks.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleChangeRotationScope(
                              agentStatus?.keyRotation.rotationScope === 'unified'
                                ? 'single_provider'
                                : 'unified'
                            )
                          }
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                            agentStatus?.keyRotation.rotationScope === 'unified'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-neutral-50 border-black/[0.08] text-neutral-600'
                          }`}
                        >
                          {agentStatus?.keyRotation.rotationScope === 'unified'
                            ? 'Unified All-Providers: ON'
                            : 'Single Provider Only'}
                        </button>
                        <div className="inline-flex items-center p-0.5 bg-neutral-100 rounded-lg">
                          {(
                            [
                              ['round_robin', 'Round-Robin'],
                              ['least_used', 'Least-Used'],
                              ['failover', 'Failover'],
                            ] as const
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => void handleChangeStrategy(mode)}
                              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                                agentStatus?.keyRotation.strategy === mode
                                  ? 'bg-white text-neutral-950 shadow-2xs'
                                  : 'text-neutral-500 hover:text-neutral-950'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleResetCooldowns()}
                          className="text-xs font-medium text-neutral-500 hover:text-neutral-950"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-black/[0.06] text-neutral-400 font-medium">
                            <th className="py-2.5 px-5">Key & Provider</th>
                            <th className="py-2.5 px-4">Model ID</th>
                            <th className="py-2.5 px-4">Status</th>
                            <th className="py-2.5 px-4 text-right">Req / Err</th>
                            <th className="py-2.5 px-5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.05]">
                          {(agentStatus?.keyRotation.slots || []).map((slot) => {
                            const isEditingSlot = editingSlotId === slot.slotId && editSlotDraft;
                            return (
                              <React.Fragment key={slot.slotId}>
                                <tr className="hover:bg-neutral-50/60 transition-colors">
                                  <td className="py-3 px-5 font-mono text-neutral-900">
                                    <div className="font-medium">{slot.envVarName}</div>
                                    <div className="text-[11px] text-neutral-400">
                                      {slot.provider.replace('_', ' ')} · {slot.keyHint}
                                    </div>
                                  </td>
                                  <td className="py-3 px-4 font-mono text-neutral-700">
                                    <div className="max-w-[200px] truncate" title={slot.model}>
                                      {slot.model}
                                    </div>
                                    {slot.baseUrl && (
                                      <div className="text-[10px] text-neutral-400 max-w-[200px] truncate">
                                        {slot.baseUrl}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 font-medium">
                                    <span
                                      className={
                                        slot.status === 'active'
                                          ? 'text-emerald-700'
                                          : slot.status === 'cooldown'
                                            ? 'text-amber-700'
                                            : 'text-neutral-400'
                                      }
                                    >
                                      {slot.status === 'cooldown'
                                        ? `Cooldown (${slot.cooldownRemainingSec}s)`
                                        : slot.status}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono tabular-nums text-neutral-700">
                                    {slot.requestsHandled} / {slot.errorCount}
                                  </td>
                                  <td className="py-3 px-5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-3">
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
                                          className="font-medium text-neutral-700 hover:text-neutral-950"
                                        >
                                          {isEditingSlot ? 'Cancel' : 'Edit'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleToggleSlot(slot.slotId, slot.status !== 'disabled')
                                        }
                                        className="font-medium text-neutral-600 hover:text-neutral-950"
                                      >
                                        {slot.status === 'disabled' ? 'Enable' : 'Disable'}
                                      </button>
                                      {slot.source === 'admin' && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteRuntimeKey(slot.slotId)}
                                          className="font-medium text-neutral-400 hover:text-red-600"
                                        >
                                          Delete
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                                {isEditingSlot && editSlotDraft && (
                                  <tr className="bg-neutral-50/90">
                                    <td colSpan={5} className="px-5 py-3">
                                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                        <div className="sm:col-span-3">
                                          <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                                            Label
                                          </label>
                                          <input
                                            type="text"
                                            value={editSlotDraft.label}
                                            onChange={(e) =>
                                              setEditSlotDraft({
                                                ...editSlotDraft,
                                                label: e.target.value,
                                              })
                                            }
                                            className="saas-input py-1.5 text-xs"
                                          />
                                        </div>
                                        <div className="sm:col-span-5">
                                          <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                                            Any Model ID
                                          </label>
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
                                            className="saas-input py-1.5 text-xs font-mono"
                                          />
                                        </div>
                                        {slot.provider === 'openai_compatible' && (
                                          <div className="sm:col-span-2">
                                            <label className="block text-[10px] font-medium text-neutral-500 mb-1">
                                              Base URL
                                            </label>
                                            <input
                                              type="url"
                                              value={editSlotDraft.baseUrl}
                                              onChange={(e) =>
                                                setEditSlotDraft({
                                                  ...editSlotDraft,
                                                  baseUrl: e.target.value,
                                                })
                                              }
                                              className="saas-input py-1.5 text-xs font-mono"
                                            />
                                          </div>
                                        )}
                                        <div
                                          className={`${
                                            slot.provider === 'openai_compatible'
                                              ? 'sm:col-span-2'
                                              : 'sm:col-span-4'
                                          } flex justify-end`}
                                        >
                                          <button
                                            type="button"
                                            disabled={savingSlotId === slot.slotId}
                                            onClick={() => void handleSaveSlotEdit(slot.slotId)}
                                            className="px-3.5 py-1.5 rounded-lg bg-neutral-950 text-white text-xs font-medium hover:bg-neutral-800 disabled:opacity-50"
                                          >
                                            {savingSlotId === slot.slotId ? 'Saving...' : 'Save Model'}
                                          </button>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                          {(agentStatus?.keyRotation.slots || []).length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-neutral-500">
                                No API keys configured yet. Paste your first key on the left.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Free Email Delivery API Configuration (Brevo / Resend / SMTP) */}
                <div className="bg-white border border-black/[0.07] rounded-xl p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-black/[0.06] pb-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-neutral-700" />
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Automatic Email Delivery API (Brevo / Resend / SMTP)
                        </h2>
                      </div>
                      <p className="text-xs text-neutral-500 mt-1">
                        Enter a free Brevo (300/day), Resend (100/day), or Gmail App Password SMTP credential here to enable 1-click automatic emails immediately. Settings are also backed up permanently in Firebase until you clear them.
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 ${
                        agentStatus?.smtpConfigured
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                          : 'bg-amber-50 text-amber-800 border border-amber-200/80'
                      }`}
                    >
                      {agentStatus?.smtpConfigured
                        ? `Active · ${agentStatus.emailConfig?.providerLabel || agentStatus.emailProviderLabel || 'Email API'}`
                        : 'Free Browser Dispatch Only'}
                    </span>
                  </div>

                  {agentStatus?.emailConfig?.configured && (
                    <div className="rounded-lg bg-neutral-50 border border-black/[0.06] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-neutral-600 font-mono">
                        <span>Driver: {agentStatus.emailConfig.providerLabel}</span>
                        {agentStatus.emailConfig.senderEmail && (
                          <span>Sender: {agentStatus.emailConfig.senderEmail}</span>
                        )}
                        {agentStatus.emailConfig.keyHint && (
                          <span>Secret: {agentStatus.emailConfig.keyHint}</span>
                        )}
                      </div>
                      {agentStatus.emailConfig.source === 'admin' && (
                        <button
                          type="button"
                          disabled={savingEmailConfig}
                          onClick={() => void handleClearEmailConfig()}
                          className="text-xs font-medium text-neutral-500 hover:text-red-600 transition-colors"
                        >
                          Clear Admin Override
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <form onSubmit={handleSaveEmailConfig} className="lg:col-span-7 space-y-4">
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            ['brevo', 'Brevo Free API', '300 emails/day'],
                            ['resend', 'Resend Free API', '100 emails/day'],
                            ['smtp', 'Gmail / Custom SMTP', 'App Password'],
                          ] as const
                        ).map(([id, title, sub]) => {
                          const selected = emailProviderChoice === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setEmailProviderChoice(id)}
                              className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                                selected
                                  ? 'bg-neutral-950 border-neutral-950 text-white'
                                  : 'bg-white border-black/[0.08] text-neutral-700 hover:bg-neutral-50'
                              }`}
                            >
                              <div className="font-medium truncate">{title}</div>
                              <div
                                className={`text-[10px] mt-0.5 ${
                                  selected ? 'text-neutral-300' : 'text-neutral-400'
                                }`}
                              >
                                {sub}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {emailProviderChoice === 'smtp' ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              SMTP Username / Gmail Address *
                            </label>
                            <input
                              type="text"
                              value={emailSmtpUserInput}
                              onChange={(e) => setEmailSmtpUserInput(e.target.value)}
                              placeholder="you@gmail.com"
                              className="saas-input text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              SMTP Password / App Password *
                            </label>
                            <input
                              type="password"
                              value={emailSmtpPassInput}
                              onChange={(e) => setEmailSmtpPassInput(e.target.value)}
                              placeholder="16-character App Password"
                              autoComplete="off"
                              className="saas-input text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              SMTP Host (auto-detected for Gmail/Outlook)
                            </label>
                            <input
                              type="text"
                              value={emailSmtpHostInput}
                              onChange={(e) => setEmailSmtpHostInput(e.target.value)}
                              placeholder="smtp.gmail.com"
                              className="saas-input text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              SMTP Port & From Address
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="number"
                                value={emailSmtpPortInput}
                                onChange={(e) => setEmailSmtpPortInput(Number(e.target.value) || 587)}
                                className="saas-input text-xs font-mono w-24"
                              />
                              <input
                                type="text"
                                value={emailSenderInput}
                                onChange={(e) => setEmailSenderInput(e.target.value)}
                                placeholder="From email (optional)"
                                className="saas-input text-xs flex-1"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              {emailProviderChoice === 'brevo'
                                ? 'Brevo API Key (xkeysib-...) *'
                                : 'Resend API Key (re_...) *'}
                            </label>
                            <input
                              type="password"
                              value={emailApiKeyInput}
                              onChange={(e) => setEmailApiKeyInput(e.target.value)}
                              placeholder={emailProviderChoice === 'brevo' ? 'xkeysib-...' : 're_...'}
                              autoComplete="off"
                              className="saas-input text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              {emailProviderChoice === 'brevo'
                                ? 'Verified Sender Email *'
                                : 'Sender Email (or onboarding@resend.dev)'}
                            </label>
                            <input
                              type="text"
                              value={emailSenderInput}
                              onChange={(e) => setEmailSenderInput(e.target.value)}
                              placeholder={
                                emailProviderChoice === 'brevo'
                                  ? 'hr@yourcompany.com'
                                  : 'HireMe <onboarding@resend.dev>'
                              }
                              className="saas-input text-xs"
                            />
                          </div>
                          {emailProviderChoice === 'brevo' && (
                            <div>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                                Sender Display Name
                              </label>
                              <input
                                type="text"
                                value={emailSenderNameInput}
                                onChange={(e) => setEmailSenderNameInput(e.target.value)}
                                placeholder="HireMe"
                                className="saas-input text-xs"
                              />
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={savingEmailConfig}
                        className="inline-flex items-center gap-1.5 py-2 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                      >
                        {savingEmailConfig && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{savingEmailConfig ? 'Saving Email Config...' : 'Save & Activate Email API'}</span>
                      </button>
                    </form>

                    {/* Live Test Delivery Box */}
                    <div className="lg:col-span-5 rounded-xl border border-black/[0.06] bg-neutral-50/70 p-4 space-y-3">
                      <h3 className="text-xs font-semibold text-neutral-900">
                        Verify Live Email Delivery
                      </h3>
                      <p className="text-[11px] text-neutral-500 leading-relaxed">
                        Send a real test email through Python <span className="font-mono">email_agent.py</span> to confirm your API key & verified sender work end-to-end.
                      </p>
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          Test Recipient Email
                        </label>
                        <input
                          type="email"
                          value={emailTestRecipient}
                          onChange={(e) => setEmailTestRecipient(e.target.value)}
                          placeholder={currentEmail || 'admin@example.com'}
                          className="saas-input text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={testingEmailConfig || !agentStatus?.smtpConfigured}
                        onClick={() => void handleSendTestEmail()}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-medium text-neutral-950 bg-white border border-black/[0.12] rounded-lg hover:bg-neutral-100 disabled:opacity-45 transition-colors"
                      >
                        {testingEmailConfig ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>{testingEmailConfig ? 'Sending Test...' : 'Send Test Email'}</span>
                      </button>
                      {emailTestResult && (
                        <p
                          className={`text-[11px] rounded-lg px-3 py-2 border font-medium ${
                            emailTestResult.ok
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-red-50 border-red-200 text-red-700'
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

            {/* TAB 3: AI AGENTS MODIFICATION (ADMIN ONLY) */}
            {activeTab === 'agents' && isAdminUser && (
              <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden divide-y divide-black/[0.06]">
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
                    <div key={agent.id} className="px-6 py-4 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h3 className="text-sm font-semibold text-neutral-950">{agent.name}</h3>
                            <span
                              className={`text-[11px] font-medium ${
                                agent.enabled ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {agent.enabled ? 'Active' : 'Paused'}
                            </span>
                            {agent.isCustomized && (
                              <span className="text-[11px] font-medium text-blue-700">· Modified</span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-500 mt-0.5">{agent.description}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-neutral-400">
                            <span>
                              {!agent.providerOverride &&
                              !agent.modelOverride &&
                              agentStatus?.keyRotation.rotationScope === 'unified'
                                ? 'Unified Pool · Per-Key Model'
                                : `${agent.resolvedProvider} · ${agent.resolvedModel}`}
                            </span>
                            <span>·</span>
                            <span>temp {agent.temperature.toFixed(2)}</span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {agent.calls || 0} calls / {agent.errors || 0} err
                            </span>
                          </div>
                          {agent.lastError && (
                            <p className="mt-1 text-[11px] text-red-600 font-mono truncate">
                              Last error: {agent.lastError}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 text-xs">
                          <button
                            type="button"
                            disabled={testing || !agent.enabled}
                            onClick={() => void handleTestSingleAgent(agent)}
                            className="px-3 py-1.5 rounded-lg border border-black/[0.08] text-neutral-700 hover:bg-neutral-50 disabled:opacity-45 font-medium transition-colors"
                          >
                            {testing ? 'Testing...' : 'Test'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleAgentEnabled(agent)}
                            className={`px-3 py-1.5 rounded-lg border font-medium transition-colors ${
                              agent.enabled
                                ? 'border-black/[0.08] text-neutral-700 hover:bg-neutral-50'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                          >
                            {agent.enabled ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenAgentEditor(agent)}
                            className="px-3.5 py-1.5 rounded-lg bg-neutral-950 text-white font-medium hover:bg-neutral-800 transition-colors"
                          >
                            {isEditing ? 'Close' : 'Modify'}
                          </button>
                        </div>
                      </div>

                      {testOut && (
                        <p
                          className={`text-xs font-mono rounded-lg px-3 py-2 border ${
                            testOut.startsWith('Failed')
                              ? 'bg-red-50/70 border-red-200/80 text-red-700'
                              : 'bg-neutral-50 border-black/[0.06] text-neutral-700'
                          }`}
                        >
                          {testOut}
                        </p>
                      )}

                      {isEditing && agentDraft && (
                        <div className="rounded-lg border border-black/[0.07] bg-neutral-50/70 p-4 space-y-3">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                                Provider Routing
                              </label>
                              <select
                                value={agentDraft.providerOverride}
                                onChange={(e) =>
                                  setAgentDraft({
                                    ...agentDraft,
                                    providerOverride: e.target.value as AIProvider | '',
                                  })
                                }
                                className="saas-input text-xs"
                              >
                                <option value="">Use Unified Key Pool (Recommended)</option>
                                <option value="groq">Groq Cloud Only</option>
                                <option value="gemini">Google Gemini Only</option>
                                <option value="openai_compatible">OpenAI / Custom Only</option>
                              </select>
                            </div>
                            <div>
                              <div className="flex items-center justify-between mb-1">
                                <label className="block text-[11px] font-medium text-neutral-600">
                                  Model Override (Optional — any model ID)
                                </label>
                                <button
                                  type="button"
                                  disabled={fetchingModels}
                                  onClick={() => void handleFetchModels(activeEditProvider)}
                                  className="text-[11px] font-medium text-neutral-700 hover:text-neutral-950 underline"
                                >
                                  Load Live Models
                                </button>
                              </div>
                              <input
                                type="text"
                                list={`agent-models-${agent.id}`}
                                value={agentDraft.modelOverride}
                                onChange={(e) =>
                                  setAgentDraft({ ...agentDraft, modelOverride: e.target.value })
                                }
                                placeholder="Leave blank to use each key's own model"
                                className="saas-input text-xs font-mono"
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
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-medium text-neutral-600">
                                Temperature
                              </label>
                              <span className="font-mono text-[11px] text-neutral-500 tabular-nums">
                                {agentDraft.temperature.toFixed(2)}
                              </span>
                            </div>
                            <input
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
                              className="w-full accent-neutral-950"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                              System Instruction
                            </label>
                            <textarea
                              rows={3}
                              value={agentDraft.systemInstruction}
                              onChange={(e) =>
                                setAgentDraft({
                                  ...agentDraft,
                                  systemInstruction: e.target.value,
                                })
                              }
                              className="saas-input text-xs font-mono leading-relaxed"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResetAgentConfig(agent.id)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-950 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reset Default</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSaveAgentConfig(agent.id)}
                              className="px-4 py-1.5 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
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

            {/* TAB 4: JOBS, ARCHIVED HISTORIES & POLICIES */}
            {activeTab === 'platform' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 space-y-6">
                  {/* Platform Jobs */}
                  <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Platform Jobs
                        </h2>
                        <span className="font-mono text-xs text-neutral-400 tabular-nums">
                          {filteredJobs.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={jobSearch}
                          onChange={(e) => setJobSearch(e.target.value)}
                          placeholder="Search jobs..."
                          className="saas-input py-1 px-2.5 text-xs w-36 sm:w-44"
                        />
                        <select
                          value={jobStatusFilter}
                          onChange={(e) => setJobStatusFilter(e.target.value as 'all' | JobStatus)}
                          className="saas-input py-1 px-2 text-xs w-32"
                        >
                          <option value="all">All Status</option>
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
                    <div className="divide-y divide-black/[0.05] text-xs">
                      {filteredJobs.slice(0, 40).map((job) => {
                        const busy = busyJobId === job.id;
                        const stageMeta = getJobStageMeta(job.status);
                        return (
                          <div
                            key={job.id}
                            className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-neutral-950 text-[13px] truncate">{job.title}</p>
                              <p className="text-neutral-500 truncate mt-0.5">
                                {job.companyName} ·{' '}
                                <span className={`font-medium ${stageMeta.toneClass}`}>
                                  {stageMeta.shortLabel}
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              {job.status === 'published' && (
                                <button
                                  type="button"
                                  onClick={() => onNavigate(`/apply/${job.id}`)}
                                  className="inline-flex items-center gap-1 text-neutral-600 hover:text-neutral-950"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>View</span>
                                </button>
                              )}
                              {isJobEditable(job.status) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleJobPublish(job)}
                                  className="text-neutral-600 hover:text-neutral-950 disabled:opacity-50"
                                >
                                  {job.status === 'published' ? 'Unpublish' : 'Publish'}
                                </button>
                              )}
                              {isAdminUser && (
                                job.status !== 'purged' ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleAdminPurgeJob(job)}
                                    className="inline-flex items-center gap-1 font-medium text-neutral-500 hover:text-red-600 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Force Purge</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleAdminDeleteJob(job)}
                                    className="font-medium text-neutral-400 hover:text-red-600 disabled:opacity-50"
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
                        <p className="p-8 text-neutral-500 text-center">No matching jobs found.</p>
                      )}
                    </div>
                  </div>

                  {/* Archived Hiring Histories */}
                  <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-black/[0.06] flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Archived Hiring Histories
                      </h2>
                      <span className="font-mono text-xs text-neutral-400 tabular-nums">
                        {allHistories.length}
                      </span>
                    </div>
                    {allHistories.length === 0 ? (
                      <p className="p-8 text-xs text-neutral-500 text-center">
                        No completed hiring archives yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-black/[0.05] text-xs">
                        {allHistories.slice(0, 30).map((h) => (
                          <div
                            key={h.id}
                            className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-neutral-50/70"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-neutral-950 text-[13px] truncate">
                                {h.jobTitle} · <span className="text-neutral-500 font-normal">{h.companyName}</span>
                              </p>
                              <p className="text-neutral-500 mt-0.5 font-mono tabular-nums">
                                {h.totalApplicants} CVs · {h.shortlistedCount} shortlisted · {h.invitedTopCount} invited ·{' '}
                                <span
                                  className={
                                    h.retentionStatus === 'purged' ? 'text-emerald-700' : 'text-amber-700'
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
                                className="text-neutral-400 hover:text-red-600 transition-colors shrink-0 self-start sm:self-center"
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

                {isAdminUser && (
                  <div className="lg:col-span-5 space-y-6">
                    <form
                      onSubmit={handleSaveGlobalSettings}
                      className="bg-white border border-black/[0.07] rounded-xl p-6 space-y-4"
                    >
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Platform Policies
                      </h2>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                            Auto-Purge (Hours)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={168}
                            value={settings.retentionHours}
                            onChange={(e) =>
                              setSettings({ ...settings, retentionHours: Number(e.target.value) || 24 })
                            }
                            className="saas-input font-mono tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-neutral-600 mb-1.5">
                            Max CVs / Job
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={500}
                            value={settings.maxAppsPerJob}
                            onChange={(e) =>
                              setSettings({ ...settings, maxAppsPerJob: Number(e.target.value) || 100 })
                            }
                            className="saas-input font-mono tabular-nums"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2.5 text-xs text-neutral-700 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={settings.allowPublicSignups}
                          onChange={(e) =>
                            setSettings({ ...settings, allowPublicSignups: e.target.checked })
                          }
                          className="rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                        />
                        <span>Allow new company onboarding via Google Sign-In</span>
                      </label>

                      <button
                        type="submit"
                        disabled={savingSettings}
                        className="w-full py-2 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                      >
                        {savingSettings ? 'Saving...' : 'Save Policies'}
                      </button>
                    </form>

                    {/* Email & SMTP Status */}
                    <div className="bg-white border border-black/[0.07] rounded-xl p-6 space-y-2">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Email Delivery Engine
                        </h2>
                        <span
                          className={`text-xs font-medium ${
                            agentStatus?.smtpConfigured ? 'text-emerald-700' : 'text-blue-700'
                          }`}
                        >
                          {agentStatus?.smtpConfigured ? 'Auto-Send Active' : 'Free Browser Mode'}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500">
                        {agentStatus?.emailProviderLabel
                          ? `Active driver: ${agentStatus.emailProviderLabel}${agentStatus.smtpHost ? ` (${agentStatus.smtpHost})` : ''}.`
                          : 'Python email_agent.py ready (Brevo / Resend / Python smtplib) with free 1-click Gmail Web & .eml dispatch in Mailer.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('keys')}
                        className="text-xs font-medium text-neutral-900 underline hover:text-blue-700"
                      >
                        Configure Email API in API Keys tab →
                      </button>
                    </div>

                    {/* Python Workers */}
                    <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                      <div className="px-6 py-4 border-b border-black/[0.06] flex items-center justify-between">
                        <h2 className="font-display text-sm font-semibold text-neutral-950">
                          Python Workers
                        </h2>
                        <span className="font-mono text-xs text-neutral-500">
                          {agentStatus?.pythonRuntime || 'Python 3.11'}
                        </span>
                      </div>
                      <div className="divide-y divide-black/[0.05] text-xs px-6">
                        {(agentStatus?.agents || []).map((name) => {
                          const stats = agentStatus?.agentTelemetry?.[name];
                          return (
                            <div key={name} className="py-3 flex items-center justify-between gap-4">
                              <span className="font-mono text-neutral-800">{name}.py</span>
                              <span className="font-mono text-neutral-500 tabular-nums">
                                {stats?.calls || 0} calls
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* Slide-over User / Company Inspector Drawer */}
      {inspectedUser && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div
            className="fixed inset-0 bg-black/20 backdrop-blur-[1px]"
            onClick={() => setInspectedUser(null)}
          />
          <aside className="relative z-10 w-full max-w-md bg-white h-full border-l border-black/[0.08] shadow-xl flex flex-col">
            <div className="px-6 py-4 border-b border-black/[0.06] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-medium text-neutral-400">
                  Company Preview
                </p>
                <h3 className="font-display text-base font-semibold text-neutral-950 truncate mt-0.5">
                  {inspectedUser.companyName || 'Unnamed Company'}
                </h3>
                <p className="text-xs text-neutral-500 truncate">{inspectedUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedUser(null)}
                className="p-1.5 text-neutral-400 hover:text-neutral-900 rounded-md"
                aria-label="Close details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {(isAdminUser || (!userIsAdmin(inspectedUser) && inspectedUser.uid !== user.uid)) &&
                inspectedUser.uid !== user.uid && (
                  <div className="rounded-xl border border-black/[0.08] bg-neutral-50 p-3.5 flex flex-wrap items-center gap-2">
                    {(inspectedUser.verificationStatus === 'pending_review' ||
                      inspectedUser.status === 'suspended') && (
                      <button
                        type="button"
                        disabled={busyUserUid === inspectedUser.uid}
                        onClick={() => void handleApproveUser(inspectedUser)}
                        className="flex-1 px-3 py-2 rounded-lg bg-emerald-700 text-white font-medium hover:bg-emerald-800 disabled:opacity-50 transition-colors"
                      >
                        Approve & Activate Account
                      </button>
                    )}
                    {inspectedUser.status === 'active' &&
                      inspectedUser.verificationStatus !== 'pending_review' && (
                        <button
                          type="button"
                          disabled={busyUserUid === inspectedUser.uid}
                          onClick={() => void handleFlagPendingUser(inspectedUser)}
                          className="px-3 py-2 rounded-lg border border-black/[0.08] bg-white text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 transition-colors"
                        >
                          Mark Pending
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={busyUserUid === inspectedUser.uid}
                      onClick={() => void handleToggleUserStatus(inspectedUser)}
                      className={`px-3 py-2 rounded-lg font-medium border transition-colors disabled:opacity-50 ${
                        inspectedUser.status === 'suspended'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {inspectedUser.status === 'suspended' ? 'Activate' : 'Suspend'}
                    </button>
                  </div>
                )}

              <div className="grid grid-cols-2 gap-3 bg-[#FAFAFA] border border-black/[0.06] rounded-xl p-4">
                <div>
                  <p className="text-neutral-400">Account Status</p>
                  <p
                    className={`font-medium mt-0.5 ${
                      inspectedUser.status === 'suspended' ? 'text-red-600' : 'text-emerald-700'
                    }`}
                  >
                    {inspectedUser.status === 'suspended' ? 'Suspended' : 'Active'}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">Verification</p>
                  <p className="font-medium text-neutral-900 mt-0.5">
                    {inspectedUser.verificationStatus === 'pending_review'
                      ? 'Pending Approval'
                      : inspectedUser.verificationStatus === 'website_verified'
                        ? 'Approved'
                        : inspectedUser.verificationStatus || 'Verified'}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">Jobs Posted</p>
                  <p className="font-mono font-semibold text-neutral-900 mt-0.5 tabular-nums">
                    {allJobs.filter((j) => j.companyId === inspectedUser.uid).length}
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">Completed Cycles</p>
                  <p className="font-mono font-semibold text-neutral-900 mt-0.5 tabular-nums">
                    {allHistories.filter((h) => h.companyId === inspectedUser.uid).length}
                  </p>
                </div>
              </div>

              {isAdminUser && (
                <div className="space-y-2">
                  <label className="block font-medium text-neutral-600">Company Name</label>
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
                      className="px-3.5 py-2 rounded-lg bg-neutral-950 text-white font-medium hover:bg-neutral-800 disabled:opacity-50 shrink-0"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2.5 pt-2 border-t border-black/[0.06]">
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-400">Recruiter</span>
                  <span className="text-neutral-800 text-right">
                    {inspectedUser.displayName} ({inspectedUser.recruiterRole || 'Recruiter'})
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-400">Location</span>
                  <span className="text-neutral-800 text-right">{inspectedUser.country || '—'}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-400">Industry & Size</span>
                  <span className="text-neutral-800 text-right">
                    {inspectedUser.industry || '—'} · {inspectedUser.companySize || '—'}
                  </span>
                </div>
                {inspectedUser.companyWebsite && (
                  <div className="flex justify-between gap-4">
                    <span className="text-neutral-400">Website</span>
                    <a
                      href={inspectedUser.companyWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-neutral-900 underline truncate"
                    >
                      {inspectedUser.companyWebsite}
                    </a>
                  </div>
                )}
                {inspectedUser.linkedInUrl && (
                  <div className="flex justify-between gap-4">
                    <span className="text-neutral-400">LinkedIn</span>
                    <a
                      href={inspectedUser.linkedInUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-neutral-900 underline truncate"
                    >
                      Open Profile
                    </a>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="text-neutral-400">UID</span>
                  <span className="font-mono text-[11px] text-neutral-500">{inspectedUser.uid}</span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
