import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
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
  RefreshCw,
  ShieldCheck,
  Server,
  Users,
  Briefcase,
  Clock,
  Loader2,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  apiGetAdminAgentStatus,
  apiTestRotationPing,
  apiUpdateRotationStrategy,
  type AdminAgentStatusResponse,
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

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({ user, onNavigate }) => {
  const [agentStatus, setAgentStatus] = useState<AdminAgentStatusResponse | null>(null);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [allJobs, setAllJobs] = useState<JobPost[]>([]);
  const [allHistories, setAllHistories] = useState<HiringHistoryRecord[]>([]);
  const [settings, setSettings] = useState<{
    retentionHours: number;
    maxAppsPerJob: number;
    rotationStrategy: 'round_robin' | 'least_used' | 'failover';
    allowPublicSignups: boolean;
  }>({
    retentionHours: 24,
    maxAppsPerJob: 100,
    rotationStrategy: 'round_robin',
    allowPublicSignups: true,
  });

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
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'jobs'), limit(100))),
        getDocs(query(collection(db, 'hiring_histories'), limit(100))),
        getDoc(doc(db, 'system_settings', 'global')),
      ]);

      setAgentStatus(statusData);
      setUsersList(usersSnap.docs.map((d) => d.data() as UserProfile));
      setAllJobs(
        jobsSnap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
          .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
      );
      setAllHistories(
        histSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HiringHistoryRecord, 'id'>) }))
      );

      if (settingsSnap.exists()) {
        const s = settingsSnap.data() as SystemSettings;
        setSettings({
          retentionHours: s.retentionHours,
          maxAppsPerJob: s.maxAppsPerJob,
          rotationStrategy: s.rotationStrategy,
          allowPublicSignups: s.allowPublicSignups,
        });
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

  const handleChangeStrategy = async (strategy: 'round_robin' | 'least_used' | 'failover') => {
    try {
      const res = await apiUpdateRotationStrategy({ strategy });
      setAgentStatus((prev) => (prev ? { ...prev, keyRotation: res.keyRotation } : prev));
      setSettings((prev) => ({ ...prev, rotationStrategy: strategy }));
      setNotice({ type: 'info', text: `API rotation strategy switched to ${strategy.replace('_', ' ')}.` });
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
      setNotice({ type: 'info', text: 'All API key cooldown timers cleared.' });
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
        `OK (${res.latencyMs}ms) via ${res.usedSlotId} [${res.usedEnvVar}] → "${res.reply}"`
      );
    } catch (err) {
      setPingResult(err instanceof Error ? err.message : 'Rotation ping failed.');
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
        updatedAt: serverTimestamp(),
      });
      await apiUpdateRotationStrategy({ strategy: settings.rotationStrategy });
      setNotice({ type: 'info', text: 'Global HireMe platform settings saved.' });
    } catch (err) {
      console.error('Failed to save settings:', err);
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to save platform settings.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleUserStatus = async (target: UserProfile) => {
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setUsersList((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, status: nextStatus } : u))
      );
      setNotice({ type: 'info', text: `${target.companyName} marked as ${nextStatus}.` });
    } catch (err) {
      console.error('Failed to update user status:', err);
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Unable to update company status.' });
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
        text: `Super Admin purged ${deletedApps} CV(s) and ${deletedInterviews} mock interview(s) for "${job.title}".`,
      });
      await loadAllAdminData();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Admin purge failed.' });
    }
  };

  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 text-center">
          <h1 className="font-display text-xl font-bold text-slate-950">Super Admin Restricted</h1>
          <p className="mt-2 text-sm text-slate-600">
            This control panel is reserved strictly for the verified platform owner account.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="mt-6 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-950 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Dashboard</span>
          </button>
          <span className="text-slate-300">/</span>
          <h1 className="font-display text-base font-bold text-slate-950 whitespace-nowrap">
            HireMe Super Admin
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadAllAdminData()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 whitespace-nowrap"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {notice && (
          <div
            className={`rounded-lg border px-4 py-3 flex items-center justify-between gap-4 text-sm ${
              notice.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-blue-50 border-blue-200 text-blue-900'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-700 mx-auto mb-3" />
            <p className="text-sm text-slate-600">Loading platform governance & Python agent diagnostics...</p>
          </div>
        ) : (
          <>
            {/* Platform KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Registered Companies</span>
                  <Users className="w-4 h-4" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                  {usersList.length}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Total Jobs</span>
                  <Briefcase className="w-4 h-4" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                  {allJobs.length}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">API Key Pool Slots</span>
                  <Server className="w-4 h-4" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                  {agentStatus?.keyRotation.activeSlots || 0} / {agentStatus?.keyRotation.totalConfiguredSlots || 0}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-center justify-between text-slate-500">
                  <span className="text-xs font-medium">Archived Hiring Cycles</span>
                  <Clock className="w-4 h-4" />
                </div>
                <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
                  {allHistories.length}
                </p>
              </div>
            </div>

            {/* Free AI API Key Rotation & Python Agents Console */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div>
                    <h2 className="font-display text-base font-bold text-slate-950">
                      Free AI API Key Rotation Pool (Server-Side)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Keys stay strictly in server environment variables (GEMINI_API_KEY, GEMINI_API_KEY_2..5). Automatic 429 cooldown failover enabled.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pinging}
                    onClick={() => void handleTestRotation()}
                    className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {pinging ? 'Testing...' : 'Test Rotation Ping'}
                  </button>
                </div>

                {pingResult && (
                  <p className="text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800">
                    {pingResult}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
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
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                          agentStatus?.keyRotation.strategy === mode
                            ? 'bg-white text-slate-950 shadow-xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleResetCooldowns()}
                    className="text-xs font-semibold text-slate-700 hover:text-slate-950 underline"
                  >
                    Reset Cooldowns
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2.5 pr-3">Slot</th>
                        <th className="py-2.5 px-3">Server Env Variable</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Requests / Errors</th>
                        <th className="py-2.5 pl-3 text-right">Control</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(agentStatus?.keyRotation.slots || []).map((slot) => (
                        <tr key={slot.slotId}>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                            {slot.slotId}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700">{slot.envVarName}</td>
                          <td className="py-2.5 px-3 font-semibold">
                            <span
                              className={
                                slot.status === 'active'
                                  ? 'text-emerald-700'
                                  : slot.status === 'cooldown'
                                    ? 'text-amber-700'
                                    : 'text-slate-400'
                              }
                            >
                              {slot.status === 'cooldown'
                                ? `Cooldown (${slot.cooldownRemainingSec}s)`
                                : slot.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {slot.requestsHandled} / {slot.errorCount}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleToggleSlot(slot.slotId, slot.status !== 'disabled')}
                              className="font-semibold text-blue-700 hover:underline"
                            >
                              {slot.status === 'disabled' ? 'Enable' : 'Disable'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs text-slate-500">
                  Tip: Add GEMINI_API_KEY_2 through GEMINI_API_KEY_5 in AI Studio Settings &gt; Secrets to expand free-tier rotation capacity automatically.
                </p>
              </div>

              {/* Python 3.11 Backend Agents Health + Platform Settings */}
              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-slate-950">
                      Python Backend Agents
                    </h2>
                    <span className="font-mono text-xs text-emerald-700 font-semibold">
                      {agentStatus?.pythonRuntime || 'Python 3.11'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 text-xs">
                    {(agentStatus?.agents || []).map((name) => {
                      const stats = agentStatus?.agentTelemetry?.[name];
                      return (
                        <div key={name} className="py-2.5 flex items-center justify-between gap-4">
                          <span className="font-mono text-slate-900">{name}.py</span>
                          <span className="font-mono text-slate-600 tabular-nums">
                            {stats?.calls || 0} runs
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <form
                  onSubmit={handleSaveGlobalSettings}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-700" />
                    <h2 className="font-display text-base font-bold text-slate-950">
                      Retention & Free-Tier Policies
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Auto-Purge Window (Hours)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={168}
                        value={settings.retentionHours}
                        onChange={(e) =>
                          setSettings({ ...settings, retentionHours: Number(e.target.value) || 24 })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Max CVs per Free Job
                      </label>
                      <input
                        type="number"
                        min={5}
                        max={500}
                        value={settings.maxAppsPerJob}
                        onChange={(e) =>
                          setSettings({ ...settings, maxAppsPerJob: Number(e.target.value) || 100 })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.allowPublicSignups}
                      onChange={(e) =>
                        setSettings({ ...settings, allowPublicSignups: e.target.checked })
                      }
                      className="rounded border-slate-300"
                    />
                    <span>Allow new companies to onboard with Google Sign-In</span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="w-full py-2 px-4 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
                  >
                    {savingSettings ? 'Saving...' : 'Save Platform Policies'}
                  </button>
                </form>
              </div>
            </div>

            {/* Companies & Global Jobs Governance */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="font-display text-base font-bold text-slate-950">
                    Companies Directory
                  </h2>
                </div>
                <div className="divide-y divide-slate-200 text-xs">
                  {usersList.map((u) => (
                    <div key={u.uid} className="px-6 py-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 text-sm truncate">{u.companyName}</p>
                        <p className="text-slate-500 truncate">
                          {u.displayName} · {u.email}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleUserStatus(u)}
                        className={`font-semibold whitespace-nowrap shrink-0 ${
                          u.status === 'active' ? 'text-emerald-700 hover:underline' : 'text-red-700 hover:underline'
                        }`}
                      >
                        {u.status === 'active' ? 'Active (Suspend)' : 'Suspended (Activate)'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="font-display text-base font-bold text-slate-950">
                    All Platform Jobs
                  </h2>
                </div>
                <div className="divide-y divide-slate-200 text-xs">
                  {allJobs.slice(0, 12).map((job) => (
                    <div key={job.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-950 text-sm truncate">{job.title}</p>
                        <p className="text-slate-500 truncate">
                          {job.companyName} · {job.status}
                        </p>
                      </div>
                      {job.status !== 'purged' && (
                        <button
                          type="button"
                          onClick={() => void handleAdminPurgeJob(job)}
                          className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Force Purge</span>
                        </button>
                      )}
                    </div>
                  ))}
                  {allJobs.length === 0 && (
                    <p className="p-6 text-slate-500 text-center">No jobs published yet.</p>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
