import React from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw } from 'lucide-react';
import type { JobPageConfig, JobPageSectionKey } from '../types';

export const DEFAULT_JOB_SECTION_ORDER: JobPageSectionKey[] = [
  'companyOverview',
  'roleOverview',
  'responsibilities',
  'requiredQualifications',
  'preferredQualifications',
  'skills',
  'compensationBenefits',
  'workingConditions',
  'careerGrowth',
  'aboutTheTeam',
  'additionalInfo',
];

export const JOB_SECTION_LABELS: Record<JobPageSectionKey, string> = {
  companyOverview: 'Company Overview',
  roleOverview: 'Role Overview',
  responsibilities: 'Key Responsibilities',
  requiredQualifications: 'Required Qualifications',
  preferredQualifications: 'Preferred Qualifications',
  skills: 'Skills & Competencies',
  compensationBenefits: 'Compensation & Benefits',
  workingConditions: 'Working Conditions',
  careerGrowth: 'Career Growth',
  aboutTheTeam: 'About the Team',
  additionalInfo: 'Additional Information',
};

const BRAND_SWATCHES = [
  { label: 'Obsidian', hex: '#09090b' },
  { label: 'Deep Indigo', hex: '#312e81' },
  { label: 'Cobalt', hex: '#1d4ed8' },
  { label: 'Forest', hex: '#065f46' },
  { label: 'Slate Teal', hex: '#0f4c5c' },
  { label: 'Burgundy', hex: '#7f1d1d' },
];

interface JobPageCustomizerProps {
  value: JobPageConfig;
  companyName: string;
  onChange: (next: JobPageConfig) => void;
}

