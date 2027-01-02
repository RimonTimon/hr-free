import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  History,
  Lock,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  VERIFICATION_ELIGIBLE_THRESHOLD,
  VERIFICATION_REJECTION_REASONS,
  VERIFICATION_STATUS_META,
  VERIFICATION_SUSPENSION_REASONS,
  buildPublicCompanyProjectionFields,
  computeCompanyCompletion,
} from '../lib/companyProfile';
import { apiSendCompanyDecisionEmail, type CompanyDecisionEmailType } from '../lib/api';
import type {
  CompanyPrivateDoc,
  CompanyProfileDoc,
  CompanyVerificationLog,
  CompanyVerificationStatus,
} from '../types';
import { VerifiedCompanyBadge } from './VerifiedCompanyBadge';
import { RejectionReasonModal } from './RejectionReasonModal';

interface AdminCompanyVerificationTabProps {
  adminUid: string;
  adminEmail: string;
  isSuperAdmin: boolean;
  isModerator?: boolean;
}

const FILTER_OPTIONS: Array<{ key: 'all' | CompanyVerificationStatus; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'pending_review', label: 'Pending Review' },
  { key: 'eligible', label: 'Eligible' },
  { key: 'verified', label: 'Verified' },
  { key: 'changes_requested', label: 'Changes Req.' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'incomplete', label: 'Incomplete' },
];

