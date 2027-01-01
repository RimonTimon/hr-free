import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Mail,
  SearchCheck,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import {
  ACCOUNT_REACTIVATION_REASONS,
  ACCOUNT_SUSPENSION_REASONS,
  ACCOUNT_UNDER_REVIEW_REASONS,
  COMPANY_REJECTION_REASONS,
  type RejectionReasonPreset,
} from '../lib/companyProfile';
import {
  SUPER_ADMIN_EMAIL,
  type AccountActionLog,
  type AccountNotificationAck,
  type AccountNotificationStatus,
  type UserProfile,
} from '../types';

interface CompanyAccountStatusCardProps {
  userId: string;
  userEmail: string;
  profile: UserProfile | null;
  isSuperAdmin: boolean;
  onEditResubmit?: () => void;
}

interface ParsedReason {
  reasons: string[];
  adminNote: string;
}

export interface ActiveStatusNotification {
  status: AccountNotificationStatus | 'pending_review';
  eventKey: string;
  rawReason: string;
  reasons: string[];
  adminNote: string;
  date: Date | null;
  dismissible: boolean;
}

const PRESETS_BY_STATUS: Record<AccountNotificationStatus, RejectionReasonPreset[]> = {
  rejected: COMPANY_REJECTION_REASONS,
  suspended: ACCOUNT_SUSPENSION_REASONS,
  reactivated: ACCOUNT_REACTIVATION_REASONS,
  under_review: ACCOUNT_UNDER_REVIEW_REASONS,
};

export function parseReasonAndNote(
  rawReason: string | undefined,
  status: AccountNotificationStatus
): ParsedReason {
  const cleaned = (rawReason || '').trim();
  if (!cleaned) return { reasons: [], adminNote: '' };

  const lines = cleaned
    .split(/\r?\n+/)
    .map((line) => line.replace(/^[-•*]\s+/, '').trim())
    .filter(Boolean);

  if (lines.length === 0) return { reasons: [], adminNote: '' };

  const knownPresetTexts = new Set(
    PRESETS_BY_STATUS[status].map((p) => p.text.trim().toLowerCase())
  );

  const presetMatches: string[] = [];
  const customLines: string[] = [];

  for (const line of lines) {
    if (knownPresetTexts.has(line.toLowerCase())) {
      presetMatches.push(line);
    } else {
      customLines.push(line);
    }
  }

  // If no preset lines matched, treat everything as the primary reason list (no duplicate note label)
  if (presetMatches.length === 0) {
    return { reasons: customLines, adminNote: '' };
  }

  return {
    reasons: presetMatches,
    adminNote: customLines.join(' '),
  };
}

function timestampToDate(ts: Timestamp | undefined | null): Date | null {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') {
    const d = ts.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function formatStatusDate(date: Date | null): string {
  if (!date) return '';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function sanitizeEventKey(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_:-]/g, '_').slice(0, 160);
}

