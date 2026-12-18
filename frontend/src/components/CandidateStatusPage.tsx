import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { ArrowLeft, Check, CheckCircle2, Clock, Copy, Loader2, XCircle } from 'lucide-react';
import { db } from '../lib/firebase';
import type { ApplicationStatusRecord, ApplicationStatusStage } from '../types';

interface CandidateStatusPageProps {
  statusToken: string;
  onNavigate: (path: string) => void;
}

const PROGRESS_STAGES: Array<{ stage: ApplicationStatusStage; title: string; subtitle: string }> = [
  {
    stage: 'Received',
    title: 'Application Received',
    subtitle: 'Your resume has been recorded and queued for review.',
  },
  {
    stage: 'Under Review',
    title: 'Under Review',
    subtitle: 'The hiring team is evaluating candidate qualifications.',
  },
  {
    stage: 'Mock Interview Scheduled',
    title: 'Mock Interview Scheduled',
    subtitle: 'Shortlisted applicants receive a private assessment link with a timed window.',
  },
  {
    stage: 'Final Stage',
    title: 'Final Stage',
    subtitle: 'Top candidates are advancing to final conversations with the team.',
  },
];

function resolveStageRank(stage: ApplicationStatusStage): number {
  if (stage === 'Received') return 0;
  if (stage === 'Under Review') return 1;
  if (stage === 'Mock Interview Scheduled') return 2;
  if (stage === 'Final Stage') return 3;
  return -1;
}

export const CandidateStatusPage: React.FC<CandidateStatusPageProps> = ({
  statusToken,
  onNavigate,
}) => {
  const [record, setRecord] = useState<ApplicationStatusRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    const unsub = onSnapshot(
      doc(db, 'application_statuses', statusToken),
      (snap) => {
        if (!snap.exists()) {
          setRecord(null);
          setError(
            'This status tracker could not be found. It may have expired after the 24-hour hiring privacy cleanup.'
          );
        } else {
          setRecord({
            id: snap.id,
            ...(snap.data() as Omit<ApplicationStatusRecord, 'id'>),
          });
          setError('');
        }
        setLoading(false);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : '';
        setRecord(null);
        setError(
          msg.toLowerCase().includes('permission')
            ? 'This application tracker is unavailable or has been purged.'
            : 'Unable to load application status right now.'
        );
        setLoading(false);
      }
    );
    return unsub;
  }, [statusToken]);

  const handleCopyTrackerUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const currentRank = record ? resolveStageRank(record.stageLabel) : -1;
  const isClosedStage =
    record?.stageLabel === 'Not Selected' || record?.stageLabel === 'Hiring Closed';

  const updatedLabel = record?.updatedAt?.toDate
    ? record.updatedAt.toDate().toLocaleString()
    : 'Just updated';

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-zinc-950/[0.08]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-zinc-950 whitespace-nowrap"
          >
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </a>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        {loading ? (
          <div className="saas-surface rounded-2xl p-12 text-center">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-2.5" />
            <p className="text-xs text-zinc-500">Checking application status...</p>
          </div>
        ) : error || !record ? (
          <div className="saas-surface rounded-2xl p-8 sm:p-10 text-center max-w-md mx-auto">
            <h1 className="font-display text-lg font-bold tracking-tight text-zinc-950">
              Status Tracker Unavailable
            </h1>
            <p className="mt-2.5 text-sm text-red-900 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5 leading-relaxed">
              {error}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="mt-6 saas-btn-primary px-4 py-2 text-xs"
            >
              Return Home
            </button>
          </div>
        ) : (
          <div className="saas-surface rounded-2xl p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-950/[0.08] pb-5">
              <div>
                <p className="text-xs font-medium text-zinc-500">{record.companyName}</p>
                <h1 className="mt-1 font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-950">
                  {record.jobTitle}
                </h1>
                <p className="mt-1.5 text-xs text-zinc-500 font-mono tabular-nums">
                  Tracker · {record.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyTrackerUrl()}
                className="saas-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-zinc-950" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Link Copied' : 'Copy Tracker Link'}</span>
              </button>
            </div>

            <div className="rounded-xl bg-zinc-50 border border-zinc-950/[0.06] px-4 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {record.stageLabel === 'Not Selected' ? (
                  <XCircle className="w-5 h-5 text-zinc-500 shrink-0" />
                ) : record.stageLabel === 'Hiring Closed' ? (
                  <Clock className="w-5 h-5 text-zinc-600 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-zinc-950 shrink-0" />
                )}
                <div>
                  <p className="text-xs font-medium text-zinc-500">Current Stage</p>
                  <p className="text-base font-bold text-zinc-950">{record.stageLabel}</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-zinc-500">Last updated</p>
                <p className="text-xs font-mono tabular-nums text-zinc-700">{updatedLabel}</p>
              </div>
            </div>

            {!isClosedStage ? (
              <div className="divide-y divide-zinc-950/[0.06] border-t border-zinc-950/[0.06]">
                {PROGRESS_STAGES.map((step, idx) => {
                  const done = idx < currentRank;
                  const active = idx === currentRank;
                  return (
                    <div
                      key={step.stage}
                      className={`flex items-start gap-3.5 py-4 px-2.5 transition-colors ${
                        active ? 'bg-zinc-100/70' : !done ? 'opacity-50' : ''
                      }`}
                    >
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono font-semibold shrink-0 mt-0.5 ${
                          done
                            ? 'bg-zinc-800 text-white'
                            : active
                              ? 'bg-zinc-950 text-white'
                              : 'bg-zinc-200 text-zinc-600'
                        }`}
                      >
                        {done ? '✓' : idx + 1}
                      </div>
                      <div>
                        <p className={`text-sm font-semibold ${active ? 'text-zinc-950' : 'text-zinc-900'}`}>
                          {step.title}
                        </p>
                        <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed">{step.subtitle}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="border-t border-zinc-950/[0.08] pt-5 text-sm text-zinc-600 leading-relaxed">
                {record.stageLabel === 'Not Selected'
                  ? 'Thank you for applying. The hiring team has decided not to advance this application to the next stage.'
                  : 'Hiring for this position has concluded. Applicant records are scheduled for automatic privacy cleanup.'}
              </div>
            )}

            <p className="text-xs text-zinc-400 border-t border-zinc-950/[0.08] pt-4">
              Privacy notice: This live tracker displays stage progress only and exposes no personal contact or CV details.
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