function fmtTime(ts?: Timestamp | null): string {
  if (!ts) return '—';
  try {
    return ts.toDate().toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const AdminCompanyVerificationTab: React.FC<AdminCompanyVerificationTabProps> = ({
  adminUid,
  adminEmail,
  isSuperAdmin,
  isModerator = false,
}) => {
  const [companies, setCompanies] = useState<CompanyProfileDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<'all' | CompanyVerificationStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [docs, setDocs] = useState<CompanyPrivateDoc[]>([]);
  const [logs, setLogs] = useState<CompanyVerificationLog[]>([]);

  const [reasonInput, setReasonInput] = useState('');
  const [adminNotesInput, setAdminNotesInput] = useState('');
  const [acting, setActing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectModalError, setRejectModalError] = useState('');
  const [showSuspendModal, setShowSuspendModal] = useState(false);
  const [suspendModalError, setSuspendModalError] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'companies'), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CompanyProfileDoc)
          .sort((a, b) => {
            const order: Record<CompanyVerificationStatus, number> = {
              pending_review: 0,
              eligible: 1,
              changes_requested: 2,
              verified: 3,
              rejected: 4,
              suspended: 5,
              incomplete: 6,
            };
            const diff = (order[a.companyVerificationStatus] ?? 9) - (order[b.companyVerificationStatus] ?? 9);
            if (diff !== 0) return diff;
            return (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0);
          });
        setCompanies(list);
        setLoading(false);
      },
      () => setLoading(false)
    );
    return () => unsub();
  }, []);

  const selected = useMemo(
    () => companies.find((c) => c.companyId === selectedId) || null,
    [companies, selectedId]
  );

  useEffect(() => {
    if (!selectedId) {
      setDocs([]);
      setLogs([]);
      return;
    }
    const unsubDocs = onSnapshot(
      query(collection(db, 'companies', selectedId, 'private_docs'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setDocs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyPrivateDoc, 'id'>) })));
      },
      () => setDocs([])
    );
    const unsubLogs = onSnapshot(
      query(collection(db, 'companies', selectedId, 'verification_history'), orderBy('createdAt', 'desc'), limit(50)),
      (snap) => {
        setLogs(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CompanyVerificationLog, 'id'>) }))
        );
      },
      () => setLogs([])
    );
    return () => {
      unsubDocs();
      unsubLogs();
    };
  }, [selectedId]);

  useEffect(() => {
    setAdminNotesInput(selected?.adminNotes || '');
    setReasonInput('');
    setFeedback(null);
  }, [selectedId, selected?.adminNotes]);

  const enriched = useMemo(
    () =>
      companies.map((c) => ({
        doc: c,
        // Always recalculate live from raw fields — never trust stored profileCompletion
        liveCompletion: computeCompanyCompletion(c),
      })),
    [companies]
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: enriched.length };
    for (const item of enriched) {
      const s = item.doc.companyVerificationStatus;
      map[s] = (map[s] || 0) + 1;
    }
    return map;
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enriched.filter(({ doc: c }) => {
      if (filterStatus !== 'all' && c.companyVerificationStatus !== filterStatus) return false;
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        (c.officialEmail || '').toLowerCase().includes(q) ||
        (c.industry || '').toLowerCase().includes(q) ||
        (c.city || '').toLowerCase().includes(q) ||
        (c.country || '').toLowerCase().includes(q)
      );
    });
  }, [enriched, filterStatus, searchQuery]);

  const notifyCompanyDecisionEmail = async (
    company: CompanyProfileDoc,
    decision: CompanyDecisionEmailType,
    reason?: string,
    trustGrantType?: 'profile_100' | 'profile_95' | 'admin_trust',
    usePublicPageUrl = false
  ): Promise<string> => {
    const email = (company.officialEmail || '').trim();
    if (!email) {
      return ' Email skipped (no official company email provided).';
    }
    try {
      const mailRes = await apiSendCompanyDecisionEmail({
        decision,
        recipientEmail: email,
        companyName: company.companyName || 'Your Company',
        contactName: company.contactPersonName || '',
        reason: reason || undefined,
        trustGrantType,
        dashboardUrl: usePublicPageUrl
          ? `${window.location.origin}/company/${encodeURIComponent(company.companyId)}`
          : `${window.location.origin}/dashboard`,
      });
      if (mailRes.emailSent) return ` Email sent to ${email}.`;
      if (mailRes.smtpConfigured) return ` Email failed: ${mailRes.error || 'unknown error'}.`;
      return ' Email not sent (mail not configured).';
    } catch (err) {
      return ` Email failed: ${err instanceof Error ? err.message : 'delivery error'}.`;
    }
  };

  const resolveTrustSourceLabel = (source?: CompanyProfileDoc['trustedBadgeSource']): string => {
    if (source === 'profile_100') return '100% Complete Profile';
    if (source === 'profile_95') return '95%+ Eligible Profile';
    if (source === 'admin_trust') return 'Admin Trust Override';
    return '';
  };

  const performVerificationAction = async (
    action: CompanyVerificationLog['action'],
    nextStatus: CompanyVerificationStatus,
    requireReason: boolean,
    explicitTrustSource?: 'profile_100' | 'profile_95' | 'admin_trust',
    explicitReason?: string
  ): Promise<string | null> => {
    if (!selected || !isSuperAdmin) return 'Only Super Admins can perform this action.';
    const reason = (explicitReason !== undefined ? explicitReason : reasonInput).trim().slice(0, 600);
    if (requireReason && reason.length < 4) {
      const msg = 'Please enter a valid reason before continuing.';
      setFeedback({ type: 'err', text: msg });
      return msg;
    }

    const live = computeCompanyCompletion(selected);
    const derivedTrustSource: 'profile_100' | 'profile_95' | 'admin_trust' =
      explicitTrustSource ||
      (live.overallPercentage >= 100
        ? 'profile_100'
        : live.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
          ? 'profile_95'
          : 'admin_trust');

    setActing(true);
    setFeedback(null);
    try {
      const companyRef = doc(db, 'companies', selected.companyId);
      const pubRef = doc(db, 'public_companies', selected.companyId);
      const isNowVerified = nextStatus === 'verified';
      const storedTrustSource = isNowVerified ? derivedTrustSource : '';

      await updateDoc(companyRef, {
        companyVerificationStatus: nextStatus,
        trustedBadgeSource: storedTrustSource,
        profileCompletion: live.overallPercentage,
        requiredComplete: live.requiredComplete,
        verificationReason: reason,
        adminNotes: adminNotesInput.trim().slice(0, 1000),
        verifiedAt: isNowVerified ? serverTimestamp() : null,
        verifiedByUid: isNowVerified ? adminUid : '',
        verifiedByEmail: isNowVerified ? adminEmail.toLowerCase() : '',
        updatedAt: serverTimestamp(),
      });

      const pubSnap = await getDoc(pubRef);
      const pubFields = buildPublicCompanyProjectionFields(
        selected.companyId,
        selected,
        live.overallPercentage
      );
      if (!pubSnap.exists()) {
        await setDoc(pubRef, {
          ...pubFields,
          verificationBadgeStatus: isNowVerified ? 'verified' : 'none',
          trustedBadgeSource: storedTrustSource,
          verifiedAt: isNowVerified ? serverTimestamp() : null,
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(pubRef, {
          ...pubFields,
          verificationBadgeStatus: isNowVerified ? 'verified' : 'none',
          trustedBadgeSource: storedTrustSource,
          verifiedAt: isNowVerified ? serverTimestamp() : null,
          updatedAt: serverTimestamp(),
        });
      }

      const defaultLogReason = isNowVerified
        ? `Trusted / Verified badge enabled (${resolveTrustSourceLabel(derivedTrustSource)}) by Super Admin.`
        : `Status updated to ${VERIFICATION_STATUS_META[nextStatus].label} by Super Admin.`;

      await addDoc(collection(db, 'companies', selected.companyId, 'verification_history'), {
        companyId: selected.companyId,
        action,
        previousStatus: selected.companyVerificationStatus,
        nextStatus,
        actorUid: adminUid,
        actorEmail: adminEmail.toLowerCase(),
        actorRole: 'super_admin',
        reason: reason || defaultLogReason,
        createdAt: serverTimestamp(),
      });

      const decisionEmailMap: Partial<Record<CompanyVerificationLog['action'], CompanyDecisionEmailType>> = {
        verified: 'verification_approved',
        changes_requested: 'verification_changes_requested',
        rejected: 'verification_rejected',
        suspended: 'verification_suspended',
        revoked: 'verification_revoked',
      };
      const emailDecision = decisionEmailMap[action];
      let emailNote = '';
      if (emailDecision) {
        emailNote = await notifyCompanyDecisionEmail(
          selected,
          emailDecision,
          reason || undefined,
          isNowVerified ? derivedTrustSource : undefined,
          isNowVerified
        );
      }

      setReasonInput('');
      setFeedback({
        type: 'ok',
        text: isNowVerified
          ? `${selected.companyName} verified (${resolveTrustSourceLabel(derivedTrustSource)}).${emailNote}`
          : `${selected.companyName} updated to ${VERIFICATION_STATUS_META[nextStatus].label}.${emailNote}`,
      });
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update verification status.';
      setFeedback({
        type: 'err',
        text: msg,
      });
      return msg;
    } finally {
      setActing(false);
    }
  };

  const saveInternalNoteOnly = async () => {
    if (!selected || (!isSuperAdmin && !isModerator)) return;
    setActing(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'companies', selected.companyId), {
        adminNotes: adminNotesInput.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      setFeedback({ type: 'ok', text: 'Internal staff review note saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save internal note.',
      });
    } finally {
      setActing(false);
    }
  };

  const performModeratorRequestChanges = async () => {
    if (!selected || !isModerator) return;
    const reason = reasonInput.trim().slice(0, 600);
    if (reason.length < 4) {
      setFeedback({ type: 'err', text: 'Enter a clear reason describing what changes the company must make.' });
      return;
    }
    setActing(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'companies', selected.companyId), {
        companyVerificationStatus: 'changes_requested',
        verificationReason: reason,
        adminNotes: adminNotesInput.trim().slice(0, 1000),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, 'companies', selected.companyId, 'verification_history'), {
        companyId: selected.companyId,
        action: 'changes_requested',
        previousStatus: selected.companyVerificationStatus,
        nextStatus: 'changes_requested',
        actorUid: adminUid,
        actorEmail: adminEmail.toLowerCase(),
        actorRole: 'moderator',
        reason,
        createdAt: serverTimestamp(),
      });
      const emailNote = await notifyCompanyDecisionEmail(
        selected,
        'verification_changes_requested',
        reason,
        undefined,
        false
      );
      setReasonInput('');
      setFeedback({
        type: 'ok',
        text: `Returned submission to the company with requested changes.${emailNote}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to request changes.',
      });
    } finally {
      setActing(false);
    }
  };

  const selectedLive = selected ? computeCompanyCompletion(selected) : null;

  return (
    <div className="space-y-6">
      {/* Search & Status Filter Toolbar */}
      <div className="bg-white border border-zinc-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, email, industry, or city..."
              className="saas-input pl-9 h-9 text-[13px]"
            />
          </div>
          <p className="text-xs text-zinc-500 tabular-nums shrink-0">
            Showing <span className="font-semibold text-zinc-900">{filtered.length}</span> of{' '}
            {enriched.length} profiles
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-zinc-100 rounded-lg w-fit max-w-full">
          {FILTER_OPTIONS.map((opt) => {
            const active = filterStatus === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilterStatus(opt.key)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-zinc-950 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {opt.label}{' '}
                <span className={`tabular-nums ${active ? 'text-zinc-500' : 'text-zinc-400'}`}>
                  {counts[opt.key] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Queue List */}
        <div className="xl:col-span-5 bg-white border border-zinc-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-zinc-100 flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-zinc-950">Review Queue</h3>
            <span className="text-xs text-zinc-500 tabular-nums">{filtered.length}</span>
          </div>
          <div className="divide-y divide-zinc-100 max-h-[640px] overflow-y-auto">
            {loading ? (
              <div className="p-8 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2 animate-pulse">
                    <div className="h-4 bg-zinc-100 rounded w-2/3" />
                    <div className="h-3 bg-zinc-100 rounded w-1/2" />
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-10 text-center space-y-1">
                <p className="text-sm font-medium text-zinc-900">No matching profiles</p>
                <p className="text-xs text-zinc-500">
                  Adjust the search query or status filter to view company profiles.
                </p>
              </div>
            ) : (
              filtered.map(({ doc: c, liveCompletion }) => {
                const meta = VERIFICATION_STATUS_META[c.companyVerificationStatus];
                const isSelected = c.companyId === selectedId;
                return (
                  <button
                    key={c.companyId}
                    type="button"
                    onClick={() => setSelectedId(c.companyId)}
                    className={`w-full text-left px-5 py-4 transition-colors cursor-pointer ${
                      isSelected ? 'bg-zinc-50' : 'hover:bg-zinc-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-sm font-semibold truncate ${isSelected ? 'text-zinc-950' : 'text-zinc-900'}`}>
                            {c.companyName}
                          </span>
                          {c.companyVerificationStatus === 'verified' && <VerifiedCompanyBadge showLabel={false} />}
                        </div>
                        <p className="text-xs text-zinc-500 truncate mt-0.5">
                          {[c.industry, c.city, c.country].filter(Boolean).join(' · ') || 'No industry or location added'}
                        </p>
                      </div>
                      <span className="text-xs font-semibold tabular-nums text-zinc-900 shrink-0 mt-0.5">
                        {liveCompletion.overallPercentage}%
                      </span>
                    </div>

                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          liveCompletion.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                            ? 'bg-emerald-600'
                            : 'bg-zinc-400'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, liveCompletion.overallPercentage))}%` }}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2 text-xs text-zinc-500">
                      <span className="font-medium text-zinc-700">
                        {meta.label}
                      </span>
                      <span>
                        {liveCompletion.requiredComplete
                          ? 'Required complete'
                          : `${liveCompletion.missingRequired.length} required missing`}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Detail Review Pane */}
        <div className="xl:col-span-7 bg-white border border-zinc-200 rounded-xl p-5 sm:p-6">
          {!selected || !selectedLive ? (
            <div className="py-16 text-center max-w-sm mx-auto space-y-2">
              <ShieldCheck className="w-8 h-8 text-zinc-300 mx-auto" />
              <p className="text-sm font-semibold text-zinc-900">Select a company to review</p>
              <p className="text-[13px] text-zinc-500 leading-relaxed">
                Choose a profile from the review queue to inspect business details, submitted documents, completion score, and verification actions.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-100 pb-5">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-lg font-semibold text-zinc-950 tracking-tight">
                      {selected.companyName}
                    </h3>
                    {selected.companyVerificationStatus === 'verified' && <VerifiedCompanyBadge size="md" />}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-600">
                    <span className="font-medium text-zinc-900">
                      {VERIFICATION_STATUS_META[selected.companyVerificationStatus].label}
                    </span>
                    <span aria-hidden="true" className="text-zinc-300">·</span>
                    <span className="tabular-nums">
                      {selectedLive.overallPercentage}% complete
                    </span>
                    <span aria-hidden="true" className="text-zinc-300">·</span>
                    <span>
                      {selectedLive.requiredComplete ? 'Required fields complete' : `${selectedLive.missingRequired.length} required missing`}
                    </span>
                    {selected.companyVerificationStatus === 'verified' && selected.trustedBadgeSource && (
                      <>
                        <span aria-hidden="true" className="text-zinc-300">·</span>
                        <span className="font-medium text-emerald-700">
                          {resolveTrustSourceLabel(selected.trustedBadgeSource)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <a
                  href={`/company/${encodeURIComponent(selected.companyId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
                >
                  <span>Public Page</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Completion Bar & Badge Status */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-700">Profile Completion (live calculated)</span>
                  <span className="font-semibold text-zinc-950 tabular-nums">{selectedLive.overallPercentage}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      selectedLive.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                        ? 'bg-emerald-600'
                        : 'bg-zinc-900'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, selectedLive.overallPercentage))}%` }}
                  />
                </div>
              </div>

              {isSuperAdmin && (
                <div
                  className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    selected.companyVerificationStatus === 'verified'
                      ? 'border-emerald-200 bg-emerald-50/60'
                      : 'border-zinc-200 bg-zinc-50/80'
                  }`}
                >
                  <div className="space-y-1">
                    <p className="text-[13px] font-semibold text-zinc-950">
                      Public Verified Badge{' '}
                      <span className={`font-normal ${selected.companyVerificationStatus === 'verified' ? 'text-emerald-700' : 'text-zinc-500'}`}>
                        · {selected.companyVerificationStatus === 'verified' ? 'Enabled' : 'Hidden'}
                      </span>
                    </p>
                    <p className="text-xs text-zinc-600 leading-relaxed">
                      {selected.companyVerificationStatus === 'verified'
                        ? `Displayed on all job posts and the public company profile${selected.trustedBadgeSource ? ` (${resolveTrustSourceLabel(selected.trustedBadgeSource)})` : ''}.`
                        : selectedLive.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                          ? `Meets the ${VERIFICATION_ELIGIBLE_THRESHOLD}% eligibility threshold. Enabling notifies the company by email.`
                          : `Below the ${VERIFICATION_ELIGIBLE_THRESHOLD}% threshold. You can still grant the badge using Admin Trust Override.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={acting}
                    onClick={() => {
                      if (selected.companyVerificationStatus === 'verified') {
                        const fallbackNext = selectedLive.eligibleForVerification ? 'eligible' : 'incomplete';
                        void performVerificationAction('revoked', fallbackNext, false);
                      } else {
                        const source: 'profile_100' | 'profile_95' | 'admin_trust' =
                          selectedLive.overallPercentage >= 100
                            ? 'profile_100'
                            : selectedLive.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                              ? 'profile_95'
                              : 'admin_trust';
                        void performVerificationAction('verified', 'verified', false, source);
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold shrink-0 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer ${
                      selected.companyVerificationStatus === 'verified'
                        ? 'border border-red-200 bg-white text-red-700 hover:bg-red-50'
                        : 'bg-emerald-700 text-white hover:bg-emerald-800'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {selected.companyVerificationStatus === 'verified'
                        ? 'Disable Badge'
                        : 'Grant Verified Badge'}
                    </span>
                  </button>
                </div>
              )}

              {feedback && (
                <div
                  role="status"
                  className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] ${
                    feedback.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-red-200 bg-red-50 text-red-950'
                  }`}
                >
                  {feedback.type === 'ok' ? (
                    <Check className="w-4 h-4 mt-0.5 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 mt-0.5 text-red-700 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Private & Public Profile Snapshot */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-zinc-900">Business Details</p>
                  <dl className="space-y-1.5 text-[13px]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Industry</dt>
                      <dd className="text-zinc-900 text-right truncate">{selected.industry || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Type</dt>
                      <dd className="text-zinc-900 text-right truncate">{selected.companyType || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Size</dt>
                      <dd className="text-zinc-900 text-right tabular-nums">{selected.companySize || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Founded</dt>
                      <dd className="text-zinc-900 text-right tabular-nums">{selected.foundedYear || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Website</dt>
                      <dd className="text-zinc-900 text-right truncate">{selected.website || '—'}</dd>
                    </div>
                  </dl>
                </div>

                <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-4 space-y-2.5">
                  <p className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Private Contact &amp; Registration</span>
                  </p>
                  <dl className="space-y-1.5 text-[13px]">
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Email</dt>
                      <dd className="text-zinc-900 text-right truncate">{selected.officialEmail || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Phone</dt>
                      <dd className="text-zinc-900 text-right tabular-nums">{selected.officialPhone || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Role</dt>
                      <dd className="text-zinc-900 text-right truncate">{selected.contactPersonRole || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">Reg. ID</dt>
                      <dd className="text-zinc-900 text-right font-mono text-xs">{selected.registrationNumber || '—'}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-zinc-500 shrink-0">HQ</dt>
                      <dd className="text-zinc-900 text-right truncate">
                        {[selected.headquarters, selected.city, selected.country].filter(Boolean).join(', ') || '—'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {selected.description && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-semibold text-zinc-900">About Company</p>
                  {selected.tagline && (
                    <p className="text-[13px] font-medium text-zinc-800">{selected.tagline}</p>
                  )}
                  <p className="text-[13px] text-zinc-600 leading-relaxed whitespace-pre-line">
                    {selected.description}
                  </p>
                </div>
              )}

              {(selectedLive.missingRequired.length > 0 || selectedLive.missingOptional.length > 0) && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-[13px] space-y-1.5">
                  <p className="text-xs font-semibold text-amber-950">Missing Profile Fields</p>
                  {selectedLive.missingRequired.length > 0 && (
                    <p className="text-red-900">
                      <span className="font-medium">Required:</span> {selectedLive.missingRequired.join(', ')}
                    </p>
                  )}
                  {selectedLive.missingOptional.length > 0 && (
                    <p className="text-amber-900">
                      <span className="font-medium">Optional:</span> {selectedLive.missingOptional.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {/* Private Documents */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Submitted Documents</span>
                  </p>
                  <span className="text-xs text-zinc-500 tabular-nums">{docs.length}</span>
                </div>
                {docs.length === 0 ? (
                  <p className="text-[13px] text-zinc-500">No private verification documents attached.</p>
                ) : (
                  <div className="rounded-xl border border-zinc-200 divide-y divide-zinc-100">
                    {docs.map((d) => (
                      <div key={d.id} className="p-3.5 flex items-start justify-between gap-3 text-[13px]">
                        <div className="min-w-0">
                          <p className="font-medium text-zinc-950">
                            {d.label}{' '}
                            <span className="text-xs text-zinc-500 font-normal">
                              · {d.docType.replace('_', ' ')}
                            </span>
                          </p>
                          {d.referenceNote && (
                            <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed">{d.referenceNote}</p>
                          )}
                        </div>
                        {d.documentUrl && (
                          <a
                            href={d.documentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:underline shrink-0"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Super Admin Decision / Moderator Review Panel */}
              {(isSuperAdmin || isModerator) && (
                <div className="border-t border-zinc-100 pt-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-zinc-950">Review Decision</p>
                    {!isSuperAdmin && isModerator && (
                      <span className="text-xs text-zinc-500">
                        Moderator mode (notes &amp; change requests only)
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                        Reason sent to company
                      </label>
                      <textarea
                        rows={3}
                        value={reasonInput}
                        onChange={(e) => setReasonInput(e.target.value)}
                        placeholder="Explain your decision or requested updates..."
                        className="saas-input text-[13px] leading-relaxed"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                        Internal staff note (private)
                      </label>
                      <textarea
                        rows={3}
                        value={adminNotesInput}
                        onChange={(e) => setAdminNotesInput(e.target.value)}
                        placeholder="Record internal verification findings..."
                        className="saas-input text-[13px] leading-relaxed"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => void saveInternalNoteOnly()}
                      className="saas-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap"
                    >
                      Save Note
                    </button>
                    {isSuperAdmin ? (
                      <>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void performVerificationAction('changes_requested', 'changes_requested', true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Request Changes</span>
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => {
                            setRejectModalError('');
                            setShowRejectModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => {
                            setSuspendModalError('');
                            setShowSuspendModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Suspend</span>
                        </button>
                        {selected.companyVerificationStatus === 'verified' && (
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => void performVerificationAction('revoked', 'changes_requested', true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            Revoke Badge
                          </button>
                        )}
                      </>
                    ) : (
                      selected.companyVerificationStatus === 'pending_review' && (
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void performModeratorRequestChanges()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Request Changes</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Immutable History Log */}
              <div className="border-t border-zinc-100 pt-5 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Verification History</span>
                  </p>
                  <span className="text-xs text-zinc-500 tabular-nums">{logs.length}</span>
                </div>
                {logs.length === 0 ? (
                  <p className="text-[13px] text-zinc-500">No verification actions recorded yet.</p>
                ) : (
                  <div className="rounded-xl border border-zinc-200 divide-y divide-zinc-100 max-h-64 overflow-y-auto">
                    {logs.map((l) => (
                      <div key={l.id} className="p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-950 capitalize">
                            {l.action.replace('_', ' ')}
                          </span>
                          <span className="text-xs text-zinc-500 tabular-nums">{fmtTime(l.createdAt)}</span>
                        </div>
                        <p className="text-[13px] text-zinc-700 leading-relaxed">{l.reason}</p>
                        <p className="text-xs text-zinc-500">
                          {l.previousStatus} → {l.nextStatus} · {l.actorEmail} ({l.actorRole.replace('_', ' ')})
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <RejectionReasonModal
        open={Boolean(showRejectModal && selected)}
        title="Reject Verification Request"
        companyName={selected?.companyName || ''}
        recipientEmail={selected?.officialEmail || ''}
        description={`Select rejection reason(s). The badge stays hidden and an email will be sent to ${selected?.officialEmail || 'the official company email'}.`}
        presets={VERIFICATION_REJECTION_REASONS}
        initialReason={reasonInput}
        submitting={acting}
        error={rejectModalError}
        onClose={() => {
          setShowRejectModal(false);
          setRejectModalError('');
        }}
        onConfirm={(reason) => {
          void (async () => {
            setRejectModalError('');
            const errMsg = await performVerificationAction('rejected', 'rejected', true, undefined, reason);
            if (!errMsg) {
              setShowRejectModal(false);
            } else {
              setRejectModalError(errMsg);
            }
          })();
        }}
      />

      <RejectionReasonModal
        open={Boolean(showSuspendModal && selected)}
        tone="warning"
        title="Suspend Verification Badge"
        companyName={selected?.companyName || ''}
        recipientEmail={selected?.officialEmail || ''}
        description={`Select suspension reason(s). The badge will be hidden and an email sent to ${selected?.officialEmail || 'the official company email'}.`}
        presets={VERIFICATION_SUSPENSION_REASONS}
        initialReason={reasonInput}
        pickerLabel="Choose suspension reason(s)"
        previewLabel="Will be included in the suspension email"
        submitLabel="Suspend & Send Email"
        busyLabel="Suspending & Sending..."
        submitting={acting}
        error={suspendModalError}
        onClose={() => {
          setShowSuspendModal(false);
          setSuspendModalError('');
        }}
        onConfirm={(reason) => {
          void (async () => {
            setSuspendModalError('');
            const errMsg = await performVerificationAction('suspended', 'suspended', true, undefined, reason);
            if (!errMsg) {
              setShowSuspendModal(false);
            } else {
              setSuspendModalError(errMsg);
            }
          })();
        }}
      />
    </div>
  );
};
