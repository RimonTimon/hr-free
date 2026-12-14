import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  RefreshCw,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  apiAddRuntimeApiKey,
  apiClearUserAuthCache,
  apiDeleteRuntimeApiKey,
  apiGetAdminAgentStatus,
  apiTestRotationPing,
  apiUpdateAgentConfig,
  apiUpdateRotationStrategy,
  type AIProvider,
  type AdminAgentConfig,
  type AdminAgentStatusResponse,
  type AgentId,
} from '../lib/api';
import {
  SUPER_ADMIN_EMAIL,
  type HiringHistoryRecord,
  type JobPost,
  type SystemSettings,
  type UserProfile,
} from '../types';

interface SuperAdminPanelProps {
  user: User;
  onNavigate: (path: string) => void;
}

type AdminTab = 'users' | 'keys' | 'agents' | 'platform';

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({ user, onNavigate }) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [agentStatus, setAgentStatus] = useState<AdminAgentStatusResponse | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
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

  const [editingAgentId, setEditingAgentId] = useState<AgentId | null>(null);
  const [agentDraft, setAgentDraft] = useState<{
    providerOverride: AIProvider | '';
    modelOverride: string;
    temperature: number;
    systemInstruction: string;
  } | null>(null);
  const [savingAgentId, setSavingAgentId] = useState<AgentId | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'suspended' | 'pending_review'>('all');
  const [busyUserUid, setBusyUserUid] = useState<string | null>(null);
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [pingResult, setPingResult] = useState<string>('');
  const [pinging, setPinging] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [notice, setNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);

  const isEmailAdmin =
    Boolean(user.emailVerified) &&
    (user.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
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
      const [statusData, usersSnap, jobsSnap, histSnap, settingsSnap] = await Promise.all([
        apiGetAdminAgentStatus(),
        getDocs(query(collection(db, 'users'), limit(150))),
        getDocs(query(collection(db, 'jobs'), limit(100))),
        getDocs(query(collection(db, 'hiring_histories'), limit(100))),
        getDoc(doc(db, 'system_settings', 'global')),
      ]);

      setAgentStatus(statusData);
      setNewKeyProvider(statusData.keyRotation.provider);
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
        histSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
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

  const userCounts = useMemo(() => {
    return {
      all: usersList.length,
      active: usersList.filter((u) => u.status === 'active').length,
      suspended: usersList.filter((u) => u.status === 'suspended').length,
      pending_review: usersList.filter((u) => u.verificationStatus === 'pending_review').length,
    };
  }, [usersList]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return usersList.filter((u) => {
      if (userFilter === 'active' && u.status !== 'active') return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (userFilter === 'pending_review' && u.verificationStatus !== 'pending_review') return false;
      if (!q) return true;
      return (
        (u.companyName || '').toLowerCase().includes(q) ||
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [usersList, userFilter, userSearch]);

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

  // Suspend or Activate user immediately + clear backend auth cache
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

  // Approve user: verifies workspace AND ensures status is active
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

  const handleRemoveUser = async (target: UserProfile) => {
    setBusyUserUid(target.uid);
    try {
      await deleteDoc(doc(db, 'users', target.uid));
      await apiClearUserAuthCache(target.uid).catch(() => undefined);
      setUsersList((prev) => prev.filter((u) => u.uid !== target.uid));
      setConfirmRemoveUid(null);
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

  const handleAdminPurgeJob = async (job: JobPost) => {
    try {
      let deletedApps = 0;
      let deletedInterviews = 0;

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

      await updateDoc(doc(db, 'jobs', job.id), {
        status: 'purged',
        updatedAt: serverTimestamp(),
      });

      const histSnap = await getDocs(
        query(collection(db, 'hiring_histories'), where('jobId', '==', job.id), limit(25))
      );
      for (const hDoc of histSnap.docs) {
        if (hDoc.data()?.retentionStatus !== 'purged') {
          await updateDoc(hDoc.ref, {
            retentionStatus: 'purged',
            purgedAt: serverTimestamp(),
          });
        }
      }

      setNotice({
        type: 'info',
        text: `Purged ${deletedApps} CV(s) and ${deletedInterviews} interview(s) for "${job.title}".`,
      });
      await loadAllAdminData();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Purge failed.' });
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
            Reserved for the verified platform owner account.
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

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900">
      <header className="sticky top-0 z-20 h-14 bg-white/90 backdrop-blur-md border-b border-black/[0.06] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 text-[13px] min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="inline-flex items-center gap-1.5 font-medium text-neutral-500 hover:text-neutral-950 transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Workspace</span>
          </button>
          <span className="text-neutral-300">/</span>
          <h1 className="font-display font-semibold text-neutral-950 truncate">
            Super Admin
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadAllAdminData()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:text-neutral-950 bg-white border border-black/[0.08] rounded-lg hover:bg-neutral-50 transition-colors whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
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
            {/* Compact KPI Strip */}
            <div className="bg-white border border-black/[0.07] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-black/[0.06]">
              <div className="p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Users / Companies</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {usersList.length}
                </p>
              </div>
              <div className="p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">API Keys Ready</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
                  {agentStatus?.keyRotation.activeSlots || 0} / {agentStatus?.keyRotation.totalConfiguredSlots || 0}
                </p>
              </div>
              <div className="p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Active Agents</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {(agentStatus?.agentConfigs || []).filter((a) => a.enabled).length} / {(agentStatus?.agentConfigs || []).length}
                </p>
              </div>
              <div className="p-4 sm:p-5">
                <p className="text-xs font-medium text-neutral-500">Jobs / Archived</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-neutral-950 tabular-nums">
                  {allJobs.length} / {allHistories.length}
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
                  ['platform', 'Jobs & Policies'],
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
                      placeholder="Search company, name, or email..."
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
                    const isSuspended = u.status === 'suspended';
                    const needsApproval = vStatus === 'pending_review' || isSuspended;
                    const rowBusy = busyUserUid === u.uid;
                    const confirmingDelete = confirmRemoveUid === u.uid;

                    return (
                      <div
                        key={u.uid}
                        className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium text-neutral-950 text-[13px] truncate">
                              {u.companyName || 'Unnamed Company'}
                            </p>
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
                          </div>
                          <p className="text-neutral-500 truncate">
                            {u.displayName}
                            {u.recruiterRole ? ` · ${u.recruiterRole}` : ''} · {u.email}
                          </p>
                          {(u.country || u.industry || safeWebsite) && (
                            <div className="flex flex-wrap items-center gap-x-2.5 text-[11px] text-neutral-400">
                              {u.country && <span>{u.country}</span>}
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
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {isSelf ? (
                            <span className="text-[11px] font-mono text-neutral-400">Owner Account</span>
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
                            <div className="font-medium truncate">{p.id === 'openai_compatible' ? 'OpenAI' : p.label.split(' ')[0]}</div>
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
                              <div className="text-[10px] text-neutral-400 uppercase">{slot.provider}</div>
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
            )}

            {/* TAB 3: AI AGENTS MODIFICATION */}
            {activeTab === 'agents' && (
              <div className="bg-white border border-black/[0.07] rounded-xl overflow-hidden divide-y divide-black/[0.06]">
                {(agentStatus?.agentConfigs || []).map((agent) => {
                  const isEditing = editingAgentId === agent.id && agentDraft !== null;
                  const busy = savingAgentId === agent.id;
                  const activeEditProvider =
                    (agentDraft?.providerOverride || agentStatus?.keyRotation.provider || 'groq') as AIProvider;
                  const presetList =
                    agentStatus?.keyRotation.providers.find((p) => p.id === activeEditProvider)
                      ?.presetModels || [];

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
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0 text-xs">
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

            {/* TAB 4: JOBS & POLICIES */}
            {activeTab === 'platform' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 bg-white border border-black/[0.07] rounded-xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-black/[0.06] flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold text-neutral-950">
                      Platform Jobs
                    </h2>
                    <span className="font-mono text-xs text-neutral-400 tabular-nums">
                      {allJobs.length}
                    </span>
                  </div>
                  <div className="divide-y divide-black/[0.05] text-xs">
                    {allJobs.slice(0, 25).map((job) => (
                      <div
                        key={job.id}
                        className="group px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-neutral-950 text-[13px] truncate">{job.title}</p>
                          <p className="text-neutral-500 truncate mt-0.5">
                            {job.companyName} · {job.status}
                          </p>
                        </div>
                        {job.status !== 'purged' && (
                          <button
                            type="button"
                            onClick={() => void handleAdminPurgeJob(job)}
                            className="inline-flex items-center gap-1 font-medium text-neutral-400 group-hover:text-red-600 transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Force Purge</span>
                          </button>
                        )}
                      </div>
                    ))}
                    {allJobs.length === 0 && (
                      <p className="p-8 text-neutral-500 text-center">No jobs published yet.</p>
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
    </div>
  );
};
