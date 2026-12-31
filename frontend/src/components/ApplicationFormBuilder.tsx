import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CustomApplicationField, CustomFieldType } from '../types';

const FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: 'Short Text',
  long_text: 'Long Answer',
  email: 'Email',
  phone: 'Phone',
  number: 'Number',
  url: 'URL / Link',
  dropdown: 'Dropdown',
  multiple_choice: 'Multiple Choice',
  yes_no: 'Yes / No',
  file: 'File Metadata',
};

const ROLE_PRESETS: Array<{ label: string; fields: Omit<CustomApplicationField, 'id'>[] }> = [
  {
    label: 'Software Engineer',
    fields: [
      { label: 'GitHub Profile', type: 'url', required: false, placeholder: 'https://github.com/username', description: 'Share repositories or open-source work.' },
      { label: 'Portfolio / Live Projects URL', type: 'url', required: false, placeholder: 'https://yourportfolio.com' },
      { label: 'Primary Tech Stack Years', type: 'number', required: true, description: 'Years of hands-on production experience with our core stack.' },
    ],
  },
  {
    label: 'UI/UX Designer',
    fields: [
      { label: 'Design Portfolio URL', type: 'url', required: true, placeholder: 'https://yourportfolio.com', description: 'Link to 2-4 case studies.' },
      { label: 'Behance / Dribbble Link', type: 'url', required: false, placeholder: 'https://behance.net/username' },
      { label: 'Design System Experience?', type: 'yes_no', required: false },
    ],
  },
  {
    label: 'Sales & BD',
    fields: [
      { label: 'Average Monthly Target Achieved', type: 'text', required: false, placeholder: 'e.g. $25k MRR or 12 B2B deals/quarter' },
      { label: 'B2B Client Communication Comfort', type: 'dropdown', required: true, options: ['Beginner', 'Confident', 'Expert / Enterprise'] },
      { label: 'Willing to Travel for Client Meetings?', type: 'yes_no', required: false },
    ],
  },
  {
    label: 'Marketing',
    fields: [
      { label: 'Campaign Portfolio / Case Study URL', type: 'url', required: false, placeholder: 'https://...' },
      { label: 'Best Performing Campaign Summary', type: 'long_text', required: false, description: 'Briefly share channel, goal, and measurable result.' },
      { label: 'Primary Marketing Tools Used', type: 'text', required: false, placeholder: 'e.g. Meta Ads, GA4, HubSpot' },
    ],
  },
];

function makeFieldId(): string {
  return `fld_${Math.random().toString(36).slice(2, 9)}`;
}

interface ApplicationFormBuilderProps {
  fields: CustomApplicationField[];
  onChange: (next: CustomApplicationField[]) => void;
}

