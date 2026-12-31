import React, { useState } from 'react';
import { BookmarkPlus, FilePlus2, Trash2 } from 'lucide-react';
import type { JobTemplate } from '../types';

interface JobTemplatesPanelProps {
  templates: JobTemplate[];
  loading: boolean;
  canSaveCurrent: boolean;
  onSaveTemplate: (name: string) => Promise<void>;
  onApplyTemplate: (template: JobTemplate) => void;
  onDeleteTemplate: (templateId: string) => Promise<void>;
}

export const JobTemplatesPanel: React.FC<JobTemplatesPanelProps> = ({
  templates,
  loading,
  canSaveCurrent,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}) => {
  const [nameInput, setNameInput] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean || !canSaveCurrent) return;
    setSaving(true);
    try {
      await onSaveTemplate(clean.slice(0, 80));
      setNameInput('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void handleSave(e)} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          maxLength={80}
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          placeholder="Save current role setup as template (e.g. Senior Frontend)"
          className="saas-input text-xs flex-1"
        />
        <button
          type="submit"
          disabled={saving || !nameInput.trim() || !canSaveCurrent}
          className="saas-btn-secondary px-3 py-2 text-xs whitespace-nowrap shrink-0"
        >
          <BookmarkPlus className="w-3.5 h-3.5" />
          <span>{saving ? 'Saving...' : 'Save Template'}</span>
        </button>
      </form>

      <p className="text-[11px] text-zinc-500 leading-relaxed">
        When you apply a saved template, stale details like <span className="font-medium text-zinc-700">salary range, deadline, and vacancies</span> are automatically cleared so outdated numbers are never published by mistake.
      </p>

      {loading ? (
        <p className="text-xs text-zinc-400 py-2">Loading saved templates...</p>
      ) : templates.length === 0 ? (
        <p className="text-xs text-zinc-500 rounded-lg border border-dashed border-zinc-950/[0.1] bg-zinc-50/70 px-3 py-3">
          No custom templates saved yet. Configure a role once and save it above for fast reuse.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-950/[0.06] border border-zinc-950/[0.08] rounded-xl bg-white overflow-hidden">
          {templates.map((tpl) => (
            <li
              key={tpl.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <p className="font-semibold text-zinc-950 truncate">{tpl.name}</p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {[tpl.roleTitle, tpl.department, tpl.employmentType].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onApplyTemplate(tpl)}
                  className="saas-btn-secondary px-2.5 py-1 text-[11px] whitespace-nowrap"
                >
                  <FilePlus2 className="w-3 h-3" />
                  <span>Use Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteTemplate(tpl.id)}
                  aria-label={`Delete template ${tpl.name}`}
                  className="p-1.5 rounded hover:bg-red-50 text-zinc-400 hover:text-red-700"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