export function resolveActiveStatusNotification(
  profile: UserProfile | null,
  isSuperAdmin: boolean,
  history: AccountActionLog[],
  ack: AccountNotificationAck | null
): ActiveStatusNotification | null {
  if (!profile || isSuperAdmin) return null;

  const isDismissed = (eventKey: string, status: AccountNotificationStatus): boolean =>
    Boolean(ack && ack.dismissedStatus === status && ack.dismissedEventKey === eventKey);

  // 1. Rejected (highest priority, authoritative current state)
  if (profile.verificationStatus === 'rejected') {
    const rejectedLog = history.find((entry) => entry.action === 'rejected');
    const rawReason = (rejectedLog?.reason || profile.rejectionReason || '').trim();
    const parsed = parseReasonAndNote(rawReason, 'rejected');
    const eventKey = sanitizeEventKey(
      rejectedLog ? `log:${rejectedLog.id}` : `legacy:rejected:${rawReason.slice(0, 48)}`
    );
    return {
      status: 'rejected',
      eventKey,
      rawReason,
      reasons: parsed.reasons,
      adminNote: parsed.adminNote,
      date: timestampToDate(rejectedLog?.createdAt) || timestampToDate(profile.updatedAt),
      dismissible: false,
    };
  }

  // 2. Suspended (authoritative current state)
  if (profile.status === 'suspended') {
    const suspendedLog = history.find((entry) => entry.action === 'suspended');
    const rawReason = (suspendedLog?.reason || profile.suspensionReason || '').trim();
    const parsed = parseReasonAndNote(rawReason, 'suspended');
    const eventKey = sanitizeEventKey(
      suspendedLog ? `log:${suspendedLog.id}` : `legacy:suspended:${rawReason.slice(0, 48)}`
    );
    return {
      status: 'suspended',
      eventKey,
      rawReason,
      reasons: parsed.reasons,
      adminNote: parsed.adminNote,
      date: timestampToDate(suspendedLog?.createdAt) || timestampToDate(profile.updatedAt),
      dismissible: false,
    };
  }

  // 3. Pending initial admin approval (new registrations)
  if (profile.verificationStatus === 'pending_review') {
    return {
      status: 'pending_review',
      eventKey: 'pending_review',
      rawReason: '',
      reasons: [],
      adminNote: '',
      date: timestampToDate(profile.updatedAt) || timestampToDate(profile.createdAt),
      dismissible: false,
    };
  }

  // 4. Under Review (non-blocking active state, dismissible per review event)
  if (profile.verificationStatus === 'under_review') {
    const reviewLog = history.find((entry) => entry.action === 'under_review');
    const rawReason = (reviewLog?.reason || profile.reviewReason || '').trim();
    const parsed = parseReasonAndNote(rawReason, 'under_review');
    const eventKey = sanitizeEventKey(
      reviewLog ? `log:${reviewLog.id}` : `legacy:under_review:${rawReason.slice(0, 48)}`
    );
    if (isDismissed(eventKey, 'under_review')) return null;
    return {
      status: 'under_review',
      eventKey,
      rawReason,
      reasons: parsed.reasons,
      adminNote: parsed.adminNote,
      date: timestampToDate(reviewLog?.createdAt) || timestampToDate(profile.updatedAt),
      dismissible: true,
    };
  }

  // 5. Reactivated / Unsuspended (only when active and latest relevant transition is reactivation)
  const latestLog = history[0];
  const isLatestReactivation = latestLog?.action === 'reactivated';
  const hasLegacyReactivation = !latestLog && Boolean(profile.reactivationReason?.trim());

  if (isLatestReactivation || hasLegacyReactivation) {
    const rawReason = (latestLog?.reason || profile.reactivationReason || '').trim();
    const parsed = parseReasonAndNote(rawReason, 'reactivated');
    const eventKey = sanitizeEventKey(
      isLatestReactivation && latestLog
        ? `log:${latestLog.id}`
        : `legacy:reactivated:${rawReason.slice(0, 48)}`
    );
    if (isDismissed(eventKey, 'reactivated')) return null;
    return {
      status: 'reactivated',
      eventKey,
      rawReason,
      reasons: parsed.reasons,
      adminNote: parsed.adminNote,
      date: timestampToDate(latestLog?.createdAt) || timestampToDate(profile.updatedAt),
      dismissible: true,
    };
  }

  return null;
}

function buildSupportMailto(
  status: AccountNotificationStatus,
  companyName: string,
  accountEmail: string,
  dateLabel: string
): string {
  const label =
    status === 'rejected'
      ? 'Registration Rejection Review'
      : status === 'suspended'
        ? 'Suspension Appeal'
        : 'Account Inquiry';
  const subject = `[HireMe Support] ${label} — ${companyName}`;
  const bodyLines = [
    'Hello HireMe Platform Support,',
    '',
    `I am writing regarding our company account status (${status.replace('_', ' ')}).`,
    `Company: ${companyName}`,
    `Account Email: ${accountEmail}`,
    ...(dateLabel ? [`Decision Date: ${dateLabel}`] : []),
    '',
    'Please share any additional steps needed for review.',
    '',
    'Thank you,',
    companyName,
  ];
  return `mailto:${SUPER_ADMIN_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bodyLines.join('\n'))}`;
}

