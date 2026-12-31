import React from 'react';
import { Globe, MapPin, Calendar, Clock, Users, Building2 } from 'lucide-react';
import type { JobPostingDetails, SeniorityLevel, WorkArrangement } from '../types';

export interface JobPreviewData {
  companyName: string;
  companyWebsite?: string;
  companyIndustry?: string;
  companySize?: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  experienceLevel: string;
  salaryRange: string;
  summary: string;
  responsibilities: string[];
  requiredSkills: string[];
  qualifications: string[];
  postingDetails?: JobPostingDetails;
}

interface JobPostingPreviewProps {
  job: JobPreviewData;
  /** Compact mode for Job Studio side-by-side preview pane (desktop or mobile frame). */
  mode?: 'public' | 'studio';
  /** Optional mobile frame toggle inside Job Studio. */
  viewport?: 'desktop' | 'mobile';
  /** Optional CTA handler on public mobile view to jump to application form. */
  onApplyClick?: () => void;
  applyButtonLabel?: string;
}

const WORK_ARRANGEMENT_LABELS: Record<WorkArrangement, string> = {
  on_site: 'On-site',
  hybrid: 'Hybrid',
  remote: 'Remote',
};

const SENIORITY_LABELS: Record<SeniorityLevel, string> = {
  intern: 'Intern / Trainee',
  entry: 'Entry-Level',
  junior: 'Junior',
  mid: 'Mid-Level',
  senior: 'Senior',
  lead: 'Lead / Staff',
  manager: 'Manager',
  director: 'Director / Head',
};

