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
      return ' Email not sent (configure mail transport in API Keys & Mail).';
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
  ): Promise<boolean> => {
    if (!selected || !isSuperAdmin) return false;
    const reason = (explicitReason !== undefined ? explicitReason : reasonInput).trim().slice(0, 600);
    if (requireReason && reason.length < 4) {
      setFeedback({ type: 'err', text: 'Please enter a brief administrator reason before completing this action.' });
      return false;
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
          ? `${selected.companyName} is now Trusted / Verified (${resolveTrustSourceLabel(derivedTrustSource)}). Public badge is live across all job postings.${emailNote}`
          : `Updated ${selected.companyName} to ${VERIFICATION_STATUS_META[nextStatus].label}. Public badge is hidden.${emailNote}`,
      });
      return true;
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update verification status.',
      });
      return false;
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
    <div className="space-y-4">
      <div className="border border-zinc-200 bg-white rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-zinc-950">Company Verification Review</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Completion percentages are recalculated live from company fields. Only Super Admins can approve, reject, suspend, or revoke the public Verified badge.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company, email, city..."
              className="w-full border border-zinc-200 rounded-lg pl-8 pr-3 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filterStatus === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setFilterStatus(opt.key)}
                className={`px-2.5 py-1 text-[11px] font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {opt.label} ({counts[opt.key] || 0})
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Queue List */}
        <div className="lg:col-span-5 border border-zinc-200 bg-white rounded-2xl overflow-hidden divide-y divide-zinc-100">
          {loading ? (
            <div className="p-8 text-center text-xs text-zinc-500">Loading company profiles...</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-zinc-500">
              No company profiles match this filter.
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
                  className={`w-full text-left p-4 transition-colors cursor-pointer ${
                    isSelected ? 'bg-zinc-100' : 'hover:bg-zinc-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-zinc-950 truncate">
                          {c.companyName}
                        </span>
                        {c.companyVerificationStatus === 'verified' && <VerifiedCompanyBadge showLabel={false} />}
                      </div>
                      <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {[c.industry, c.city, c.country].filter(Boolean).join(' · ') || 'No industry/location'}
                      </p>
                    </div>
                    <span className="text-xs font-semibold tabular-nums text-zinc-900 shrink-0">
                      {liveCompletion.overallPercentage}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className={`inline-flex border px-1.5 py-0.5 text-[10px] font-medium ${meta.toneClass}`}>
                      {meta.label}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {liveCompletion.requiredComplete ? 'Required complete' : `${liveCompletion.missingRequired.length} req. missing`}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Detail Review Pane */}
        <div className="lg:col-span-7 border border-zinc-200 bg-white rounded-2xl p-5 sm:p-6">
          {!selected || !selectedLive ? (
            <div className="py-12 text-center text-xs text-zinc-500">
              Select a company profile on the left to review business details, private documents, and verification actions.
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-semibold text-zinc-950">{selected.companyName}</h3>
                    {selected.companyVerificationStatus === 'verified' && <VerifiedCompanyBadge size="md" />}
                    <span className={`border px-2 py-0.5 text-[11px] font-medium ${VERIFICATION_STATUS_META[selected.companyVerificationStatus].toneClass}`}>
                      {VERIFICATION_STATUS_META[selected.companyVerificationStatus].label}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Live completion: <span className="font-semibold text-zinc-900 tabular-nums">{selectedLive.overallPercentage}%</span>
                    {' '}· Required complete: <span className="font-medium">{selectedLive.requiredComplete ? 'Yes' : 'No'}</span>
                    {selected.companyVerificationStatus === 'verified' && selected.trustedBadgeSource && (
                      <>
                        {' '}· Badge source:{' '}
                        <span className="font-semibold text-emerald-800">
                          {resolveTrustSourceLabel(selected.trustedBadgeSource)}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                <a
                  href={`/company/${encodeURIComponent(selected.companyId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                >
                  Public Page <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {isSuperAdmin && (
                <div
                  className={`border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    selected.companyVerificationStatus === 'verified'
                      ? 'border-emerald-200 bg-emerald-50/70'
                      : 'border-zinc-200 bg-zinc-50'
                  }`}
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-950">Trusted Badge Control</span>
                      <span className="text-[11px] font-medium text-zinc-700">
                        {selectedLive.overallPercentage >= 100
                          ? '100% Complete — Eligible'
                          : selectedLive.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                            ? `${selectedLive.overallPercentage}% Complete (95%+ Eligible)`
                            : `${selectedLive.overallPercentage}% Complete — Admin Trust Override`}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-600">
                      {selected.companyVerificationStatus === 'verified'
                        ? `Badge is currently ON${selected.trustedBadgeSource ? ` via ${resolveTrustSourceLabel(selected.trustedBadgeSource)}` : ''}. Shown on all job posts and public career pages.`
                        : selectedLive.overallPercentage >= VERIFICATION_ELIGIBLE_THRESHOLD
                          ? 'Profile meets the 95%+ threshold. Toggle ON to grant the Trusted / Verified badge and notify the company.'
                          : 'Below 95% completion. Super Admins can still toggle ON the badge via Admin Trust Override.'}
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
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium shrink-0 disabled:opacity-50 transition-colors cursor-pointer ${
                      selected.companyVerificationStatus === 'verified'
                        ? 'border border-red-300 bg-white text-red-800 hover:bg-red-50'
                        : 'bg-emerald-700 text-white hover:bg-emerald-800'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {selected.companyVerificationStatus === 'verified'
                      ? 'Turn Off Trusted Badge'
                      : 'Turn On Trusted Badge'}
                  </button>
                </div>
              )}

              {feedback && (
                <div
                  className={`flex items-start gap-2 border px-3 py-2 text-xs ${
                    feedback.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-red-200 bg-red-50 text-red-950'
                  }`}
                >
                  {feedback.type === 'ok' ? (
                    <Check className="w-3.5 h-3.5 mt-0.5 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 text-red-700 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Private & Public Profile Snapshot */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="border border-zinc-100 bg-zinc-50 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Business Details</p>
                  <p><span className="text-zinc-500">Industry:</span> {selected.industry || '—'}</p>
                  <p><span className="text-zinc-500">Type:</span> {selected.companyType || '—'}</p>
                  <p><span className="text-zinc-500">Size:</span> {selected.companySize || '—'}</p>
                  <p><span className="text-zinc-500">Founded:</span> {selected.foundedYear || '—'}</p>
                  <p className="truncate"><span className="text-zinc-500">Website:</span> {selected.website || '—'}</p>
                </div>
                <div className="border border-zinc-100 bg-zinc-50 p-3 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Private Contact & Reg.
                  </p>
                  <p className="truncate"><span className="text-zinc-500">Email:</span> {selected.officialEmail || '—'}</p>
                  <p><span className="text-zinc-500">Phone:</span> {selected.officialPhone || '—'}</p>
                  <p><span className="text-zinc-500">Role:</span> {selected.contactPersonRole || '—'}</p>
                  <p><span className="text-zinc-500">Reg. ID:</span> {selected.registrationNumber || '—'}</p>
                  <p><span className="text-zinc-500">HQ:</span> {[selected.headquarters, selected.city, selected.country].filter(Boolean).join(', ') || '—'}</p>
                </div>
              </div>

              {selected.description && (
                <div className="text-xs space-y-1 border border-zinc-100 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">About Company</p>
                  {selected.tagline && <p className="font-medium text-zinc-900">{selected.tagline}</p>}
                  <p className="text-zinc-700 leading-relaxed whitespace-pre-line">{selected.description}</p>
                </div>
              )}

              {(selectedLive.missingRequired.length > 0 || selectedLive.missingOptional.length > 0) && (
                <div className="border border-amber-200 bg-amber-50 p-3 text-xs space-y-1">
                  <p className="font-semibold text-amber-950">Missing Fields (Live Audit)</p>
                  {selectedLive.missingRequired.length > 0 && (
                    <p className="text-red-900">Required: {selectedLive.missingRequired.join(', ')}</p>
                  )}
                  {selectedLive.missingOptional.length > 0 && (
                    <p className="text-amber-900">Optional: {selectedLive.missingOptional.join(', ')}</p>
                  )}
                </div>
              )}

              {/* Private Documents */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-zinc-500" /> Submitted Verification Documents ({docs.length})
                </p>
                {docs.length === 0 ? (
                  <p className="text-xs text-zinc-500">No private verification documents attached.</p>
                ) : (
                  <div className="border border-zinc-200 divide-y divide-zinc-100">
                    {docs.map((d) => (
                      <div key={d.id} className="p-3 flex items-start justify-between gap-3 text-xs">
                        <div>
                          <p className="font-medium text-zinc-950">{d.label} <span className="text-zinc-500 font-normal">({d.docType.replace('_', ' ')})</span></p>
                          {d.referenceNote && <p className="text-zinc-600 mt-0.5">{d.referenceNote}</p>}
                        </div>
                        {d.documentUrl && (
                          <a href={d.documentUrl} target="_blank" rel="noreferrer" className="underline text-zinc-900 shrink-0">
                            Open
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Super Admin Decision / Moderator Review Panel */}
              {(isSuperAdmin || isModerator) && (
                <div className="border-t border-zinc-200 pt-4 space-y-3">
                  {!isSuperAdmin && isModerator && (
                    <div className="border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] text-zinc-700">
                      <span className="font-semibold text-zinc-950">Moderator Review Mode:</span> You can save internal notes and return <span className="font-medium">Pending Review</span> submissions for changes. Granting, rejecting, suspending, or revoking the public Verified badge requires a Super Admin.
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-700 mb-1">
                        Decision Reason (visible to company on changes/reject/suspend/revoke)
                      </label>
                      <textarea
                        rows={2}
                        value={reasonInput}
                        onChange={(e) => setReasonInput(e.target.value)}
                        placeholder="Explain approval notes or what needs correction..."
                        className="w-full border border-zinc-200 px-2.5 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-700 mb-1">
                        Private Internal Admin Note (staff only)
                      </label>
                      <textarea
                        rows={2}
                        value={adminNotesInput}
                        onChange={(e) => setAdminNotesInput(e.target.value)}
                        placeholder="Internal verification checks..."
                        className="w-full border border-zinc-200 px-2.5 py-1.5 text-xs focus:border-zinc-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => void saveInternalNoteOnly()}
                      className="inline-flex items-center gap-1.5 border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 cursor-pointer"
                    >
                      Save Note
                    </button>
                    {isSuperAdmin ? (
                      <>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void performVerificationAction('verified', 'verified', false)}
                          className="inline-flex items-center gap-1.5 bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" /> Approve & Verify
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => void performVerificationAction('changes_requested', 'changes_requested', true)}
                          className="inline-flex items-center gap-1.5 border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Request Changes
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => {
                            setRejectModalError('');
                            setShowRejectModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-900 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                        <button
                          type="button"
                          disabled={acting}
                          onClick={() => {
                            setSuspendModalError('');
                            setShowSuspendModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" /> Suspend
                        </button>
                        {selected.companyVerificationStatus === 'verified' && (
                          <button
                            type="button"
                            disabled={acting}
                            onClick={() => void performVerificationAction('revoked', 'changes_requested', true)}
                            className="inline-flex items-center gap-1.5 border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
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
                          className="inline-flex items-center gap-1.5 border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-950 hover:bg-amber-100 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Request Changes
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Immutable History Log */}
              <div className="border-t border-zinc-100 pt-4 space-y-2">
                <p className="text-xs font-semibold text-zinc-900 inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-zinc-500" /> Immutable Audit Log ({logs.length})
                </p>
                {logs.length === 0 ? (
                  <p className="text-xs text-zinc-500">No verification actions recorded yet.</p>
                ) : (
                  <div className="border border-zinc-200 divide-y divide-zinc-100 max-h-56 overflow-y-auto">
                    {logs.map((l) => (
                      <div key={l.id} className="p-2.5 text-xs space-y-0.5">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold uppercase text-zinc-950">{l.action.replace('_', ' ')}</span>
                          <span className="text-[10px] text-zinc-500 tabular-nums">{fmtTime(l.createdAt)}</span>
                        </div>
                        <p className="text-zinc-700">{l.reason}</p>
                        <p className="text-[10px] text-zinc-500">
                          {l.previousStatus} → {l.nextStatus} · {l.actorEmail} ({l.actorRole})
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
        description={`Select one or more reasons for declining verification. The public badge stays hidden and the formatted rejection email will be sent to ${selected?.officialEmail || 'the official company email'}.`}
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
            const ok = await performVerificationAction('rejected', 'rejected', true, undefined, reason);
            if (ok) {
              setShowRejectModal(false);
            } else {
              setRejectModalError('Unable to complete rejection. Please check the feedback banner and try again.');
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
        description={`Choose one or more valid reasons for suspending this company's verification. The public Trusted badge will be hidden and a suspension email will be sent to ${selected?.officialEmail || 'the official company email'}.`}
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
            const ok = await performVerificationAction('suspended', 'suspended', true, undefined, reason);
            if (ok) {
              setShowSuspendModal(false);
            } else {
              setSuspendModalError('Unable to complete suspension. Please check the feedback banner and try again.');
            }
          })();
        }}
      />
    </div>
  );
};
