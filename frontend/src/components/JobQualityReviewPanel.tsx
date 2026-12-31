import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import type { JobQualityReview } from '../types';

interface JobQualityReviewPanelProps {
  review: JobQualityReview | null;
  loading: boolean;
  onRunReview: () => void;
  onJumpToField?: (field: string) => void;
}

const SEVERITY_CONFIG = {
  error: {
    label: 'Fix recommended',
    icon: AlertCircle,
    textClass: 'text-red-700',
    surfaceClass: 'bg-red-50/70 border-red-200',
  },
  warning: {
    label: 'Warning',
    icon: AlertTriangle,
    textClass: 'text-amber-800',
    surfaceClass: 'bg-amber-50/70 border-amber-200',
  },
  tip: {
    label: 'Suggestion',
    icon: Info,
    textClass: 'text-zinc-700',
    surfaceClass: 'bg-zinc-50 border-zinc-200',
  },
} as const;

export const JobQualityReviewPanel: React.FC<JobQualityReviewPanelProps> = ({
  review,
  loading,
  onRunReview,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-950/[0.08]">
        <div className="min-w-0">
          <h4 className="font-display text-sm font-semibold text-zinc-950">
            Pre-Publish Content Review
          </h4>
          <p className="text-xs text-zinc-500 mt-0.5">
            Checks completeness, clarity, seniority consistency, unsupported claims, and inclusive language.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={onRunReview}
          className="saas-btn-secondary px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Checking...' : 'Re-run Check'}</span>
        </button>
      </div>

      {!review ? (
        <div className="py-10 text-center rounded-xl bg-zinc-50 border border-zinc-950/[0.06] px-4">
          <p className="text-xs text-zinc-600">
            Run a quick review to catch missing details, vague responsibilities, or conflicts before publishing.
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={onRunReview}
            className="mt-4 saas-btn-primary px-4 py-2 text-xs"
          >
            {loading ? 'Running Check...' : 'Run Quality Check'}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Readiness summary */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-zinc-50 border border-zinc-950/[0.08] p-4">
            <div className="flex items-start gap-3 min-w-0">
              {review.readyToPublish ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-950">
                  {review.status || (review.readyToPublish ? 'Complete' : 'Needs Review')}
                </p>
                <p className="text-xs text-zinc-600 mt-0.5 leading-relaxed">{review.summary}</p>
              </div>
            </div>
            <div className="sm:text-right shrink-0">
              <p className="text-[11px] text-zinc-500">Readiness</p>
              <p className="font-mono tabular-nums text-lg font-bold text-zinc-950">
                {review.score}%
              </p>
            </div>
          </div>

          {review.strengths.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-800">What is working well</p>
              <ul className="space-y-1.5">
                {review.strengths.map((s, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs text-zinc-700 leading-relaxed">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.issues.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-zinc-800">
                Items to review ({review.issues.length})
              </p>
              <div className="space-y-2.5">
                {review.issues.map((issue) => {
                  const cfg = SEVERITY_CONFIG[issue.severity] || SEVERITY_CONFIG.tip;
                  const Icon = cfg.icon;
                  return (
                    <div
                      key={issue.id}
                      className={`rounded-xl border p-3.5 space-y-1.5 ${cfg.surfaceClass}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${cfg.textClass}`} />
                          <p className="text-xs font-semibold text-zinc-950">{issue.title}</p>
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0 whitespace-nowrap">
                          {issue.status || cfg.label} · {issue.field}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-700 leading-relaxed pl-6">{issue.detail}</p>
                      <p className="text-xs text-zinc-600 leading-relaxed pl-6">
                        <span className="font-medium text-zinc-900">Suggestion: </span>
                        {issue.suggestion}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5">
              No issues detected — all core sections, requirements, and accuracy checks look clean.
            </p>
          )}

          <p className="text-[11px] text-zinc-500 leading-relaxed">
            Quality review distinguishes potential issues from optional tips and never blocks legitimate publishing or alters your criteria automatically.
          </p>
        </div>
      )}
    </div>
  );
};
