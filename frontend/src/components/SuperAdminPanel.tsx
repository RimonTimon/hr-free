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
import { db, generateSafeId } from '../lib/firebase';
import {
  apiAddRuntimeApiKey,
  apiClearAdminEmailConfig,
  apiClearUserAuthCache,
  apiDeleteRuntimeApiKey,
  apiGetAdminAgentStatus,
  apiSaveAdminEmailConfig,
  apiTestAdminEmail,
  apiTestRotationPing,
  apiTestSingleAgent,
  apiUpdateAgentConfig,
  apiUpdateRotationStrategy,
  type AIProvider,
  type AdminAgentConfig,
  type AdminAgentStatusResponse,
  type AgentId,
  type EmailProviderChoice,
} from '../lib/api';
import {
  isBootstrapAdminEmail,
  type HiringHistoryRecord,
  type JobPost,
  type JobStatus,
  type SystemSettings,
  type UserProfile,
} from '../types';
import { getJobStageMeta, isJobEditable, isJobPipelineActive } from '../lib/workflow';

interface SuperAdminPanelProps {
  user: User;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

type AdminTab = 'users' | 'keys' | 'agents' | 'platform';

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({ user, onSignOut, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [agentStatus, setAgentStatus] = useState<AdminAgentStatusResponse | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [adminUids, setAdminUids] = useState<Set<string>>(new Set());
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
  const [savingAiConfig, setSavingAiConfig] = useState(false);

  const [newKeyProvider, setNewKeyProvider] = useState<AIProvider>('groq');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [addingKey, setAddingKey] = useState(false);

  const [emailProviderChoice, setEmailProviderChoice] = useState<EmailProviderChoice>('brevo');
  const [emailApiKeyInput, setEmailApiKeyInput] = useState('');
  const [emailSenderInput, setEmailSenderInput] = useState('');
  const [emailSenderNameInput, setEmailSenderNameInput] = useState('HireMe');
  const [emailSmtpHostInput, setEmailSmtpHostInput] = useState('');
  const [emailSmtpPortInput, setEmailSmtpPortInput] = useState(587);
  const [emailSmtpUserInput, setEmailSmtpUserInput] = useState('');
  const [emailSmtpPassInput, setEmailSmtpPassInput] = useState('');
  const [emailTestRecipient, setEmailTestRecipient] = useState(user.email || '');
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
  const [isAdminDoc, setIsAdminDoc] = useState(false);

  const isEmailAdmin =
    Boolean(user.emailVerified) && isBootstrapAdminEmail(user.email);
  const isAuthorized = Boolean(user.emailVerified) && (isEmailAdmin || isAdminDoc);

  useEffect(() => {
    let active = true;
    async function checkAdminDoc() {
      if (!user.emailVerified || isEmailAdmin) return;
      try {
        const snap = await getDoc(doc(db, 'admins', user.uid));
        if (active && snap.exists()) {
          setIsAdminDoc(true);
        }
      } catch {
        // Ignore if not admin
      }
    }
    void checkAdminDoc();
    return () => {
      active = false;
    };
  }, [user.uid, user.emailVerified, isEmailAdmin]);

  const loadAllAdminData = useCallback(async () => {
    if (!isAuthorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [statusData, usersSnap, adminsSnap, jobsSnap, histSnap, settingsSnap] = await Promise.all([
        apiGetAdminAgentStatus(),
        getDocs(query(collection(db, 'users'), limit(150))),
        getDocs(query(collection(db, 'admins'), limit(50))),
        getDocs(query(collection(db, 'jobs'), limit(150))),
        getDocs(query(collection(db, 'hiring_histories'), limit(100))),
        getDoc(doc(db, 'system_settings', 'global')),
      ]);

      setAgentStatus(statusData);
      setNewKeyProvider(statusData.keyRotation.provider);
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
      setAdminUids(new Set(adminsSnap.docs.map((d) => d.id)));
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

      let resolvedProvider = statusData.keyRotation.provider;
      let resolvedModel = statusData.keyRotation.model;
      let resolvedBaseUrl = statusData.keyRotation.customBaseUrl;
      let resolvedStrategy = statusData.keyRotation.strategy;

      if (settingsSnap.exists()) {
        const s = settingsSnap.data() as SystemSettings;
        resolvedStrategy = s.rotationStrategy || resolvedStrategy;
        const savedProviderHasKeys = Boolean(
          s.aiProvider &&
            statusData.keyRotation.providers.some(
              (p) => p.id === s.aiProvider && p.configuredKeys > 0
            )
        );
        if (s.aiProvider && savedProviderHasKeys) {
          resolvedProvider = s.aiProvider;
          if (s.aiModel) resolvedModel = s.aiModel;
        }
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

        if (
          resolvedProvider !== statusData.keyRotation.provider ||
          resolvedModel !== statusData.keyRotation.model
        ) {
          try {
            const synced = await apiUpdateRotationStrategy({
              provider: resolvedProvider,
              model: resolvedModel,
              customBaseUrl: resolvedBaseUrl,
              strategy: resolvedStrategy,
            });
            setAgentStatus((prev) => (prev ? { ...prev, keyRotation: synced.keyRotation } : prev));
          } catch {
            // Non-fatal sync error
          }
        }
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
  }, [isAuthorized]);

  useEffect(() => {
    void loadAllAdminData();
  }, [loadAllAdminData]);

  const userIsAdmin = useCallback(
    (u: UserProfile) => adminUids.has(u.uid) || isBootstrapAdminEmail(u.email),
    [adminUids]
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
      if (userIsAdmin(u)) admins += 1;
    }
    return { all: usersList.length, active, suspended, pending_review, admins };
  }, [usersList, userIsAdmin]);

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
      if (userFilter === 'admins' && !userIsAdmin(u)) return false;
      if (!q) return true;
      return (userSearchIndex.get(u.uid) || '').includes(q);
    });
  }, [usersList, userFilter, userSearch, userIsAdmin, userSearchIndex]);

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

  const handleSelectProvider = (nextProvider: AIProvider) => {
    const meta = agentStatus?.keyRotation.providers?.find((p) => p.id === nextProvider);
    setSettings((prev) => ({
      ...prev,
      aiProvider: nextProvider,
      aiModel: meta?.defaultModel || prev.aiModel,
    }));
  };

  const handleApplyAiProviderConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAiConfig(true);
    try {
      const res = await apiUpdateRotationStrategy({
        provider: settings.aiProvider,
        model: settings.aiModel.trim(),
        customBaseUrl: settings.aiBaseUrl.trim(),
      });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      await setDoc(
        doc(db, 'system_settings', 'global'),
        {
          retentionHours: Math.max(1, Math.min(168, settings.retentionHours)),
          maxAppsPerJob: Math.max(5, Math.min(500, settings.maxAppsPerJob)),
          rotationStrategy: settings.rotationStrategy,
          allowPublicSignups: settings.allowPublicSignups,
          aiProvider: res.keyRotation.provider,
          aiModel: res.keyRotation.model,
          aiBaseUrl: res.keyRotation.customBaseUrl,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => undefined);

      setNotice({
        type: 'info',
        text: `Active AI set to ${res.keyRotation.provider.toUpperCase()} (${res.keyRotation.model}).`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update AI provider & model.',
      });
    } finally {
      setSavingAiConfig(false);
    }
  };

  const handleChangeStrategy = async (strategy: 'round_robin' | 'least_used' | 'failover') => {
    try {
      const res = await apiUpdateRotationStrategy({ strategy });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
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
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to toggle key slot.' });
    }
  };

  const handleResetCooldowns = async () => {
    try {
      const res = await apiUpdateRotationStrategy({ resetCooldowns: true });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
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
        provider: settings.aiProvider,
        model: settings.aiModel.trim(),
        customBaseUrl: settings.aiBaseUrl.trim(),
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
    setAddingKey(true);
    try {
      const res = await apiAddRuntimeApiKey({
        provider: newKeyProvider,
        apiKey: newKeyValue.trim(),
        label: newKeyLabel.trim() || undefined,
      });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      setNewKeyValue('');
      setNewKeyLabel('');
      setNotice({
        type: 'info',
        text: `Added ${res.slot.provider.toUpperCase()} key (${res.slot.keyHint}).`,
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

  const handleDeleteRuntimeKey = async (slotId: string) => {
    try {
      const res = await apiDeleteRuntimeApiKey(slotId);
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      setNotice({ type: 'info', text: 'Removed API key.' });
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

  const handleToggleAdminGrant = async (target: UserProfile) => {
    if (isBootstrapAdminEmail(target.email)) return;
    setBusyUserUid(target.uid);
    const currentlyAdmin = adminUids.has(target.uid);
    try {
      if (currentlyAdmin) {
        await deleteDoc(doc(db, 'admins', target.uid));
        await updateDoc(doc(db, 'users', target.uid), {
          role: 'company',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        setAdminUids((prev) => {
          const next = new Set(prev);
          next.delete(target.uid);
          return next;
        });
        setUsersList((prev) =>
          prev.map((u) => (u.uid === target.uid ? { ...u, role: 'company' } : u))
        );
        setNotice({ type: 'info', text: `Revoked admin access from ${target.email}.` });
      } else {
        await setDoc(doc(db, 'admins', target.uid), {
          uid: target.uid,
          email: target.email.slice(0, 140),
          grantedAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'users', target.uid), {
          role: 'super_admin',
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
        setAdminUids((prev) => new Set(prev).add(target.uid));
        setUsersList((prev) =>
          prev.map((u) => (u.uid === target.uid ? { ...u, role: 'super_admin' } : u))
        );
        setNotice({ type: 'info', text: `Granted Super Admin access to ${target.email}.` });
      }
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update admin access.' });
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
    setBusyUserUid(target.uid);
    try {
      await deleteDoc(doc(db, 'users', target.uid));
      if (adminUids.has(target.uid)) {
        await deleteDoc(doc(db, 'admins', target.uid)).catch(() => undefined);
      }
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) => prev.filter((u) => u.uid !== target.uid));
      setAdminUids((prev) => {
        const next = new Set(prev);
        next.delete(target.uid);
        return next;
      });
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

  // Platform-wide automatic purge sweeper for expired completed hiring cycles
  useEffect(() => {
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
  }, [allJobs, busyJobId, handleAdminPurgeJob]);

  const handleAdminDeleteJob = async (job: JobPost) => {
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
    try {
      await deleteDoc(doc(db, 'hiring_histories', hist.id));
      setAllHistories((prev) => prev.filter((h) => h.id !== hist.id));
      setNotice({ type: 'info', text: `Removed archive record for "${hist.jobTitle}".` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to delete history.' });
    }
  };

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
          <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
            Super Admin Restricted
          </h1>
          <p className="mt-2 text-sm text-neutral-600">
            Reserved for verified platform administrators.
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

  const activeProviderMeta = agentStatus?.keyRotation.providers.find(
    (p) => p.id === agentStatus.keyRotation.provider
  );
  const activeProviderHasNoKeys = Boolean(
    activeProviderMeta && activeProviderMeta.configuredKeys === 0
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
            Super Admin
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden md:inline text-xs font-mono text-neutral-400 mr-1 truncate max-w-[200px]">
            {user.email}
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
            <div className="saas-grid-frame rounded-xl overflow-hidden grid grid-cols-2 lg:grid-cols-4 gap-px">
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Users / Companies</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {usersList.length}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                  {userCounts.active} active · {userCounts.suspended} suspended · {userCounts.pending_review} pending
                </p>
              </div>
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">API Keys Ready</p>
                <p
                  className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
                    activeProviderHasNoKeys ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {agentStatus?.keyRotation.activeSlots || 0} / {agentStatus?.keyRotation.totalConfiguredSlots || 0}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 truncate">
                  {agentStatus?.keyRotation.provider.toUpperCase()} · {agentStatus?.keyRotation.model}
                </p>
              </div>
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Active AI Agents</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {(agentStatus?.agentConfigs || []).filter((a) => a.enabled).length} / {(agentStatus?.agentConfigs || []).length}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                  {(agentStatus?.agentConfigs || []).reduce((sum, a) => sum + (a.calls || 0), 0)} AI calls
                </p>
              </div>
              <div className="bg-white p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Jobs / Archived</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {allJobs.length} / {allHistories.length}
                </p>
                <p className="mt-1 text-[11px] font-mono text-neutral-400 tabular-nums">
                  {allJobs.filter((j) => isJobPipelineActive(j.status)).length} active ·{' '}
                  {agentStatus?.smtpConfigured
                    ? `Mail ${agentStatus.emailProvider || 'SMTP'}`
                    : 'Mail Free/Web'}
                </p>
              </div>
            </div>

            {/* Clean Segmented Navigation Tabs */}
            <div className="flex items-center gap-1 p-1 bg-neutral-200/60 rounded-xl w-fit overflow-x-auto max-w-full">
              {(
                [
                  ['users', `Users (${usersList.length})`],
                  ['keys', 'API Keys & Provider'],
                  ['agents', `AI Agents (${agentStatus?.agentConfigs.length || 6})`],
                  ['platform', 'Jobs, Archive & Policies'],
                ] as const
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
                      (u.email || '').toLowerCase() === (user.email || '').toLowerCase();
                    const isBootstrap = isBootstrapAdminEmail(u.email);
                    const isAdminAccount = userIsAdmin(u);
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
                                    ? 'Pending Review'
                                    : 'Verified'}
                            </span>
                            {isAdminAccount && (
                              <>
                                <span className="text-neutral-300">·</span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700">
                                  <Shield className="w-3 h-3" />
                                  <span>Admin</span>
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
                            Details
                          </button>

                          {isSelf ? (
                            <span className="text-[11px] font-mono text-neutral-400 pl-1">Owner Account</span>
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
                              {!isBootstrap && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => void handleToggleAdminGrant(u)}
                                  className={`px-2.5 py-1.5 rounded-lg border font-medium transition-colors disabled:opacity-50 whitespace-nowrap ${
                                    adminUids.has(u.uid)
                                      ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                                      : 'border-black/[0.08] text-neutral-600 hover:text-neutral-950 hover:bg-neutral-50'
                                  }`}
                                >
                                  {adminUids.has(u.uid) ? 'Revoke Admin' : 'Make Admin'}
                                </button>
                              )}
                              {confirmingDelete ? (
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

            {/* TAB 2: API KEYS & AI PROVIDER */}
            {activeTab === 'keys' && (
              <div className="space-y-6">
                {activeProviderHasNoKeys && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-5 py-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Current active provider ({agentStatus?.keyRotation.provider.toUpperCase()}) has 0 configured keys. Add a key below or switch Default Provider.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <div className="lg:col-span-5 space-y-6">
                    {/* Add API Key */}
                    <form
                      onSubmit={handleAddRuntimeKey}
                      className="bg-white border border-black/[0.07] rounded-xl p-6 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <KeyRound className="w-4 h-4 text-neutral-700" />
                          <h2 className="font-display text-sm font-semibold text-neutral-950">
                            Add API Key
                          </h2>
                        </div>
                        <button
                          type="button"
                          disabled={pinging}
                          onClick={() => void handleTestRotation()}
                          className="text-xs font-medium text-neutral-600 hover:text-neutral-950 underline"
                        >
                          {pinging ? 'Testing...' : 'Test Ping'}
                        </button>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">Provider</label>
                        <select
                          value={newKeyProvider}
                          onChange={(e) => setNewKeyProvider(e.target.value as AIProvider)}
                          className="saas-input text-xs"
                        >
                          <option value="groq">Groq Cloud (gsk_...)</option>
                          <option value="gemini">Google Gemini (AIza...)</option>
                          <option value="openai_compatible">OpenAI / Custom</option>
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
                          placeholder="e.g. Groq Key 2"
                          className="saas-input text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">API Key *</label>
                        <input
                          type="password"
                          value={newKeyValue}
                          onChange={(e) => setNewKeyValue(e.target.value)}
                          placeholder="Paste secret key..."
                          autoComplete="off"
                          className="saas-input text-xs font-mono"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={addingKey}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{addingKey ? 'Adding...' : 'Add API Key'}</span>
                      </button>

                      {pingResult && (
                        <p className="text-xs font-mono bg-neutral-50 border border-black/[0.06] rounded-lg px-3 py-2 text-neutral-800">
                          {pingResult}
                        </p>
                      )}
                    </form>

                    {/* Global Provider & Model */}
                    <form
                      onSubmit={handleApplyAiProviderConfig}
                      className="bg-white border border-black/[0.07] rounded-xl p-6 space-y-4"
                    >
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Default AI Provider & Model
                      </h2>

                      <div className="grid grid-cols-3 gap-2">
                        {(agentStatus?.keyRotation.providers || []).map((p) => {
                          const selected = settings.aiProvider === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectProvider(p.id)}
                              className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                                selected
                                  ? 'bg-neutral-950 border-neutral-950 text-white'
                                  : 'bg-white border-black/[0.08] text-neutral-700 hover:bg-neutral-50'
                              }`}
                            >
                              <div className="font-medium truncate">
                                {p.id === 'openai_compatible' ? 'OpenAI' : p.label.split(' ')[0]}
                              </div>
                              <div
                                className={`font-mono text-[10px] mt-0.5 ${
                                  selected ? 'text-neutral-300' : 'text-neutral-400'
                                }`}
                              >
                                {p.configuredKeys} key{p.configuredKeys === 1 ? '' : 's'}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          Preset Model
                        </label>
                        <select
                          value={
                            (
                              agentStatus?.keyRotation.providers.find((p) => p.id === settings.aiProvider)
                                ?.presetModels || []
                            ).includes(settings.aiModel)
                              ? settings.aiModel
                              : '__custom__'
                          }
                          onChange={(e) => {
                            if (e.target.value !== '__custom__') {
                              setSettings((prev) => ({ ...prev, aiModel: e.target.value }));
                            }
                          }}
                          className="saas-input text-xs font-mono"
                        >
                          {(
                            agentStatus?.keyRotation.providers.find((p) => p.id === settings.aiProvider)
                              ?.presetModels || []
                          ).map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                          <option value="__custom__">Custom Model...</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                          Model ID
                        </label>
                        <input
                          type="text"
                          value={settings.aiModel}
                          onChange={(e) => setSettings((prev) => ({ ...prev, aiModel: e.target.value }))}
                          className="saas-input text-xs font-mono"
                        />
                      </div>

                      {settings.aiProvider === 'openai_compatible' && (
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                            Base URL
                          </label>
                          <input
                            type="url"
                            value={settings.aiBaseUrl}
                            onChange={(e) => setSettings((prev) => ({ ...prev, aiBaseUrl: e.target.value }))}
                            placeholder="https://openrouter.ai/api/v1"
                            className="saas-input text-xs font-mono"
                          />
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={savingAiConfig}
                        className="w-full py-2 px-4 text-xs font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 disabled:opacity-50 transition-colors"
                      >
                        {savingAiConfig ? 'Applying...' : 'Apply Provider & Model'}
                      </button>
                    </form>
                  </div>

                  {/* Active Key Rotation Pool */}
                  <div className="lg:col-span-7 bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-sm font-semibold text-neutral-950">
                        Key Rotation Pool
                      </h2>
                      <div className="flex items-center gap-3">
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
                            <th className="py-2.5 px-5">Slot</th>
                            <th className="py-2.5 px-4">Key Hint</th>
                            <th className="py-2.5 px-4">Status</th>
                            <th className="py-2.5 px-4 text-right">Req / Err</th>
                            <th className="py-2.5 px-5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.05]">
                          {(agentStatus?.keyRotation.slots || []).map((slot) => (
                            <tr key={slot.slotId} className="hover:bg-neutral-50/60 transition-colors">
                                <td className="py-3 px-5 font-mono font-medium text-neutral-900">
                                  <div>{slot.slotId}</div>
                                  <div className="text-[11px] text-neutral-400 capitalize">{slot.provider.replace('_', ' ')}</div>
                                </td>
                              <td className="py-3 px-4 font-mono text-neutral-600">
                                <div>{slot.envVarName}</div>
                                <div className="text-[11px] text-neutral-400">{slot.keyHint}</div>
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
                                  <button
                                    type="button"
                                    onClick={() => void handleToggleSlot(slot.slotId, slot.status !== 'disabled')}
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
                          ))}
                          {(agentStatus?.keyRotation.slots || []).length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-neutral-500">
                                No API keys configured yet. Add one on the left.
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
                        Enter a free Brevo (300/day), Resend (100/day), or Gmail App Password SMTP credential here to enable 1-click automatic emails immediately. For permanent persistence across container restarts, also set the same variables in your hosting environment.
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
                          placeholder={user.email || 'admin@example.com'}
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

            {/* TAB 3: AI AGENTS MODIFICATION */}
            {activeTab === 'agents' && (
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
                              {agent.resolvedProvider} · {agent.resolvedModel}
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
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                                Provider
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
                                <option value="">Use Global ({agentStatus?.keyRotation.provider})</option>
                                <option value="groq">Groq Cloud</option>
                                <option value="gemini">Google Gemini</option>
                                <option value="openai_compatible">OpenAI / Custom</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                                Model Preset
                              </label>
                              <select
                                value={
                                  !agentDraft.modelOverride
                                    ? ''
                                    : presetList.includes(agentDraft.modelOverride)
                                      ? agentDraft.modelOverride
                                      : '__custom__'
                                }
                                onChange={(e) => {
                                  if (e.target.value !== '__custom__') {
                                    setAgentDraft({ ...agentDraft, modelOverride: e.target.value });
                                  }
                                }}
                                className="saas-input text-xs font-mono"
                              >
                                <option value="">Use Global ({agentStatus?.keyRotation.model})</option>
                                {presetList.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                                <option value="__custom__">Custom Model...</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                                Custom Model ID
                              </label>
                              <input
                                type="text"
                                value={agentDraft.modelOverride}
                                onChange={(e) =>
                                  setAgentDraft({ ...agentDraft, modelOverride: e.target.value })
                                }
                                placeholder={`Global (${agentStatus?.keyRotation.model || 'default'})`}
                                className="saas-input text-xs font-mono"
                              />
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
                              {job.status !== 'purged' ? (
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
                            <button
                              type="button"
                              onClick={() => void handleDeleteHistory(h)}
                              className="text-neutral-400 hover:text-red-600 transition-colors shrink-0 self-start sm:self-center"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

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
                  Company Account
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
                    {inspectedUser.verificationStatus || 'Verified'}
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
