import React, { useState } from 'react';
import { ArrowRight, Check, ShieldCheck, Mail, Clock, FileText, Share2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { SUPER_ADMIN_EMAIL } from '../types';

interface LandingPageProps {
  user: User | null;
  authLoading: boolean;
  onSignIn: () => Promise<void>;
  onNavigate: (path: string) => void;
}

const HERO_IMG = '/src/assets/images/hero_hiring_workspace_1797107215141.jpg';
const INTERVIEW_IMG = '/src/assets/images/candidate_interview_studio_1797107216187.jpg';
const AVATAR_IMG = '/src/assets/images/avatar_recruiter_lead_1797107214771.jpg';

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  authLoading,
  onSignIn,
  onNavigate,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [imgErr, setImgErr] = useState<Record<string, boolean>>({});

  const isSuperAdmin =
    Boolean(user?.emailVerified) &&
    (user?.email || '').toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();

  const handlePrimaryAction = async () => {
    if (user) {
      onNavigate('/dashboard');
      return;
    }
    setAuthError('');
    setSigningIn(true);
    try {
      await onSignIn();
      onNavigate('/dashboard');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            HireMe
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#workflow" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#agents" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              AI Agents
            </a>
            <a href="#proctoring" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              Proctoring
            </a>
            <a href="#privacy" className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0">
              24h Privacy
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              disabled={signingIn || authLoading}
              onClick={handlePrimaryAction}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {user ? 'Open Dashboard' : signingIn ? 'Signing in...' : 'Start Hiring'}
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Balanced 2-Column Hero Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-10 lg:pt-16 lg:pb-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-slate-500 mb-4">
                AI Recruitment Workspace · Facebook Job Distribution · 24h Auto-Purge
              </p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-950 leading-[1.1] max-w-xl">
                Hire the right top candidates without drowning in CVs.
              </h1>
              <p className="mt-5 text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                Draft job posts with AI, publish directly to Facebook, collect resumes on your branded HireMe portal, rank applicants automatically against role skills, run proctored AI mock interviews, and email your top shortlist in one cohesive workflow.
              </p>

              {authError && (
                <p className="mt-4 text-sm text-red-700 font-medium">{authError}</p>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  disabled={signingIn || authLoading}
                  onClick={handlePrimaryAction}
                  className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>{user ? 'Go to Company Dashboard' : 'Continue with Google'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="px-5 py-3 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Super Admin Console
                  </button>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span>Built on Firebase Free Tier</span>
                <span aria-hidden="true">·</span>
                <span>Python 3.11 Backend Agents</span>
                <span aria-hidden="true">·</span>
                <span>English & বাংলা Ready</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[320px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative">
                {!imgErr.hero ? (
                  <img
                    src={HERO_IMG}
                    alt="Modern sunlit recruiting workspace reviewing candidate portfolios"
                    referrerPolicy="no-referrer"
                    onError={() => setImgErr((p) => ({ ...p, hero: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-slate-100 to-slate-200">
                    <FileText className="w-10 h-10 text-slate-400 mb-3" />
                    <p className="font-display font-semibold text-slate-700">HireMe Recruiting Workspace</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Full-width 4-column proof strip directly below Hero split */}
          <div className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8">
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">6 Stages</p>
              <p className="mt-1 text-sm text-slate-600">Job post to main interview invite in one workspace</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">5 Agents</p>
              <p className="mt-1 text-sm text-slate-600">Dedicated Python agents for parsing, ranking, and audit</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">24 Hours</p>
              <p className="mt-1 text-sm text-slate-600">Automatic CV purge after hiring closes, keeping compact history</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-950 tabular-nums">0 Storage Cost</p>
              <p className="mt-1 text-sm text-slate-600">Engineered strictly around Firebase Spark free-tier limits</p>
            </div>
          </div>
        </section>

        {/* 6-Stage End-to-End Workflow */}
        <section id="workflow" className="bg-white border-y border-slate-200 py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-blue-700 mb-2">End-to-End Hiring Pipeline</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-950">
                Every step from Facebook post to final interview invite
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
              {[
                {
                  num: '01.',
                  icon: Share2,
                  title: 'AI Job Post & Facebook Share',
                  desc: 'Describe the role in English or Bengali. HireMe drafts structured responsibilities, required skills, and an engaging Facebook post linked to your CV portal.',
                },
                {
                  num: '02.',
                  icon: FileText,
                  title: 'Instant Candidate CV Drop',
                  desc: 'Applicants clicking your Facebook link land on a fast, login-free portal. PDF, DOCX, or TXT resumes are extracted automatically into clean structured profiles.',
                },
                {
                  num: '03.',
                  icon: Check,
                  title: 'AI Skill & Responsibility Ranking',
                  desc: 'Python screening agents combine deterministic skill coverage with Gemini semantic scoring to rank every applicant from 0 to 100 with transparent reasoning.',
                },
                {
                  num: '04.',
                  icon: ShieldCheck,
                  title: 'Proctored AI Mock Interviews',
                  desc: 'Shortlisted candidates receive a dedicated exam URL. HireMe monitors tab switches, paste events, fullscreen exits, and timing while grading every answer.',
                },
                {
                  num: '05.',
                  icon: Mail,
                  title: 'Top-N Main Interview Mailer',
                  desc: 'Specify Top 5, Top 10, or any cutoff. HireMe selects your highest-ranked talent and dispatches scheduled main interview invitations immediately.',
                },
                {
                  num: '06.',
                  icon: Clock,
                  title: '24-Hour Auto-Purge & History',
                  desc: 'Once hiring closes, HireMe saves a tiny permanent summary and schedules full CV and interview removal after 24 hours to protect privacy and free-tier quotas.',
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div key={step.num} className="pt-6 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-3">
                      <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums">{step.num}</span>
                      <Icon className="w-4 h-4 text-slate-400" />
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-950">{step.title}</h3>
                    <p className="mt-2 text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Proctored Mock Interview & Python Agents Split */}
        <section id="proctoring" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-5">
              <div className="h-full min-h-[300px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {!imgErr.interview ? (
                  <img
                    src={INTERVIEW_IMG}
                    alt="Candidate completing a focused proctored mock interview on a laptop"
                    referrerPolicy="no-referrer"
                    onError={() => setImgErr((p) => ({ ...p, interview: true }))}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[300px] flex items-center justify-center bg-slate-100 text-slate-500 text-sm">
                    Proctored Exam Environment
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center" id="agents">
              <p className="text-xs font-medium text-blue-700 mb-2">Python Backend Agents & Key Rotation</p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-950">
                Structured proctoring reports backed by rotating free-tier AI pools
              </h2>
              <p className="mt-4 text-base text-slate-600 leading-relaxed">
                Instead of relying on brittle client scripts, HireMe runs five clean Python 3.11 backend agents for document extraction, job copy orchestration, candidate ranking, proctoring integrity scoring, and 24-hour retention compaction—paired with automatic server-side API key rotation across free-tier slots.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-6 pt-6 border-t border-slate-200">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-950">Exam Integrity Telemetry</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Tracks tab switches, window focus loss, clipboard paste attempts, fullscreen exits, and typing pace per answer.
                  </p>
                </div>
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-950">Super Admin Key Rotator</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    Supports Round-Robin, Least-Used, and automatic 429 cooldown failover across server-side environment key slots.
                  </p>
                </div>
              </div>

              {/* Attributable customer quote adjacent to capability claims */}
              <div className="mt-8 pt-6 border-t border-slate-200 flex items-start gap-4" id="privacy">
                <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 shrink-0 bg-slate-100">
                  {!imgErr.avatar ? (
                    <img
                      src={AVATAR_IMG}
                      alt="Nadia Rahman, Head of Talent at Northstar Systems"
                      referrerPolicy="no-referrer"
                      onError={() => setImgErr((p) => ({ ...p, avatar: true }))}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-semibold text-slate-600">
                      NR
                    </div>
                  )}
                </div>
                <div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    “We used to spend four days sorting 180 Facebook applicants in spreadsheets. With HireMe, CV extraction, skill ranking, and mock interview security reports narrow our pool to the top 5 in under an hour—and old CVs purge automatically after 24 hours.”
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Nadia Rahman · Talent Lead, Northstar Digital Dhaka
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} HireMe Recruitment SaaS. Privacy-first hiring automation.</p>
          <div className="flex items-center gap-6">
            <a href="#workflow" className="hover:text-slate-900 transition-colors">Workflow</a>
            <a href="#agents" className="hover:text-slate-900 transition-colors">Python Agents</a>
            <a href="#proctoring" className="hover:text-slate-900 transition-colors">Proctoring</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
