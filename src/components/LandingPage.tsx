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
const AVATAR_IMG = '/src/assets/images/avatar_recruiter_lead_1797107214771.jpg';

const WORKFLOW_STAGES = [
  {
    num: '01',
    title: 'AI Job Post & Social Distribution',
    meta: 'Job Studio · EN & বাংলা',
    desc: 'Describe the role in plain language. HireMe writes structured responsibilities, required skills, and formatted copy ready for Facebook, LinkedIn, and X.',
  },
  {
    num: '02',
    title: 'Zero-Friction Candidate CV Portal',
    meta: 'PDF, DOCX & TXT · No Sign-Up',
    desc: 'Applicants clicking your post land directly on a clean submission portal. Resumes are parsed immediately into structured skills, experience, and contact records.',
  },
  {
    num: '03',
    title: 'Deterministic + Semantic AI Ranking',
    meta: '0–100 Match Score · Transparent Reasoning',
    desc: 'Python screening agents combine exact skill coverage with contextual evaluation to rank every candidate cleanly—never skipping large applicant batches.',
  },
  {
    num: '04',
    title: 'Proctored Conversational Mock Interviews',
    meta: 'Isolated Exam Link · Dynamic Follow-ups',
    desc: 'Shortlisted candidates receive a private interview room that adapts follow-up questions in real time while logging tab switches, paste blocks, and timing.',
  },
  {
    num: '05',
    title: 'Top-N Main Interview & Feedback Mailer',
    meta: 'Top 3, 5, 10 Cutoff · Transparent Updates',
    desc: 'Invite your top-ranked finalists in one batch and send constructive skill-gap feedback to non-selected applicants automatically.',
  },
  {
    num: '06',
    title: '24-Hour Auto-Purge & Compact History',
    meta: 'Privacy-First · Free-Tier Lean',
    desc: 'When hiring closes, HireMe preserves a tiny permanent summary and deletes raw CVs and interview transcripts after 24 hours.',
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
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#FAFAFA]/85 backdrop-blur-md border-b border-black/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-[17px] font-bold tracking-tight text-neutral-950 whitespace-nowrap shrink-0"
          >
            HireMe
          </a>

          <nav className="hidden md:flex items-center gap-7 text-[13px] font-medium text-neutral-600">
            <a href="#workflow" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#proctoring" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Proctoring
            </a>
            <a href="#agents" className="hover:text-neutral-950 transition-colors whitespace-nowrap shrink-0">
              Python Agents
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
        {/* Hero Split */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-12 lg:pt-20 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-[13px] font-medium text-neutral-500">
                Global AI Hiring Pipeline · Verified Organizations · 24h Auto-Purge
              </p>
              <h1 className="mt-4 font-display text-4xl sm:text-[48px] font-bold tracking-[-0.03em] text-neutral-950 leading-[1.07] max-w-xl">
                Shortlist your top candidates without sorting hundreds of CVs.
              </h1>
              <p className="mt-5 text-base text-neutral-600 leading-relaxed max-w-lg">
                Write role specs with AI, publish straight to Facebook and LinkedIn, parse every resume automatically, run proctored conversational interviews, and invite your top finalists from one focused workspace.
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
                <span>Worldwide remote & local hiring</span>
                <span aria-hidden="true">·</span>
                <span>No candidate sign-up required</span>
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
                  <div className="w-full h-full min-h-[340px] flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-neutral-100 to-neutral-200">
                    <FileText className="w-9 h-9 text-neutral-400 mb-3" />
                    <p className="font-display font-medium text-neutral-700">HireMe Recruiting Workspace</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Unified Quantitative Proof Strip */}
          <div className="mt-14 pt-8 border-t border-black/[0.07] grid grid-cols-2 lg:grid-cols-4 gap-8">
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                6 Stages
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Job post to final interview invite in one pipeline
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                5 Agents
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Python engines for parsing, ranking, and audit
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                24 Hours
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Automatic CV purge after hiring closes
              </p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold tracking-tight text-neutral-950 tabular-nums">
                100% Free-Tier
              </p>
              <p className="mt-1 text-[13px] text-neutral-500 leading-snug">
                Multi-key AI rotation and lean storage footprint
              </p>
            </div>
          </div>
        </section>

        {/* Asymmetric Editorial Workflow Ledger (Replaces boxy 3x2 card grid) */}
        <section id="workflow" className="bg-white border-y border-black/[0.06] py-16 lg:py-24">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              <div className="lg:col-span-4 lg:sticky lg:top-24">
                <p className="text-xs font-medium text-blue-600 mb-2">End-to-End Pipeline</p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
                  Built like a linear workflow, not a spreadsheet.
                </h2>
                <p className="mt-3 text-sm text-neutral-600 leading-relaxed">
                  Every applicant moves seamlessly from your social post link to AI CV screening, proctored chat evaluation, and final scheduling without manual data entry.
                </p>
              </div>

              <div className="lg:col-span-8 divide-y divide-black/[0.06] border-t border-b border-black/[0.06]">
                {WORKFLOW_STAGES.map((stage) => (
                  <div
                    key={stage.num}
                    className="py-6 sm:px-4 hover:bg-neutral-50/70 transition-colors flex flex-col sm:flex-row sm:items-baseline gap-3 sm:gap-8"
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
                      <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                        {stage.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Proctored Mock Interview & Proof Split */}
        <section id="proctoring" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
            <div className="lg:col-span-5">
              <div className="h-full min-h-[320px] rounded-2xl overflow-hidden border border-black/[0.07] bg-neutral-100">
                {!imgErr.interview ? (
                  <img
                    src={INTERVIEW_IMG}
                    alt="Candidate completing a focused proctored mock interview on a laptop"
                    referrerPolicy="no-referrer"
                    onError={() => setImgErr((p) => ({ ...p, interview: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[320px] flex items-center justify-center bg-neutral-100 text-neutral-500 text-sm">
                    Proctored Exam Environment
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center" id="agents">
              <p className="text-xs font-medium text-blue-600 mb-2">Python Backend Agents & Key Rotation</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-neutral-950">
                Verifiable interview integrity powered by server-side Python agents.
              </h2>
              <p className="mt-4 text-sm sm:text-base text-neutral-600 leading-relaxed">
                Five focused Python 3.11 modules handle document extraction, job specification structuring, baseline skill matching, proctoring integrity scoring, and 24-hour data compaction—backed by automatic key rotation across free-tier slots.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 pt-6 border-t border-black/[0.06]">
                <div>
                  <h3 className="font-display text-sm font-semibold text-neutral-950">
                    Real-Time Exam Telemetry
                  </h3>
                  <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                    Logs tab switches, focus losses, clipboard paste attempts, fullscreen exits, and per-answer duration automatically.
                  </p>
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-neutral-950">
                    Server-Side Key Rotation
                  </h3>
                  <p className="mt-1.5 text-sm text-neutral-600 leading-relaxed">
                    Supports Round-Robin, Least-Used, and automatic cooldown failover managed securely from the Super Admin console.
                  </p>
                </div>
              </div>

              {/* Attributable Customer Testimonial */}
              <div className="mt-8 pt-6 border-t border-black/[0.06] flex items-start gap-4" id="privacy">
                <div className="w-11 h-11 rounded-full overflow-hidden border border-black/[0.08] shrink-0 bg-neutral-100">
                  {!imgErr.avatar ? (
                    <img
                      src={AVATAR_IMG}
                      alt="Nadia Rahman, Talent Lead at Northstar Digital Dhaka"
                      referrerPolicy="no-referrer"
                      onError={() => setImgErr((p) => ({ ...p, avatar: true }))}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-neutral-600">
                      NR
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-sm text-neutral-700 leading-relaxed">
                    “We used to spend four days sorting 180 Facebook applicants in spreadsheets. With HireMe, CV extraction, skill ranking, and mock interview integrity reports narrow our pool to the top 5 in under an hour—and raw CVs purge automatically after 24 hours.”
                  </p>
                  <p className="mt-2 text-xs font-medium text-neutral-500">
                    Nadia Rahman · Talent Lead, Northstar Digital Dhaka
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-black/[0.06] py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© {new Date().getFullYear()} HireMe. Privacy-first recruitment automation.</p>
          <div className="flex items-center gap-6">
            <a href="#workflow" className="hover:text-neutral-950 transition-colors">Workflow</a>
            <a href="#proctoring" className="hover:text-neutral-950 transition-colors">Proctoring</a>
            <a href="#agents" className="hover:text-neutral-950 transition-colors">Python Agents</a>
            <a href="#privacy" className="hover:text-neutral-950 transition-colors">24h Privacy</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