export const ApplicationFormBuilder: React.FC<ApplicationFormBuilderProps> = ({
  fields,
  onChange,
}) => {
  const [previewMode, setPreviewMode] = useState(false);

  const addField = () => {
    if (fields.length >= 15) return;
    onChange([
      ...fields,
      {
        id: makeFieldId(),
        label: 'New Question',
        type: 'text',
        required: false,
        placeholder: '',
        description: '',
      },
    ]);
    setPreviewMode(false);
  };

  const applyPreset = (presetFields: Omit<CustomApplicationField, 'id'>[]) => {
    const existingLabels = new Set(fields.map((f) => f.label.trim().toLowerCase()));
    const toAdd = presetFields
      .filter((f) => !existingLabels.has(f.label.trim().toLowerCase()))
      .map((f) => ({ ...f, id: makeFieldId() }));
    onChange([...fields, ...toAdd].slice(0, 15));
    setPreviewMode(false);
  };

  const updateField = (id: string, patch: Partial<CustomApplicationField>) => {
    onChange(fields.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeField = (id: string) => {
    onChange(fields.filter((f) => f.id !== id));
  };

  const moveField = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-950/[0.08]">
        <div>
          <h4 className="font-display text-sm font-semibold text-zinc-950">
            Custom Application Form ({fields.length}/15)
          </h4>
          <p className="text-xs text-zinc-500 mt-0.5">
            Standard CV upload &amp; auto-fill fields are always included. Add optional or required role-specific questions below.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPreviewMode((v) => !v)}
            className="saas-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
          >
            {previewMode ? <Pencil className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{previewMode ? 'Edit Fields' : 'Preview Form'}</span>
          </button>
          <button
            type="button"
            disabled={fields.length >= 15}
            onClick={addField}
            className="saas-btn-primary px-3 py-1.5 text-xs whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Field</span>
          </button>
        </div>
      </div>

      {/* Role-Specific Quick Presets */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-medium text-zinc-500">Quick Question Presets</p>
        <div className="flex flex-wrap gap-1.5">
          {ROLE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => applyPreset(preset.fields)}
              className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-950/[0.1] bg-white text-zinc-700 hover:bg-zinc-100 transition-colors"
            >
              + {preset.label}
            </button>
          ))}
        </div>
      </div>

      {previewMode ? (
        <div className="rounded-xl border border-zinc-950/[0.08] bg-zinc-50/60 p-5 space-y-4">
          <div className="border-b border-zinc-950/[0.08] pb-3">
            <p className="text-xs font-semibold text-zinc-950">Candidate Form Preview</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Appears right below standard Name, Email, Phone, Education, Skills, Summary &amp; CV Upload fields.
            </p>
          </div>
          {fields.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">
              No custom fields added — candidates will see the standard HireMe CV intake form.
            </p>
          ) : (
            <div className="space-y-4">
              {fields.map((field) => (
                <div key={field.id} className="space-y-1">
                  <label className="block text-xs font-medium text-zinc-800">
                    {field.label || 'Untitled question'}
                    {field.required && <span className="text-red-600 ml-0.5">*</span>}
                  </label>
                  {field.description && (
                    <p className="text-[11px] text-zinc-500">{field.description}</p>
                  )}
                  {field.type === 'long_text' ? (
                    <textarea
                      disabled
                      rows={2}
                      placeholder={field.placeholder || 'Candidate answer...'}
                      className="saas-input text-xs bg-white/80"
                    />
                  ) : field.type === 'dropdown' ? (
                    <select disabled className="saas-input text-xs bg-white/80">
                      <option>Select an option...</option>
                      {(field.options || []).map((opt, idx) => (
                        <option key={idx}>{opt}</option>
                      ))}
                    </select>
                  ) : field.type === 'multiple_choice' ? (
                    <div className="flex flex-wrap gap-3 pt-0.5">
                      {(field.options && field.options.length > 0 ? field.options : ['Option A', 'Option B']).map(
                        (opt, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1.5 text-xs text-zinc-600">
                            <span className="h-3.5 w-3.5 rounded-full border border-zinc-300 bg-white" />
                            {opt}
                          </span>
                        )
                      )}
                    </div>
                  ) : field.type === 'yes_no' ? (
                    <div className="flex items-center gap-4 pt-0.5 text-xs text-zinc-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-3.5 w-3.5 rounded-full border border-zinc-300 bg-white" /> Yes
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-3.5 w-3.5 rounded-full border border-zinc-300 bg-white" /> No
                      </span>
                    </div>
                  ) : field.type === 'file' ? (
                    <div className="rounded-lg border border-dashed border-zinc-300 bg-white px-3 py-2 text-[11px] text-zinc-500">
                      File selector (stores verified filename &amp; link/note safely — main CV upload handles parsing)
                    </div>
                  ) : (
                    <input
                      disabled
                      type={field.type}
                      placeholder={field.placeholder || `Enter ${FIELD_TYPE_LABELS[field.type].toLowerCase()}...`}
                      className="saas-input text-xs bg-white/80"
                    />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : fields.length === 0 ? (
        <div className="py-10 text-center rounded-xl border border-dashed border-zinc-950/[0.12] bg-zinc-50/60 px-4">
          <p className="text-xs text-zinc-600">
            No custom questions yet. Use a preset above or click <span className="font-semibold">Add Field</span> to collect portfolios, links, or role-specific screening answers.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {fields.map((field, idx) => {
            const needsOptions = field.type === 'dropdown' || field.type === 'multiple_choice';
            return (
              <div
                key={field.id}
                className="rounded-xl border border-zinc-950/[0.08] bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                    Field {idx + 1} · {FIELD_TYPE_LABELS[field.type]}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveField(idx, -1)}
                      aria-label="Move field up"
                      className="p-1 rounded hover:bg-zinc-100 disabled:opacity-30 text-zinc-600"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === fields.length - 1}
                      onClick={() => moveField(idx, 1)}
                      aria-label="Move field down"
                      className="p-1 rounded hover:bg-zinc-100 disabled:opacity-30 text-zinc-600"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeField(field.id)}
                      aria-label="Delete field"
                      className="p-1 rounded hover:bg-red-50 text-zinc-500 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">Label</label>
                    <input
                      type="text"
                      maxLength={100}
                      value={field.label}
                      onChange={(e) => updateField(field.id, { label: e.target.value })}
                      placeholder="e.g. Portfolio URL"
                      className="saas-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">Field Type</label>
                    <select
                      value={field.type}
                      onChange={(e) =>
                        updateField(field.id, { type: e.target.value as CustomFieldType })
                      }
                      className="saas-input text-xs"
                    >
                      {(Object.keys(FIELD_TYPE_LABELS) as CustomFieldType[]).map((ft) => (
                        <option key={ft} value={ft}>
                          {FIELD_TYPE_LABELS[ft]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Helper Description (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={180}
                      value={field.description || ''}
                      onChange={(e) => updateField(field.id, { description: e.target.value })}
                      placeholder="Shown underneath the label"
                      className="saas-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Placeholder (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={field.placeholder || ''}
                      onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                      placeholder="e.g. https://..."
                      className="saas-input text-xs"
                    />
                  </div>
                </div>

                {needsOptions && (
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                      Options (comma separated)
                    </label>
                    <input
                      type="text"
                      value={(field.options || []).join(', ')}
                      onChange={(e) =>
                        updateField(field.id, {
                          options: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .slice(0, 12),
                        })
                      }
                      placeholder="Option 1, Option 2, Option 3"
                      className="saas-input text-xs"
                    />
                  </div>
                )}

                {field.type === 'file' && (
                  <p className="text-[11px] text-zinc-500">
                    For security and storage limits, extra file fields record the selected file name/size metadata rather than raw blobs. Ask for URLs (e.g. Google Drive / portfolio) for large work samples.
                  </p>
                )}

                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) => updateField(field.id, { required: e.target.checked })}
                    className="rounded border-zinc-300 text-zinc-950 focus:ring-zinc-900"
                  />
                  <span>Required field</span>
                </label>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