export const CompanyAccountStatusCard: React.FC<CompanyAccountStatusCardProps> = ({
  userId,
  userEmail,
  profile,
  isSuperAdmin,
  onEditResubmit,
}) => {
  const [history, setHistory] = useState<AccountActionLog[]>([]);
  const [ack, setAck] = useState<AccountNotificationAck | null>(null);
  const [dismissing, setDismissing] = useState(false);

  useEffect(() => {
    if (!userId || isSuperAdmin) {
      setHistory([]);
      setAck(null);
      return;
    }

    const historyQuery = query(
      collection(db, 'users', userId, 'account_history'),
      orderBy('createdAt', 'desc'),
      limit(10)
    );
    const unsubHistory = onSnapshot(
      historyQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AccountActionLog, 'id'>),
        }));
        setHistory(rows);
      },
      () => {
        setHistory([]);
      }
    );

    const unsubAck = onSnapshot(
      doc(db, 'users', userId, 'notification_acks', 'account_status'),
      (snap) => {
        setAck(snap.exists() ? (snap.data() as AccountNotificationAck) : null);
      },
      () => {
        setAck(null);
      }
    );

    return () => {
      unsubHistory();
      unsubAck();
    };
  }, [userId, isSuperAdmin]);

  const notification = useMemo(
    () => resolveActiveStatusNotification(profile, isSuperAdmin, history, ack),
    [profile, isSuperAdmin, history, ack]
  );

  if (!notification || !profile) return null;

  const dateLabel = formatStatusDate(notification.date);
  const companyName = profile.companyName || 'Company Workspace';
  const accountEmail = userEmail || profile.email || '';

  const handleDismiss = async () => {
    if (!notification.dismissible || notification.status === 'pending_review' || dismissing) return;
    setDismissing(true);
    try {
      const payload = {
        userId,
        dismissedEventKey: notification.eventKey,
        dismissedStatus: notification.status,
        dismissedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', userId, 'notification_acks', 'account_status'), payload);
    } catch (err) {
      console.error('Failed to acknowledge account status notification:', err);
    } finally {
      setDismissing(false);
    }
  };

  if (notification.status === 'pending_review') {
    return (
      <section
        role="status"
        aria-live="polite"
        className="rounded-xl border border-zinc-950/15 bg-zinc-100/90 px-4 py-3 text-zinc-900"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-white border border-zinc-950/10 text-zinc-700 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm font-semibold text-zinc-950">Pending Administrator Review</h2>
                {dateLabel && (
                  <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                    {dateLabel}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-zinc-600 leading-relaxed">
                Workspace pending administrator verification. Publishing and AI screening unlock once approved.
              </p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (notification.status === 'rejected') {
    return (
      <section
        role="alert"
        aria-live="assertive"
        className="rounded-xl border border-red-200 bg-red-50/80 px-4 py-3.5 text-red-950"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="w-8 h-8 rounded-lg bg-red-100 border border-red-200/80 text-red-700 flex items-center justify-center shrink-0">
              <XCircle className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <h2 className="text-sm font-semibold text-red-950">Company Account Rejected</h2>
                {dateLabel && (
                  <span className="font-mono text-[11px] text-red-700/90 tabular-nums">
                    Rejected {dateLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-red-900 leading-relaxed">
                Your company registration was not approved by a Platform Administrator.
              </p>

              {(notification.reasons.length > 0 || notification.adminNote) && (
                <div className="rounded-lg border border-red-200/80 bg-white/75 px-3 py-2 space-y-1 text-xs text-red-950">
                  <p className="font-semibold text-[11px] text-red-800">Reason</p>
                  {notification.reasons.length === 1 ? (
                    <p className="leading-relaxed">{notification.reasons[0]}</p>
                  ) : notification.reasons.length > 1 ? (
                    <ul className="list-disc pl-4 space-y-0.5 leading-relaxed">
                      {notification.reasons.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  {notification.adminNote && (
                    <p className="text-red-900 leading-relaxed pt-0.5">
                      <span className="font-semibold">Admin note:</span> {notification.adminNote}
                    </p>
                  )}
                </div>
              )}

              <p className="text-xs text-red-800 leading-relaxed">
                Please review the reason and contact Platform Support if you believe this decision was incorrect.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pl-2">
            {onEditResubmit && (
              <button
                type="button"
                onClick={onEditResubmit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-700 text-xs font-medium text-white hover:bg-red-800 transition-colors whitespace-nowrap"
              >
                <span>Edit &amp; Resubmit</span>
              </button>
            )}
            <a
              href={buildSupportMailto('rejected', companyName, accountEmail, dateLabel)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 bg-white text-xs font-medium text-red-800 hover:bg-red-100/70 transition-colors whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Contact Support</span>
            </a>
          </div>
        </div>
      </section>
    );
  }

  if (notification.status === 'suspended') {
    return (
      <section
        role="alert"
        aria-live="assertive"
        className="rounded-xl border border-orange-200 bg-orange-50/85 px-4 py-3.5 text-orange-950"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="w-8 h-8 rounded-lg bg-orange-100 border border-orange-200/80 text-orange-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <h2 className="text-sm font-semibold text-orange-950">Company Account Suspended</h2>
                {dateLabel && (
                  <span className="font-mono text-[11px] text-orange-800/90 tabular-nums">
                    Suspended {dateLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-orange-900 leading-relaxed">
                Your company account has been temporarily restricted by a Platform Administrator.
              </p>

              {(notification.reasons.length > 0 || notification.adminNote) && (
                <div className="rounded-lg border border-orange-200/80 bg-white/75 px-3 py-2 space-y-1 text-xs text-orange-950">
                  {notification.reasons.length > 0 && (
                    <>
                      <p className="font-semibold text-[11px] text-orange-800">
                        {notification.reasons.length > 1 ? 'Suspension reasons' : 'Suspension reason'}
                      </p>
                      {notification.reasons.length === 1 ? (
                        <p className="leading-relaxed">{notification.reasons[0]}</p>
                      ) : (
                        <ul className="list-disc pl-4 space-y-0.5 leading-relaxed">
                          {notification.reasons.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  {notification.adminNote && (
                    <p className="text-orange-900 leading-relaxed pt-0.5">
                      <span className="font-semibold">Admin note:</span> {notification.adminNote}
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] text-orange-900/90 leading-relaxed">
                <span className="font-semibold">Restricted features:</span> publishing new job posts, AI CV screening, mock interview generation, and candidate email invitations.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 sm:pl-2">
            <a
              href={buildSupportMailto('suspended', companyName, accountEmail, dateLabel)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-300 bg-white text-xs font-medium text-orange-900 hover:bg-orange-100/70 transition-colors whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Contact Support / Appeal Suspension</span>
            </a>
          </div>
        </div>
      </section>
    );
  }

  if (notification.status === 'under_review') {
    return (
      <section
        role="status"
        aria-live="polite"
        className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3.5 text-sky-950"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="w-8 h-8 rounded-lg bg-sky-100 border border-sky-200/80 text-sky-700 flex items-center justify-center shrink-0">
              <SearchCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <h2 className="text-sm font-semibold text-sky-950">Company Account Under Review</h2>
                {dateLabel && (
                  <span className="font-mono text-[11px] text-sky-800/90 tabular-nums">
                    Started {dateLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-sky-900 leading-relaxed">
                Your company account is currently undergoing a routine verification review.
              </p>

              {(notification.reasons.length > 0 || notification.adminNote) && (
                <div className="rounded-lg border border-sky-200/80 bg-white/75 px-3 py-2 space-y-1 text-xs text-sky-950">
                  <p className="font-semibold text-[11px] text-sky-800">Review reason</p>
                  {notification.reasons.length === 1 ? (
                    <p className="leading-relaxed">{notification.reasons[0]}</p>
                  ) : notification.reasons.length > 1 ? (
                    <ul className="list-disc pl-4 space-y-0.5 leading-relaxed">
                      {notification.reasons.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                  {notification.adminNote && (
                    <p className="text-sky-900 leading-relaxed pt-0.5">
                      <span className="font-semibold">Admin note:</span> {notification.adminNote}
                    </p>
                  )}
                </div>
              )}

              <p className="text-[11px] text-sky-900/90 leading-relaxed">
                You can continue using HireMe normally during this review unless an Admin separately restricts specific features.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
            <button
              type="button"
              disabled={dismissing}
              onClick={() => void handleDismiss()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-sky-200 bg-white text-xs font-medium text-sky-800 hover:bg-sky-100/70 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>Dismiss</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  // Reactivated / Unsuspended
  return (
    <section
      role="status"
      aria-live="polite"
      className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3.5 text-emerald-950"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="w-8 h-8 rounded-lg bg-emerald-100 border border-emerald-200/80 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <h2 className="text-sm font-semibold text-emerald-950">Company Account Reactivated</h2>
              {dateLabel && (
                <span className="font-mono text-[11px] text-emerald-800/90 tabular-nums">
                  Reactivated {dateLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-emerald-900 leading-relaxed">
              Your company account has been successfully reactivated. You can now continue using HireMe.
            </p>
            {(notification.reasons.length > 0 || notification.adminNote) && (
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                {notification.reasons.join(' ')}
                {notification.adminNote ? ` ${notification.adminNote}` : ''}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
          <button
            type="button"
            disabled={dismissing}
            onClick={() => void handleDismiss()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-white text-xs font-medium text-emerald-800 hover:bg-emerald-100/70 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Dismiss</span>
          </button>
        </div>
      </div>
    </section>
  );
};
