import React, { useState } from 'react';
import { ArrowRight, ArrowUpRight, FileText } from 'lucide-react';
import type { User } from 'firebase/auth';
import { SUPER_ADMIN_EMAIL } from '../types';

interface LandingPageProps {
  user: User | null;
  authLoading: boolean;
  authError?: string;
  onSignIn: () => Promise<void>;
  onNavigate: (path: string) => void;
}

const HERO_IMG = '/src/assets/images/hero_hiring_workspace_1797107215141.jpg';
const INTERVIEW_IMG = '/src/assets/images/candidate_interview_studio_1797107216187.jpg';

const WORKFLOW_STAGES = [
  {
    num: '01',
    title: 'AI Job Post & Distribution',
    meta: 'EN & বাংলা',
    desc: 'Generate structured role criteria and ready-to-share social copy.',
  },
  {
    num: '02',
    title: 'Direct CV Upload Portal',
    meta: 'PDF, DOCX & TXT',
    desc: 'Candidates submit resumes with zero sign-up; skills and history parse instantly.',
  },
  {
    num: '03',
    title: 'Automated CV Ranking',
    meta: '0–100 Match Score',
    desc: 'Score and rank large applicant batches using deterministic skills plus AI context.',
  },
  {
    num: '04',
    title: 'Proctored Mock Interviews',
    meta: 'Adaptive Chat',
    desc: 'Shortlisted applicants complete private interviews with tab, paste, and focus logs.',
  },
  {
    num: '05',
    title: 'Top-N Finalist Mailer',
    meta: 'Batch Invites',
    desc: 'Send interview invites to top candidates and transparent skill feedback to others.',
  },
  {
    num: '06',
    title: '24-Hour Auto-Purge',
    meta: 'Privacy-First',
    desc: 'Raw CVs and transcripts delete automatically 24 hours after a cycle closes.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  authLoading,
  authError: externalAuthError,
  onSignIn,
  onNavigate,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [localAuthError, setLocalAuthError] = useState('');
  const [imgErr, setImgErr] = useState<Record<string, boolean>>({});
  const displayedAuthError = localAuthError || externalAuthError || '';

  const isSuperAdmin =
    Boolean(user?.emailVerified) &&
    (user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();

  const handlePrimaryAction = async () => {
    if (user) {
      onNavigate('/dashboard');
      return;
    }
    setLocalAuthError('');
    setSigningIn(true);
    try {
      await onSignIn();
      onNavigate('/dashboard');
    } catch (err) {
      setLocalAuthError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900">
      <header className="sticky top-0 z-30 bg-[#FAFAFA]/85 backdrop-blur-md border-b border-black/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 font-display text-[17px] font-bold tracking-tight text-neutral-950 whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-neutral-950 text-[11px] font-bold text-white">
              H
            </span>
            <span>HireMe</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-neutral-600">
            <a href="#workflow" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#proctoring" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Proctoring
            </a>
            <a href="#privacy" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Privacy
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={signingIn || authLoading}
              onClick={handlePrimaryAction}
              className="px-3.5 py-1.5 text-[13px] font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {user ? 'Open Workspace' : signingIn ? 'Signing in...' : 'Start Hiring'}
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-12 lg:pt-20 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-[13px] font-medium text-neutral-500">
                AI Recruitment Platform
              </p>
              <h1 className="mt-3 font-display text-4xl sm:text-[48px] font-bold tracking-[-0.03em] text-neutral-950 leading-[1.07] max-w-xl">
                Shortlist top candidates without sorting hundreds of CVs.
              </h1>
              <p className="mt-4 text-base text-neutral-600 leading-relaxed max-w-lg">
                Publish roles, parse incoming resumes automatically, run proctored mock interviews, and invite finalists from one workspace.
              </p>

              {displayedAuthError && (
                <p className="mt-4 rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                  {displayedAuthError}
                </p>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={signingIn || authLoading}
                  onClick={handlePrimaryAction}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Go to Workspace' : 'Continue with Google'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 rounded-lg border border-black/[0.09] bg-white hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Super Admin</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                )}
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
                <span>No candidate sign-up</span>
                <span aria-hidden="true">·</span>
                <span>24h CV auto-purge</span>
                <span aria-hidden="true">·</span>
                <span>English & বাংলা</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[340px] rounded-2xl overflow-hidden border border-black/[0.07] bg-neutral-100">
                {!imgErr.hero ? (
                  <img
                    src={HERO_IMG}
                    alt="Modern recruiting workspace reviewing candidate portfolios"
                    referrerPolicy="no-referrer"
                    onError={() => setImgErr((p) => ({ ...p, hero: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[340px] flex flex-col items-center justify-center p-8 text-center bg-neutral-100">
                    <FileText className="w-9 h-9 text-neutral-400 mb-3" />
                    <p className="font-display font-medium text-neutral-700">HireMe Recruiting Workspace</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-14 pt-8 border-t border-black/[0.07] grid grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                6 Stages
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Role brief to final offer invite
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                6 Agents
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Parsing, ranking, interviews & evaluation
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                24 Hours
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Automatic CV removal after closing
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                Multi-LLM
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Groq, Gemini & OpenAI key rotation
              </p>
            </div>
          </div>
        </section>

        <section id="workflow" className="bg-white border-y border-black/[0.06] py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              <div className="lg:col-span-4 lg:sticky lg:top-24">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
                  Built like a linear workflow.
                </h2>
                <p className="mt-3 text-sm text-neutral-600 leading-relaxed">
                  Applicants move from your job link to CV ranking, proctored evaluation, and final scheduling without manual spreadsheets.
                </p>
              </div>

              <div className="lg:col-span-8 divide-y divide-black/[0.06] border-t border-b border-black/[0.06]">
                {WORKFLOW_STAGES.map((stage) => (
                  <div
                    key={stage.num}
                    className="py-5 sm:px-4 hover:bg-neutral-50/70 transition-colors flex flex-col sm:flex-row sm:items-baseline gap-3 sm:gap-8"
                  >
                    <span className="font-mono text-xs font-semibold text-neutral-400 tabular-nums shrink-0">
                      {stage.num}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h3 className="font-display text-base font-semibold text-neutral-950">
                          {stage.title}
                        </h3>
                        <span className="text-xs text-neutral-400 whitespace-nowrap">{stage.meta}</span>
                      </div>
                      <p className="mt-1 text-sm text-neutral-600 leading-relaxed">
                        {stage.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="proctoring" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            <div className="lg:col-span-5">
              <div className="h-full min-h-[300px] rounded-2xl overflow-hidden border border-black/[0.07] bg-neutral-100">
                {!imgErr.interview ? (
                  <img
                    src={INTERVIEW_IMG}
                    alt="Candidate completing a proctored mock interview"
                    referrerPolicy="no-referrer"
                    onError={() => setImgErr((p) => ({ ...p, interview: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[300px] flex items-center justify-center bg-neutral-100 text-neutral-500 text-sm">
                    Proctored Exam Environment
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center" id="privacy">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
                Verifiable interview integrity and privacy-first data retention.
              </h2>
              <p className="mt-3 text-sm sm:text-base text-neutral-600 leading-relaxed">
                Real-time proctoring captures tab switches, focus changes, paste blocks, and turn timing while automatic 24-hour cleanup protects candidate privacy.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 pt-6 border-t border-black/[0.06]">
                <div>
                  <h3 className="font-display text-sm font-semibold text-neutral-950">
                    Exam Integrity Scoring
                  </h3>
                  <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                    Follow-up questions adapt to candidate replies with automated technical and risk summaries.
                  </p>
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-neutral-950">
                    Multi-Provider Failover
                  </h3>
                  <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                    Manage Groq, Gemini, or OpenAI-compatible API pools and agent behavior from Super Admin.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-black/[0.06] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© {new Date().getFullYear()} HireMe.</p>
          <div className="flex items-center gap-6">
            <a href="#workflow" className="hover:text-neutral-950 transition-colors">Workflow</a>
            <a href="#proctoring" className="hover:text-neutral-950 transition-colors">Proctoring</a>
            <a href="#privacy" className="hover:text-neutral-950 transition-colors">Privacy</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
