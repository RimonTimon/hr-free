import React, { useEffect, useMemo, useState } from 'react';
import { Check, Mail, X } from 'lucide-react';
import type { RejectionReasonPreset } from '../lib/companyProfile';

interface RejectionReasonModalProps {
  open: boolean;
  title: string;
  companyName: string;
  recipientEmail?: string;
  description: string;
  presets: RejectionReasonPreset[];
  initialReason?: string;
  submitting?: boolean;
  submitLabel?: string;
  error?: string;
  onClose: () => void;
  onConfirm: (combinedReason: string) => void;
}

export const RejectionReasonModal: React.FC<RejectionReasonModalProps> = ({
  open,
  title,
  companyName,
  recipientEmail,
  description,
  presets,
  initialReason = '',
  submitting = false,
  submitLabel = 'Reject & Send Email',
  error = '',
  onClose,
  onConfirm,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (open) {
      setSelectedIds([]);
      setCustomNote(initialReason);
      setLocalError('');
    }
  }, [open, initialReason]);

  const combinedReason = useMemo(() => {
    const presetTexts = presets
      .filter((p) => selectedIds.includes(p.id))
      .map((p) => p.text.trim())
      .filter(Boolean);
    const note = customNote.trim();
    const parts = note ? [...presetTexts, note] : presetTexts;
    return parts.join('\n').slice(0, 600);
  }, [presets, selectedIds, customNote]);

  if (!open) return null;

  const togglePreset = (id: string) => {
    setLocalError('');
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = () => {
    if (combinedReason.trim().length < 4) {
      setLocalError('Select at least one reason card or write a custom reason.');
      return;
    }
    setLocalError('');
    onConfirm(combinedReason);
  };

  const visibleError = error || localError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rejection-reason-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Accent Strip */}
        <div className="h-1 bg-red-700 shrink-0" />

        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-100 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 id="rejection-reason-modal-title" className="text-base font-semibold text-zinc-950">
              {title}
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5 truncate">
              {companyName || 'Unnamed Company'}
              {recipientEmail ? ` · ${recipientEmail}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 text-zinc-400 hover:text-zinc-900 rounded-md transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          <p className="text-xs text-zinc-600 leading-relaxed">{description}</p>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">
                Choose rejection reason(s)
              </span>
              {selectedIds.length > 0 && (
                <span className="text-[11px] font-medium text-red-700 tabular-nums">
                  {selectedIds.length} selected
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {presets.map((preset) => {
                const active = selectedIds.includes(preset.id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => togglePreset(preset.id)}
                    className={`text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-red-600 bg-red-50/80 ring-1 ring-red-600/20'
                        : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded shrink-0 flex items-center justify-center border transition-colors ${
                        active
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-zinc-300 bg-white'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={`block text-xs font-medium leading-snug ${
                          active ? 'text-red-950' : 'text-zinc-900'
                        }`}
                      >
                        {preset.label}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="custom-rejection-note"
              className="block text-xs font-semibold text-zinc-900"
            >
              Additional note / custom reason{' '}
              <span className="font-normal text-zinc-400">
                {selectedIds.length > 0 ? '(optional)' : '(or write your own)'}
              </span>
            </label>
            <textarea
              id="custom-rejection-note"
              rows={3}
              maxLength={400}
              disabled={submitting}
              value={customNote}
              onChange={(e) => {
                setCustomNote(e.target.value);
                if (localError) setLocalError('');
              }}
              placeholder="Add any specific details to help the company fix the issue and reapply..."
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none disabled:opacity-50"
            />
          </div>

          {/* Live Email Reason Preview */}
          {combinedReason.trim().length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-red-900">
                <Mail className="w-3 h-3" />
                <span>Will be included in the rejection email</span>
              </div>
              <ul className="space-y-1 text-xs text-red-950 leading-relaxed list-disc pl-4">
                {combinedReason
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
              <p className="text-[10px] text-red-800/80 text-right tabular-nums">
                {combinedReason.length}/600 chars
              </p>
            </div>
          )}

          {visibleError && (
            <p className="text-xs text-red-700 font-medium">{visibleError}</p>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="saas-btn-secondary px-3.5 py-2 text-xs"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || combinedReason.trim().length < 4}
            onClick={handleSubmit}
            className="px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'Rejecting & Sending...' : submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