function getCompanyInitials(name: string): string {
  const words = (name || 'HM')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'HM';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function formatDeadline(iso?: string): string {
  if (!iso) return '';
  const clean = iso.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  try {
    const dt = new Date(`${clean}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return clean;
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return clean;
  }
}

export const JobPostingPreview: React.FC<JobPostingPreviewProps> = ({
  job,
  mode = 'public',
  viewport = 'desktop',
  onApplyClick,
  applyButtonLabel = 'Apply for this role',
}) => {
  const pd = job.postingDetails || {};
  const isCompact = mode === 'studio' && viewport === 'mobile';

  const workArrangementLabel = pd.workArrangement
    ? WORK_ARRANGEMENT_LABELS[pd.workArrangement]
    : '';
  const seniorityLabel = pd.seniorityLevel ? SENIORITY_LABELS[pd.seniorityLevel] : '';

  const showSalary =
    pd.salaryDisclosed === false
      ? false
      : Boolean(
          job.salaryRange &&
            job.salaryRange.trim() &&
            !['not disclosed', 'undisclosed'].includes(job.salaryRange.trim().toLowerCase())
        );

  const formattedDeadline = formatDeadline(pd.applicationDeadline);
  const responsibilities = (job.responsibilities || []).map((r) => r.trim()).filter(Boolean);
  const requiredQuals = (job.qualifications || []).map((q) => q.trim()).filter(Boolean);
  const preferredQuals = (pd.preferredQualifications || []).map((q) => q.trim()).filter(Boolean);
  const requiredSkills = (job.requiredSkills || []).map((s) => s.trim()).filter(Boolean);
  const preferredSkills = (pd.preferredSkills || []).map((s) => s.trim()).filter(Boolean);
  const softSkills = (pd.softSkills || []).map((s) => s.trim()).filter(Boolean);
  const benefits = (pd.benefits || []).map((b) => b.trim()).filter(Boolean);

  const metaItems: Array<{ label: string; value: string; mono?: boolean }> = [];
  if (job.location) {
    metaItems.push({
      label: 'Location',
      value: workArrangementLabel ? `${job.location} (${workArrangementLabel})` : job.location,
    });
  } else if (workArrangementLabel) {
    metaItems.push({ label: 'Work Model', value: workArrangementLabel });
  }
  if (job.department) metaItems.push({ label: 'Department', value: job.department });
  if (job.employmentType) metaItems.push({ label: 'Employment', value: job.employmentType });
  if (job.experienceLevel || seniorityLabel) {
    metaItems.push({
      label: 'Level & Experience',
      value: job.experienceLevel || seniorityLabel,
    });
  }
  if (showSalary) {
    metaItems.push({ label: 'Compensation', value: job.salaryRange, mono: true });
  }
  if (typeof pd.vacancies === 'number' && pd.vacancies >= 1) {
    metaItems.push({
      label: 'Openings',
      value: `${pd.vacancies} ${pd.vacancies === 1 ? 'position' : 'positions'}`,
      mono: true,
    });
  }
  if (formattedDeadline) {
    metaItems.push({ label: 'Apply By', value: formattedDeadline, mono: true });
  }
  if (pd.reportingTo) {
    metaItems.push({ label: 'Reports To', value: pd.reportingTo });
  }
  if (pd.workSchedule) {
    metaItems.push({ label: 'Schedule', value: pd.workSchedule });
  }

  const companyMetaParts = [
    job.companyIndustry?.trim(),
    job.companySize?.trim() ? `${job.companySize.trim()} employees` : '',
  ].filter(Boolean);

  const safeWebsite =
    job.companyWebsite && /^https?:\/\//i.test(job.companyWebsite.trim())
      ? job.companyWebsite.trim()
      : '';

  return (
    <article
      className={`min-w-0 ${
        mode === 'studio'
          ? `bg-white border border-zinc-950/[0.08] rounded-xl ${
              isCompact ? 'max-w-[390px] mx-auto p-5' : 'p-6 sm:p-8'
            }`
          : ''
      } space-y-7`}
    >
      {/* Company Identity & Title Header */}
      <header className="space-y-5">
        <div className="flex items-center gap-3.5">
          <div className="h-11 w-11 rounded-lg bg-zinc-950 text-white flex items-center justify-center font-display text-sm font-bold tracking-tight shrink-0">
            {getCompanyInitials(job.companyName)}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-semibold text-zinc-950 truncate">
                {job.companyName || 'Hiring Company'}
              </span>
              {safeWebsite && (
                <a
                  href={safeWebsite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-950 transition-colors"
                >
                  <Globe className="w-3 h-3" />
                  <span>Website</span>
                </a>
              )}
            </div>
            {companyMetaParts.length > 0 && (
              <p className="text-xs text-zinc-500 truncate mt-0.5">
                {companyMetaParts.join(' · ')}
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-medium text-zinc-500">
            {[job.department, seniorityLabel, workArrangementLabel].filter(Boolean).join(' · ')}
          </p>
          <h1
            className={`font-display font-bold tracking-tight text-zinc-950 leading-[1.14] [text-wrap:balance] ${
              mode === 'studio'
                ? isCompact
                  ? 'text-2xl'
                  : 'text-2xl sm:text-3xl'
                : 'text-[28px] sm:text-4xl'
            }`}
          >
            {job.title || 'Untitled Position'}
          </h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-[13px] text-zinc-600 pt-0.5">
            {job.location && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>{job.location}</span>
              </span>
            )}
            {pd.workSchedule && (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>{pd.workSchedule}</span>
              </span>
            )}
            {typeof pd.vacancies === 'number' && pd.vacancies >= 1 && (
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>
                  {pd.vacancies} {pd.vacancies === 1 ? 'opening' : 'openings'}
                </span>
              </span>
            )}
            {formattedDeadline && (
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                <Calendar className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>Closes {formattedDeadline}</span>
              </span>
            )}
          </div>
        </div>

        {/* Structured Fact Grid */}
        {metaItems.length > 0 && (
          <dl
            className={`grid gap-x-6 gap-y-4 py-5 border-y border-zinc-950/[0.08] ${
              isCompact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
            }`}
          >
            {metaItems.map((fact) => (
              <div key={fact.label} className="min-w-0">
                <dt className="text-[11px] font-medium text-zinc-500">{fact.label}</dt>
                <dd
                  className={`mt-1 text-[13px] font-semibold text-zinc-950 leading-snug break-words ${
                    fact.mono ? 'font-mono tabular-nums' : ''
                  }`}
                >
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {mode === 'public' && onApplyClick && (
          <div className="lg:hidden">
            <button
              type="button"
              onClick={onApplyClick}
              className="saas-btn-primary w-full min-h-[46px] px-5 py-3 text-sm whitespace-nowrap"
            >
              {applyButtonLabel}
            </button>
          </div>
        )}
      </header>

      {/* 1. Company Overview */}
      {pd.companyOverview && pd.companyOverview.trim() && (
        <section className="space-y-2.5">
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-zinc-400 shrink-0" />
            <span>About {job.companyName || 'the Company'}</span>
          </h2>
          <p className="text-[14.5px] sm:text-[15px] text-zinc-700 leading-[1.7] max-w-[66ch] whitespace-pre-line">
            {pd.companyOverview}
          </p>
        </section>
      )}

      {/* 2 & 3. Job Summary & About the Role */}
      {(job.summary || pd.aboutTheRole) && (
        <section
          className={`${
            pd.companyOverview ? 'pt-6 border-t border-zinc-950/[0.08]' : ''
          } space-y-3`}
        >
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
            Role Overview
          </h2>
          {job.summary && (
            <p className="text-[14.5px] sm:text-[15px] text-zinc-700 leading-[1.7] max-w-[66ch] whitespace-pre-line">
              {job.summary}
            </p>
          )}
          {pd.aboutTheRole && pd.aboutTheRole.trim() && (
            <p className="text-[14.5px] sm:text-[15px] text-zinc-600 leading-[1.7] max-w-[66ch] whitespace-pre-line">
              {pd.aboutTheRole}
            </p>
          )}
        </section>
      )}

      {/* 4. Key Responsibilities */}
      {responsibilities.length > 0 && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-3.5">
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
            Key Responsibilities
          </h2>
          <ul className="space-y-2.5 max-w-[66ch]">
            {responsibilities.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-3 text-[14px] sm:text-[15px] text-zinc-700 leading-[1.65]"
              >
                <span
                  aria-hidden="true"
                  className="mt-[0.65em] h-1.5 w-1.5 rounded-full bg-zinc-950/60 shrink-0"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 5. Required Qualifications */}
      {(requiredQuals.length > 0 || pd.educationRequired) && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-3.5">
          <div>
            <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
              Required Qualifications
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Essential background candidates need to succeed in this role.
            </p>
          </div>
          {pd.educationRequired && pd.educationRequired.trim() && (
            <p className="text-[14px] sm:text-[14.5px] text-zinc-800 leading-relaxed max-w-[66ch]">
              <span className="font-semibold text-zinc-950">Education (Required): </span>
              {pd.educationRequired}
            </p>
          )}
          {requiredQuals.length > 0 && (
            <ul className="space-y-2.5 max-w-[66ch]">
              {requiredQuals.map((q, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 text-[14px] sm:text-[15px] text-zinc-700 leading-[1.65]"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[0.65em] h-1.5 w-1.5 rounded-full bg-zinc-950/60 shrink-0"
                  />
                  <span>{q}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 6. Preferred Qualifications */}
      {(preferredQuals.length > 0 || pd.educationPreferred) && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-3.5">
          <div>
            <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
              Preferred Qualifications
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Helpful advantages — not mandatory to apply.
            </p>
          </div>
          {pd.educationPreferred && pd.educationPreferred.trim() && (
            <p className="text-[14px] sm:text-[14.5px] text-zinc-700 leading-relaxed max-w-[66ch]">
              <span className="font-semibold text-zinc-900">Education (Preferred): </span>
              {pd.educationPreferred}
            </p>
          )}
          {preferredQuals.length > 0 && (
            <ul className="space-y-2.5 max-w-[66ch]">
              {preferredQuals.map((q, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-3 text-[14px] sm:text-[15px] text-zinc-600 leading-[1.65]"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[0.65em] h-1.5 w-1.5 rounded-full bg-zinc-300 shrink-0"
                  />
                  <span>{q}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 7 & 8. Skills & Competencies (Clean unboxed typography — zero pill clutter) */}
      {(requiredSkills.length > 0 || preferredSkills.length > 0 || softSkills.length > 0) && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-4">
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
            Skills &amp; Competencies
          </h2>
          <div className="space-y-3.5 max-w-[66ch]">
            {requiredSkills.length > 0 && (
              <div>
                <p className="text-xs font-medium text-zinc-500 mb-1">Core / Required Skills</p>
                <p className="text-[14px] sm:text-[14.5px] font-medium text-zinc-900 leading-[1.75]">
                  {requiredSkills.join('  ·  ')}
                </p>
              </div>
            )}
            {preferredSkills.length > 0 && (
              <div>
                <p className="text-xs font-medium text-zinc-500 mb-1">
                  Preferred / Bonus Skills (Optional)
                </p>
                <p className="text-[14px] sm:text-[14.5px] text-zinc-700 leading-[1.75]">
                  {preferredSkills.join('  ·  ')}
                </p>
              </div>
            )}
            {softSkills.length > 0 && (
              <div>
                <p className="text-xs font-medium text-zinc-500 mb-1">
                  Interpersonal &amp; Working Strengths
                </p>
                <p className="text-[14px] sm:text-[14.5px] text-zinc-700 leading-[1.75]">
                  {softSkills.join('  ·  ')}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 9. Compensation & Benefits */}
      {(showSalary || benefits.length > 0) && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-3.5">
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
            Compensation &amp; Benefits
          </h2>
          {showSalary && (
            <p className="text-[14.5px] font-mono tabular-nums font-semibold text-zinc-950">
              {job.salaryRange}
            </p>
          )}
          {benefits.length > 0 && (
            <ul
              className={`grid gap-x-6 gap-y-2 max-w-[66ch] ${
                isCompact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
              }`}
            >
              {benefits.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-[14px] text-zinc-700 leading-relaxed"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[0.58em] h-1.5 w-1.5 rounded-full bg-zinc-400 shrink-0"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 10. Working Environment */}
      {pd.workingEnvironment && pd.workingEnvironment.trim() && (
        <section className="pt-6 border-t border-zinc-950/[0.08] space-y-2.5">
          <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
            Working Environment
          </h2>
          <p className="text-[14px] sm:text-[14.5px] text-zinc-700 leading-[1.7] max-w-[66ch] whitespace-pre-line">
            {pd.workingEnvironment}
          </p>
        </section>
      )}

      {/* 11. Application Instructions */}
      <footer className="pt-6 border-t border-zinc-950/[0.08] space-y-3 max-w-[66ch]">
        <h2 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-950">
          How to Apply
        </h2>
        <p className="text-xs sm:text-[13.5px] text-zinc-600 leading-relaxed whitespace-pre-line">
          {pd.applicationInstructions?.trim() ||
            'Upload your latest resume using the application form — no account required. After applying, you will receive a private live status link to follow your application progress.'}
        </p>
        {mode === 'studio' && (
          <div className="pt-2">
            <span className="inline-flex items-center justify-center rounded-lg bg-zinc-950 text-white text-xs font-semibold px-4 py-2.5">
              Apply Now (Candidate Form Appears Alongside)
            </span>
          </div>
        )}
      </footer>
    </article>
  );
};
