import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  ArrowUpRight,
  Briefcase,
  Building2,
  Calendar,
  ExternalLink,
  Globe,
  MapPin,
  Users,
} from 'lucide-react';
import { db } from '../lib/firebase';
import { getJobDeadlineInfo, isJobDeadlineExpired } from '../lib/workflow';
import type { JobPost, PublicCompanyProfile } from '../types';
import { VerifiedCompanyBadge } from './VerifiedCompanyBadge';

interface PublicCompanyProfilePageProps {
  companyId: string;
}

export const PublicCompanyProfilePage: React.FC<PublicCompanyProfilePageProps> = ({
  companyId,
}) => {
  const [company, setCompany] = useState<PublicCompanyProfile | null>(null);
  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!companyId || !/^[a-zA-Z0-9_-]{1,128}$/.test(companyId)) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    const unsubCompany = onSnapshot(
      doc(db, 'public_companies', companyId),
      (snap) => {
        if (!snap.exists()) {
          setCompany(null);
          setNotFound(true);
        } else {
          setCompany(snap.data() as PublicCompanyProfile);
          setNotFound(false);
        }
        setLoading(false);
      },
      () => {
        setNotFound(true);
        setLoading(false);
      }
    );

    const jobsQuery = query(
      collection(db, 'jobs'),
      where('companyId', '==', companyId),
      where('status', '==', 'published'),
      limit(50)
    );
    const unsubJobs = onSnapshot(
      jobsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<JobPost, 'id'>) }))
          .filter((j) => {
            const pubState = j.postingDetails?.publishingState || 'active';
            if (pubState !== 'active') return false;
            return !isJobDeadlineExpired(j.postingDetails?.applicationDeadline);
          });
        setJobs(items);
      },
      () => setJobs([])
    );

    return () => {
      unsubCompany();
      unsubJobs();
    };
  }, [companyId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <div className="text-sm text-zinc-500">Loading company profile...</div>
      </div>
    );
  }

  if (notFound || !company) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-zinc-200 bg-white p-8 text-center space-y-4">
          <Building2 className="w-8 h-8 text-zinc-400 mx-auto" />
          <h1 className="text-lg font-semibold text-zinc-950">Company profile not available</h1>
          <p className="text-sm text-zinc-600">
            This company has not published its public career profile yet or the link may be outdated.
          </p>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Return to HireMe
          </a>
        </div>
      </div>
    );
  }

  const accent = company.brandColor && /^#[0-9a-fA-F]{6}$/.test(company.brandColor)
    ? company.brandColor
    : '#09090b';
  const isVerified = company.verificationBadgeStatus === 'verified';

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-950">
      <header className="border-b border-zinc-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <a href="/" className="text-sm font-semibold tracking-tight text-zinc-950">
            HireMe Careers
          </a>
          <span className="text-xs text-zinc-500">{jobs.length} open role{jobs.length === 1 ? '' : 's'}</span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Identity Header */}
        <section className="border border-zinc-200 bg-white overflow-hidden">
          <div className="h-2 w-full" style={{ backgroundColor: accent }} />
          <div className="p-6 sm:p-8 flex flex-col sm:flex-row sm:items-start gap-6">
            {company.logoUrl && /^https:\/\//i.test(company.logoUrl) ? (
              <img
                src={company.logoUrl}
                alt={`${company.companyName} logo`}
                className="w-16 h-16 object-contain border border-zinc-200 bg-white p-1.5 shrink-0"
              />
            ) : (
              <div
                className="w-16 h-16 flex items-center justify-center text-white text-xl font-semibold shrink-0"
                style={{ backgroundColor: accent }}
              >
                {(company.companyName || 'C').slice(0, 1).toUpperCase()}
              </div>
            )}

            <div className="space-y-3 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
                  {company.companyName}
                </h1>
                {isVerified && <VerifiedCompanyBadge size="md" />}
              </div>
              {company.tagline && (
                <p className="text-sm text-zinc-700 font-medium">{company.tagline}</p>
              )}

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-600 pt-1">
                {company.industry && (
                  <span className="inline-flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-zinc-400" />
                    {company.industry}
                  </span>
                )}
                {(company.city || company.country) && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                    {[company.city, company.country].filter(Boolean).join(', ')}
                  </span>
                )}
                {company.companySize && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-zinc-400" />
                    {company.companySize} employees
                  </span>
                )}
                {company.foundedYear && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                    Founded {company.foundedYear}
                  </span>
                )}
              </div>

              {(company.website || company.linkedInUrl || company.facebookUrl || company.twitterUrl) && (
                <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium">
                  {company.website && (
                    <a
                      href={company.website}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-zinc-900 hover:underline"
                    >
                      <Globe className="w-3.5 h-3.5" /> Website <ExternalLink className="w-3 h-3 text-zinc-400" />
                    </a>
                  )}
                  {company.linkedInUrl && (
                    <a href={company.linkedInUrl} target="_blank" rel="noreferrer" className="text-zinc-700 hover:text-zinc-950 hover:underline">
                      LinkedIn
                    </a>
                  )}
                  {company.facebookUrl && (
                    <a href={company.facebookUrl} target="_blank" rel="noreferrer" className="text-zinc-700 hover:text-zinc-950 hover:underline">
                      Facebook
                    </a>
                  )}
                  {company.twitterUrl && (
                    <a href={company.twitterUrl} target="_blank" rel="noreferrer" className="text-zinc-700 hover:text-zinc-950 hover:underline">
                      X / Twitter
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-6">
            {company.description && (
              <section className="border border-zinc-200 bg-white p-6 space-y-3">
                <h2 className="text-sm font-semibold text-zinc-950">About {company.companyName}</h2>
                <p className="text-sm text-zinc-700 leading-relaxed whitespace-pre-line">
                  {company.description}
                </p>
                {company.missionStatement && (
                  <div className="pt-3 border-t border-zinc-100">
                    <p className="text-[11px] uppercase tracking-wider font-medium text-zinc-500 mb-1">Mission</p>
                    <p className="text-sm text-zinc-800 leading-relaxed">{company.missionStatement}</p>
                  </div>
                )}
              </section>
            )}

            {/* Open Positions */}
            <section className="border border-zinc-200 bg-white">
              <div className="px-6 py-4 border-b border-zinc-100 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-950">Open Positions</h2>
                <span className="text-xs text-zinc-500 tabular-nums">{jobs.length} active</span>
              </div>
              {jobs.length === 0 ? (
                <div className="p-8 text-center text-sm text-zinc-500">
                  No open positions right now. Check back soon.
                </div>
              ) : (
                <div className="divide-y divide-zinc-100">
                  {jobs.map((job) => {
                    const deadline = getJobDeadlineInfo(job.postingDetails?.applicationDeadline);
                    return (
                      <a
                        key={job.id}
                        href={`/apply/${encodeURIComponent(job.id)}`}
                        className="block p-5 hover:bg-zinc-50 transition-colors group"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1">
                            <h3 className="text-sm font-semibold text-zinc-950 group-hover:underline">
                              {job.title}
                            </h3>
                            <p className="text-xs text-zinc-600">
                              {[job.department, job.location, job.employmentType].filter(Boolean).join(' · ')}
                            </p>
                            {deadline.hasDeadline && !deadline.expired && (
                              <p className="text-[11px] text-zinc-500 tabular-nums">{deadline.label}</p>
                            )}
                          </div>
                          <ArrowUpRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-950 shrink-0 mt-0.5" />
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <aside className="lg:col-span-5 space-y-6">
            <section className="border border-zinc-200 bg-white p-6 space-y-3 text-sm">
              <h2 className="text-sm font-semibold text-zinc-950">Organization Snapshot</h2>
              <dl className="divide-y divide-zinc-100 text-xs">
                {company.companyType && (
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-zinc-500">Type</dt>
                    <dd className="text-zinc-950 font-medium text-right">{company.companyType}</dd>
                  </div>
                )}
                {company.headquarters && (
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-zinc-500">Headquarters</dt>
                    <dd className="text-zinc-950 font-medium text-right">{company.headquarters}</dd>
                  </div>
                )}
                {(company.officeLocations || []).length > 0 && (
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-zinc-500 shrink-0">Offices</dt>
                    <dd className="text-zinc-950 font-medium text-right">
                      {(company.officeLocations || []).join(', ')}
                    </dd>
                  </div>
                )}
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-zinc-500">Verification</dt>
                  <dd className="text-right">
                    {isVerified ? (
                      <VerifiedCompanyBadge size="sm" />
                    ) : (
                      <span className="text-zinc-500">Unverified</span>
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
};