export const JobPageCustomizer: React.FC<JobPageCustomizerProps> = ({
  value,
  companyName,
  onChange,
}) => {
  const hidden = new Set(value.hiddenSections || []);
  const order: JobPageSectionKey[] = [
    ...(value.sectionOrder || []).filter((k) => DEFAULT_JOB_SECTION_ORDER.includes(k)),
    ...DEFAULT_JOB_SECTION_ORDER.filter((k) => !(value.sectionOrder || []).includes(k)),
  ];

  const brandColor = value.brandColor && /^#[0-9a-fA-F]{6}$/.test(value.brandColor)
    ? value.brandColor
    : '#09090b';

  const toggleSection = (key: JobPageSectionKey) => {
    const nextHidden = new Set(hidden);
    if (nextHidden.has(key)) nextHidden.delete(key);
    else nextHidden.add(key);
    onChange({ ...value, hiddenSections: Array.from(nextHidden) });
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const nextOrder = [...order];
    const [item] = nextOrder.splice(index, 1);
    nextOrder.splice(target, 0, item);
    onChange({ ...value, sectionOrder: nextOrder });
  };

  const resetLayout = () => {
    onChange({
      ...value,
      hiddenSections: [],
      sectionOrder: [...DEFAULT_JOB_SECTION_ORDER],
      showSalary: true,
      showReportingTo: true,
      showDeadline: true,
      showVacancies: true,
    });
  };

  const initials = (companyName || 'HM')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || 'HM';

  return (
    <div className="space-y-6">
      {/* Branding */}
      <section className="space-y-3.5">
        <div>
          <h4 className="font-display text-sm font-semibold text-zinc-950">Company Branding</h4>
          <p className="text-xs text-zinc-500 mt-0.5">
            Customize how your public career page header looks to candidates.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div
            className="h-12 w-12 rounded-lg text-white flex items-center justify-center font-display text-sm font-bold shrink-0 overflow-hidden border border-zinc-950/10"
            style={{ backgroundColor: brandColor }}
          >
            {value.companyLogoUrl && /^https:\/\//i.test(value.companyLogoUrl.trim()) ? (
              <img
                src={value.companyLogoUrl.trim()}
                alt={companyName || 'Company logo'}
                className="h-full w-full object-cover"
              />
            ) : (
              initials
            )}
          </div>
          <div className="flex-1 min-w-0">
            <label className="block text-xs font-medium text-zinc-700 mb-1">
              Company Logo URL (HTTPS, optional)
            </label>
            <input
              type="url"
              maxLength={240}
              value={value.companyLogoUrl || ''}
              onChange={(e) => onChange({ ...value, companyLogoUrl: e.target.value })}
              placeholder="https://yourcompany.com/logo.png"
              className="saas-input text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-zinc-700">Brand Accent Color</p>
          <div className="flex flex-wrap items-center gap-2">
            {BRAND_SWATCHES.map((swatch) => {
              const active = brandColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`Use ${swatch.label} accent color`}
                  onClick={() => onChange({ ...value, brandColor: swatch.hex })}
                  className={`h-7 w-7 rounded-md border transition-transform ${
                    active ? 'ring-2 ring-zinc-950 ring-offset-2 border-zinc-950 scale-105' : 'border-zinc-300'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              );
            })}
            <input
              type="color"
              aria-label="Custom brand color"
              value={brandColor}
              onChange={(e) => onChange({ ...value, brandColor: e.target.value })}
              className="h-7 w-9 rounded cursor-pointer border border-zinc-200 p-0.5 bg-white"
            />
            <span className="font-mono text-[11px] text-zinc-500">{brandColor}</span>
          </div>
        </div>
      </section>

      {/* Public vs Private Metadata Toggles */}
      <section className="pt-5 border-t border-zinc-950/[0.08] space-y-3">
        <div>
          <h4 className="font-display text-sm font-semibold text-zinc-950">Public Field Visibility</h4>
          <p className="text-xs text-zinc-500 mt-0.5">
            Control which operational details appear publicly. Internal recruiter notes are always stored privately and never exposed.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {(
            [
              ['showSalary', 'Display salary range'],
              ['showReportingTo', 'Display reporting line'],
              ['showDeadline', 'Display application deadline'],
              ['showVacancies', 'Display number of openings'],
            ] as const
          ).map(([key, label]) => {
            const checked = value[key] !== false;
            return (
              <label
                key={key}
                className="flex items-center gap-2.5 rounded-lg border border-zinc-950/[0.08] bg-zinc-50/70 px-3 py-2 text-xs text-zinc-800 cursor-pointer hover:bg-zinc-100/70 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
                  className="rounded border-zinc-300 text-zinc-950 focus:ring-zinc-900"
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      </section>

      {/* Section Visibility & Ordering */}
      <section className="pt-5 border-t border-zinc-950/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="font-display text-sm font-semibold text-zinc-950">Section Order &amp; Visibility</h4>
            <p className="text-xs text-zinc-500 mt-0.5">
              Toggle sections on or off and reorder how candidates read the job advertisement.
            </p>
          </div>
          <button
            type="button"
            onClick={resetLayout}
            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        <ul className="divide-y divide-zinc-950/[0.06] border border-zinc-950/[0.08] rounded-xl overflow-hidden bg-white">
          {order.map((key, idx) => {
            const isHidden = hidden.has(key);
            return (
              <li
                key={key}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                  isHidden ? 'bg-zinc-50/80 text-zinc-400' : 'text-zinc-900'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="font-mono tabular-nums text-[11px] text-zinc-400 w-4 shrink-0">
                    {idx + 1}
                  </span>
                  <span className={`truncate font-medium ${isHidden ? 'line-through' : ''}`}>
                    {JOB_SECTION_LABELS[key]}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    aria-label={`Move ${JOB_SECTION_LABELS[key]} up`}
                    className="p-1 rounded hover:bg-zinc-100 disabled:opacity-30 text-zinc-600"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === order.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    aria-label={`Move ${JOB_SECTION_LABELS[key]} down`}
                    className="p-1 rounded hover:bg-zinc-100 disabled:opacity-30 text-zinc-600"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSection(key)}
                    aria-label={isHidden ? `Show ${JOB_SECTION_LABELS[key]}` : `Hide ${JOB_SECTION_LABELS[key]}`}
                    className="ml-1 inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium border border-zinc-950/[0.08] bg-white hover:bg-zinc-50 text-zinc-700"
                  >
                    {isHidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    <span>{isHidden ? 'Hidden' : 'Shown'}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};
