import React, { useEffect, useMemo, useState } from 'react';
import { Check, Mail, X } from 'lucide-react';
import type { RejectionReasonPreset } from '../lib/companyProfile';

export type DecisionModalTone = 'danger' | 'warning' | 'success';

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
  busyLabel?: string;
  pickerLabel?: string;
  previewLabel?: string;
  noteLabel?: string;
  notePlaceholder?: string;
  tone?: DecisionModalTone;
  error?: string;
  onClose: () => void;
  onConfirm: (combinedReason: string) => void;
}

const TONE_STYLES: Record<
  DecisionModalTone,
  {
    topBar: string;
    selectedCountText: string;
    cardActive: string;
    checkActive: string;
    previewBox: string;
    previewHeader: string;
    previewList: string;
    previewCounter: string;
    submitBtn: string;
  }
> = {
  danger: {
    topBar: 'bg-red-700',
    selectedCountText: 'text-red-700',
    cardActive: 'border-red-600 bg-red-50/80 ring-1 ring-red-600/20 text-red-950',
    checkActive: 'border-red-700 bg-red-700 text-white',
    previewBox: 'border-red-200 bg-red-50/60',
    previewHeader: 'text-red-900',
    previewList: 'text-red-950',
    previewCounter: 'text-red-800/80',
    submitBtn: 'bg-red-700 hover:bg-red-800',
  },
  warning: {
    topBar: 'bg-amber-600',
    selectedCountText: 'text-amber-800',
    cardActive: 'border-amber-600 bg-amber-50/90 ring-1 ring-amber-600/20 text-amber-950',
    checkActive: 'border-amber-600 bg-amber-600 text-white',
    previewBox: 'border-amber-200 bg-amber-50/70',
    previewHeader: 'text-amber-900',
    previewList: 'text-amber-950',
    previewCounter: 'text-amber-800/80',
    submitBtn: 'bg-amber-700 hover:bg-amber-800',
  },
  success: {
    topBar: 'bg-emerald-600',
    selectedCountText: 'text-emerald-800',
    cardActive: 'border-emerald-600 bg-emerald-50/80 ring-1 ring-emerald-600/20 text-emerald-950',
    checkActive: 'border-emerald-700 bg-emerald-700 text-white',
    previewBox: 'border-emerald-200 bg-emerald-50/70',
    previewHeader: 'text-emerald-900',
    previewList: 'text-emerald-950',
    previewCounter: 'text-emerald-800/80',
    submitBtn: 'bg-emerald-700 hover:bg-emerald-800',
  },
};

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
  busyLabel = 'Sending...',
  pickerLabel = 'Choose reason(s)',
  previewLabel = 'Will be included in the email',
  noteLabel = 'Additional note / custom reason',
  notePlaceholder = 'Add specific details to clearly explain this action...',
  tone = 'danger',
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

  const styles = TONE_STYLES[tone];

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
      aria-labelledby="decision-reason-modal-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`h-1 shrink-0 ${styles.topBar}`} />

        <div className="px-6 py-4 border-b border-zinc-100 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 id="decision-reason-modal-title" className="text-base font-semibold text-zinc-950">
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

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          <p className="text-xs text-zinc-600 leading-relaxed">{description}</p>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-900">{pickerLabel}</span>
              {selectedIds.length > 0 && (
                <span className={`text-[11px] font-medium tabular-nums ${styles.selectedCountText}`}>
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
                        ? styles.cardActive
                        : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50 text-zinc-900'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded shrink-0 flex items-center justify-center border transition-colors ${
                        active ? styles.checkActive : 'border-zinc-300 bg-white'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium leading-snug">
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
              htmlFor="custom-decision-note"
              className="block text-xs font-semibold text-zinc-900"
            >
              {noteLabel}{' '}
              <span className="font-normal text-zinc-400">
                {selectedIds.length > 0 ? '(optional)' : '(or write your own)'}
              </span>
            </label>
            <textarea
              id="custom-decision-note"
              rows={3}
              maxLength={400}
              disabled={submitting}
              value={customNote}
              onChange={(e) => {
                setCustomNote(e.target.value);
                if (localError) setLocalError('');
              }}
              placeholder={notePlaceholder}
              className="w-full rounded-xl border border-zinc-300 px-3 py-2 text-xs text-zinc-900 focus:border-zinc-900 focus:outline-none disabled:opacity-50"
            />
          </div>

          {combinedReason.trim().length > 0 && (
            <div className={`rounded-xl border p-3 space-y-1.5 ${styles.previewBox}`}>
              <div className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide ${styles.previewHeader}`}>
                <Mail className="w-3 h-3" />
                <span>{previewLabel}</span>
              </div>
              <ul className={`space-y-1 text-xs leading-relaxed list-disc pl-4 ${styles.previewList}`}>
                {combinedReason
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
              <p className={`text-[10px] text-right tabular-nums ${styles.previewCounter}`}>
                {combinedReason.length}/600 chars
              </p>
            </div>
          )}

          {visibleError && (
            <p className="text-xs text-red-700 font-medium">{visibleError}</p>
          )}
        </div>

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
            className={`px-4 py-2 rounded-lg text-white text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer ${styles.submitBtn}`}
          >
            {submitting ? busyLabel : submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
