import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  MailCheck,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { User } from 'firebase/auth';
import { getEffectiveUserEmail, isUserEmailEffectivelyVerified } from '../lib/firebase';
import { isBootstrapAdminEmail, type StaffRole } from '../types';

interface LandingPageProps {
  user: User | null;
  isSuperAdmin?: boolean;
  staffRole?: StaffRole | null;
  authLoading: boolean;
  authError?: string;
  onSignIn: () => Promise<void>;
  onNavigate: (path: string) => void;
}

const LANDING_COPY = {
    navWorkflow: 'Workflow',
    navScreening: 'Screening',
    navProctoring: 'Proctoring',
    navPrivacy: 'Privacy',
    navActionSignedIn: 'Open Workspace',
    navActionSignIn: 'Launch Workspace',
    navActionBusy: 'Signing in...',
    heroTitle: 'Turn hundreds of unorganized resumes into ranked finalists in minutes.',
    heroSub:
      'HireMe automates the slowest parts of recruitment: drafting social-ready job posts, parsing PDF and DOCX resumes without candidate logins, running two-stage AI ranking, proctoring mock exams, and clearing sensitive applicant files 24 hours after you hire.',
    ctaSignedIn: 'Open HR Workspace',
    ctaSignIn: 'Continue with Google',
    superAdmin: 'Super Admin',
    trustMeta: ['Zero candidate sign-up', 'OCR scanned PDF parsing', '24-hour automatic purge'],
    previewRole: 'Senior Product Engineer · Hybrid',
    previewTabs: [
      { id: 'screening' as const, label: 'AI Screening' },
      { id: 'proctoring' as const, label: 'Exam Integrity' },
      { id: 'mailer' as const, label: 'Finalist Mail' },
    ],
    previewSampleApplicants: [
      {
        rank: '01',
        name: 'Nadia Rahman',
        meta: '5 yrs · React, TypeScript, PostgreSQL',
        score: '94',
        state: 'Shortlisted',
      },
      {
        rank: '02',
        name: 'Tanvir Hasan',
        meta: '4 yrs · Node.js, Firebase, System Design',
        score: '89',
        state: 'Shortlisted',
      },
      {
        rank: '03',
        name: 'Farhana Kabir',
        meta: '3 yrs · Frontend Architecture, REST APIs',
        score: '76',
        state: 'In Review',
      },
    ],
    previewExamPrompt: 'How do you guarantee idempotent job applications under heavy concurrent traffic?',
    previewExamReply:
      'Enforce a composite application key per candidate email and role inside a transactional write backed by server-side validation.',
    previewTelemetry: [
      { label: 'Tab Switches', value: '0' },
      { label: 'Paste Blocks', value: '0' },
      { label: 'Focus Shifts', value: '0' },
      { label: 'Integrity', value: '98%' },
    ],
    previewMailRows: [
      {
        name: 'Nadia Rahman',
        email: 'nadia.r@example.com',
        template: 'Final Interview Invitation',
        status: 'Queued for Top Finalist',
      },
      {
        name: 'Tanvir Hasan',
        email: 'tanvir.h@example.com',
        template: 'Final Interview Invitation',
        status: 'Queued for Top Finalist',
      },
      {
        name: 'Farhana Kabir',
        email: 'farhana.k@example.com',
        template: 'Transparent Skill Feedback',
        status: 'Polite Skill Note Ready',
      },
    ],
    previewFooter: {
      screening: 'Two-stage screening filters noise locally before semantic scoring.',
      proctoring: 'Tab, focus, fullscreen, and paste logs attach automatically on submit.',
      mailer: 'Dispatches finalist invites and triggers your 24-hour privacy schedule.',
    },
    pipelineTitle: 'One guided hiring pipeline from job brief to final offer.',
    pipelineSub:
      'Instead of juggling email threads, spreadsheets, and manual test links, HR steers five structured stages inside a single console.',
    pipelineSteps: [
      {
        num: '01',
        title: 'AI Job Studio',
        short: 'Draft & Share',
        hrAction: 'Enter a role title, required skills, and hiring targets.',
        systemAuto:
          'Drafts a structured specification, generates a share-ready Facebook post, and activates your public application link.',
      },
      {
        num: '02',
        title: 'Zero-Login CV Drop',
        short: 'Collect & Parse',
        hrAction: 'Share your application link anywhere candidates browse.',
        systemAuto:
          'Accepts PDF and DOCX resumes without forcing candidate accounts, extracts clean text (including scanned PDF OCR), and blocks duplicates.',
      },
      {
        num: '03',
        title: 'Two-Stage AI Screening',
        short: 'Filter & Rank',
        hrAction: 'Close CV intake and click Run AI Screening once.',
        systemAuto:
          'Evaluates minimum requirements first, then scores top applicants by skill depth, experience, and role relevance.',
      },
      {
        num: '04',
        title: 'Proctored Mock Assessments',
        short: 'Verify Skill',
        hrAction: 'Invite shortlisted applicants to a scheduled assessment window.',
        systemAuto:
          'Delivers adaptive follow-up questions in fullscreen mode while tracking tab switches, focus changes, and copy-paste attempts.',
      },
      {
        num: '05',
        title: 'Finalist Mail & 24h Purge',
        short: 'Invite & Archive',
        hrAction: 'Select your top finalists and confirm interview invitations.',
        systemAuto:
          'Emails final invitations and transparent feedback notes, locks a compact audit record, and clears raw CVs after 24 hours.',
      },
    ],
    comparisonHeading: 'Built to eliminate manual recruiting drag',
    comparisonSub: 'Every step replaces ad-hoc spreadsheets and inbox clutter with verifiable, repeatable workflow states.',
    comparisonRows: [
      {
        area: 'Intake & Parsing',
        manual: 'Downloading attachments from email and re-typing candidate details into sheets.',
        hireme: 'Public CV drop link auto-fills structured fields and runs OCR on scanned PDFs.',
      },
      {
        area: 'Shortlisting',
        manual: 'Skimming hundreds of resumes inconsistently over several days.',
        hireme: 'Deterministic qualification filter paired with objective AI scorecards.',
      },
      {
        area: 'Candidate Vetting',
        manual: 'Unproctored take-home links with no visibility into how answers were written.',
        hireme: 'Timed adaptive assessments with verified browser integrity metrics.',
      },
      {
        area: 'Data Hygiene',
        manual: 'Personal candidate resumes sitting unprotected in shared folders forever.',
        hireme: 'Automated 24-hour privacy purge leaves only a lightweight hiring summary.',
      },
    ],
    proctoringCardTitle: 'Proctoring built for fairness, not friction.',
    proctoringCardBody:
      'Candidates complete timed assessments in a calm, distraction-free workspace. Drafts auto-save locally if their network flickers, while recruiters receive clean turn-by-turn integrity metrics and rubric feedback.',
    proctoringPoints: [
      'Adaptive follow-up questions tailored to prior answers',
      'Fullscreen guard with tab, focus, and paste counters',
      'Printable one-page executive candidate scorecard',
    ],
    privacyCardTitle: 'Privacy-first architecture with real status transparency.',
    privacyCardBody:
      'Applicants can inspect live hiring progress anytime via their application tracking link—reducing "any update?" emails—while completed cycles clear personal files automatically after 24 hours.',
    privacyPoints: [
      'Live candidate status link without creating passwords',
      'Permanent hiring audit log without storing raw personal CVs',
      'Dedicated Gmail SMTP or platform mail dispatch controls',
    ],
    closingTitle: 'Run your next hiring cycle in a single afternoon.',
    closingSub: 'Sign in with your Google Workspace account to launch your company dashboard and publish your first role.',
    closingCtaSignedIn: 'Open Workspace',
    closingCtaSignIn: 'Launch Workspace',
} as const;

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  isSuperAdmin: isSuperAdminProp,
  staffRole,
  authLoading,
  authError: externalAuthError,
  onSignIn,
  onNavigate,
}) => {
  const [previewMode, setPreviewMode] = useState<'screening' | 'proctoring' | 'mailer'>('screening');
  const [activePipelineIdx, setActivePipelineIdx] = useState<number>(0);
  const [signingIn, setSigningIn] = useState(false);
  const [localAuthError, setLocalAuthError] = useState('');
  const shouldReduceMotion = useReducedMotion();

  const displayedAuthError = localAuthError || externalAuthError || '';
  const copyText = LANDING_COPY;
  const activeStep = copyText.pipelineSteps[activePipelineIdx] || copyText.pipelineSteps[0];

  const isSuperAdmin =
    isUserEmailEffectivelyVerified(user) &&
    (Boolean(staffRole) || (isSuperAdminProp ?? isBootstrapAdminEmail(getEffectiveUserEmail(user))));
  const adminBtnLabel = staffRole === 'moderator' ? 'Moderation Panel' : copyText.superAdmin;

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

  const revealMotion = shouldReduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        whileInView: { opacity: 1, y: 0 },
        viewport: { once: true, amount: 0.16 },
        transition: { duration: 0.42, ease: [0.16, 1, 0.3, 1] as const },
      };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-zinc-900 flex flex-col">
      {/* Strict 3-Zone Top Navigation Contract */}
      <header className="sticky top-0 z-30 bg-[#F7F8FA]/90 backdrop-blur-md border-b border-zinc-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2.5 font-display text-[17px] font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-blue-700 text-xs font-bold text-white shadow-xs">
              H
            </span>
            <span>HireMe</span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium text-zinc-600">
            <a href="#workflow" className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0">
              {copyText.navWorkflow}
            </a>
            <a href="#screening" className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0">
              {copyText.navScreening}
            </a>
            <a href="#proctoring" className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0">
              {copyText.navProctoring}
            </a>
            <a href="#privacy" className="hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0">
              {copyText.navPrivacy}
            </a>
          </nav>

          <button
            type="button"
            disabled={signingIn || authLoading}
            onClick={() => void handlePrimaryAction()}
            className="saas-btn-primary px-4 py-2 text-[13px] whitespace-nowrap shrink-0"
          >
            {user
              ? copyText.navActionSignedIn
              : signingIn
                ? copyText.navActionBusy
                : copyText.navActionSignIn}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split with Architectural Grid Backdrop & Interactive Workspace Preview */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 saas-hero-grid [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,#000_60%,transparent_100%)]"
          />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <motion.div
              className="lg:col-span-6 flex flex-col justify-center"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.48, ease: [0.16, 1, 0.3, 1] }}
            >
              <h1 className="font-display text-[34px] sm:text-[44px] lg:text-[50px] font-extrabold tracking-[-0.03em] text-zinc-950 leading-[1.07] max-w-xl">
                {copyText.heroTitle}
              </h1>
              <p className="mt-5 text-[15px] sm:text-base text-zinc-600 leading-relaxed max-w-lg">
                {copyText.heroSub}
              </p>

              {displayedAuthError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 font-medium"
                >
                  {displayedAuthError}
                </p>
              )}

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={signingIn || authLoading}
                  onClick={() => void handlePrimaryAction()}
                  className="saas-btn-accent px-5 py-2.5 text-sm whitespace-nowrap shrink-0"
                >
                  <span>{user ? copyText.ctaSignedIn : copyText.ctaSignIn}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="saas-btn-secondary px-4 py-2.5 text-sm whitespace-nowrap shrink-0"
                  >
                    <span>{adminBtnLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
                  </button>
                )}
              </div>

              <div className="mt-8 pt-5 border-t border-zinc-200/80">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-zinc-500 font-medium">
                  <span>{copyText.trustMeta[0]}</span>
                  <span aria-hidden="true" className="text-zinc-300">
                    ·
                  </span>
                  <span>{copyText.trustMeta[1]}</span>
                  <span aria-hidden="true" className="text-zinc-300">
                    ·
                  </span>
                  <span>{copyText.trustMeta[2]}</span>
                </div>
              </div>
            </motion.div>

            {/* Animated Interactive Product Preview */}
            <motion.div
              className="lg:col-span-6 flex"
              initial={shouldReduceMotion ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="w-full saas-surface rounded-xl overflow-hidden flex flex-col justify-between shadow-[0_14px_40px_-24px_rgba(15,23,42,0.22)]">
                <div className="px-5 py-3.5 border-b border-zinc-200/80 bg-slate-50/90 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <p className="text-xs font-semibold text-zinc-900 truncate">{copyText.previewRole}</p>
                  </div>

                  <div className="inline-flex items-center p-0.5 bg-zinc-200/75 rounded-lg shrink-0">
                    {copyText.previewTabs.map((tab) => {
                      const active = previewMode === tab.id;
                      const TabIcon =
                        tab.id === 'screening' ? FileText : tab.id === 'proctoring' ? ShieldCheck : MailCheck;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setPreviewMode(tab.id)}
                          className={`relative inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                            active ? 'text-zinc-950' : 'text-zinc-600 hover:text-zinc-950'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="heroPreviewTab"
                              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              className="absolute inset-0 bg-white rounded-md shadow-2xs"
                            />
                          )}
                          <TabIcon className="w-3 h-3 relative z-10" />
                          <span className="relative z-10">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="min-h-[252px] flex flex-col justify-between bg-white">
                  <AnimatePresence mode="wait">
                    {previewMode === 'screening' ? (
                      <motion.div
                        key="screening"
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="divide-y divide-zinc-200/70 flex-1"
                      >
                        {copyText.previewSampleApplicants.map((row) => (
                          <div
                            key={row.rank}
                            className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-zinc-50/80 transition-colors"
                          >
                            <div className="flex items-baseline gap-3.5 min-w-0">
                              <span className="font-mono text-xs font-semibold text-zinc-500 tabular-nums shrink-0">
                                {row.rank}
                              </span>
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold text-zinc-950 truncate">{row.name}</p>
                                <p className="text-xs text-zinc-500 truncate mt-0.5">{row.meta}</p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="font-mono text-sm font-bold text-zinc-950 tabular-nums">
                                {row.score}%
                              </p>
                              <p
                                className={`text-xs font-semibold mt-0.5 ${
                                  row.state === 'Shortlisted' ? 'text-zinc-950' : 'text-zinc-500'
                                }`}
                              >
                                {row.state}
                              </p>
                            </div>
                          </div>
                        ))}
                      </motion.div>
                    ) : previewMode === 'proctoring' ? (
                      <motion.div
                        key="proctoring"
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="p-5 space-y-4 flex-1 flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          <div className="rounded-xl bg-zinc-50 px-4 py-3 border border-zinc-200/80">
                            <p className="text-xs font-semibold text-zinc-600 mb-1">Adaptive Prompt</p>
                            <p className="text-[13px] text-zinc-950 leading-relaxed">{copyText.previewExamPrompt}</p>
                          </div>
                          <div className="rounded-xl bg-zinc-950 text-white px-4 py-3 ml-6">
                            <p className="text-[13px] leading-relaxed text-zinc-100">{copyText.previewExamReply}</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 saas-grid-frame rounded-xl overflow-hidden gap-px">
                          {copyText.previewTelemetry.map((metric) => (
                            <div key={metric.label} className="bg-white px-3 py-2.5">
                              <p className="text-xs text-zinc-500 truncate">{metric.label}</p>
                              <p className="mt-0.5 font-mono text-sm font-bold text-zinc-950 tabular-nums">
                                {metric.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="mailer"
                        initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="divide-y divide-zinc-200/70 flex-1"
                      >
                        {copyText.previewMailRows.map((mail) => (
                          <div key={mail.email} className="px-5 py-4 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold text-zinc-950 truncate">{mail.name}</p>
                              <p className="text-xs text-zinc-500 truncate mt-0.5">{mail.template}</p>
                            </div>
                            <span className="text-xs font-semibold text-zinc-900 shrink-0">{mail.status}</span>
                          </div>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="px-5 py-3 border-t border-zinc-200/80 bg-zinc-50/90 flex items-center justify-between text-xs text-zinc-600">
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="truncate">{copyText.previewFooter[previewMode]}</span>
                  </span>
                </div>
              </div>
            </motion.div>
          </div>
          </div>
        </section>

        {/* Interactive 5-Stage Automated Pipeline */}
        <section id="workflow" className="bg-white border-y border-zinc-200/80 py-16 lg:py-20">
          <motion.div {...revealMotion} className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-[32px] font-bold tracking-tight text-zinc-950">
                {copyText.pipelineTitle}
              </h2>
              <p className="mt-3 text-sm sm:text-[15px] text-zinc-600 leading-relaxed">
                {copyText.pipelineSub}
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-2">
                {copyText.pipelineSteps.map((step, idx) => {
                  const isActive = idx === activePipelineIdx;
                  return (
                    <button
                      key={step.num}
                      type="button"
                      onClick={() => setActivePipelineIdx(idx)}
                      className={`w-full text-left px-4 py-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                        isActive
                          ? 'bg-blue-50/80 border-blue-700/40 text-zinc-950 shadow-xs'
                          : 'bg-white border-zinc-200/80 text-zinc-600 hover:bg-slate-50 hover:text-zinc-950'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-md ${
                            isActive ? 'bg-blue-700 text-white' : 'bg-zinc-100 text-zinc-500'
                          }`}
                        >
                          {step.num}
                        </span>
                        <span className="text-sm font-semibold truncate">{step.title}</span>
                      </div>
                      <span className={`text-xs font-medium shrink-0 ${isActive ? 'text-blue-800' : 'text-zinc-500'}`}>
                        {step.short}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7 saas-surface rounded-xl p-6 sm:p-8 min-h-[270px] flex flex-col justify-between bg-[#F7F8FA]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeStep.num}
                    initial={shouldReduceMotion ? false : { opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={shouldReduceMotion ? undefined : { opacity: 0, x: -8 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-6"
                  >
                    <div className="flex items-center justify-between gap-4 border-b border-zinc-200/80 pb-4">
                      <div>
                        <p className="font-mono text-xs font-semibold text-zinc-500">Stage {activeStep.num}</p>
                        <h3 className="mt-1 font-display text-xl font-bold text-zinc-950">{activeStep.title}</h3>
                      </div>
                      <span className="text-xs font-semibold text-zinc-500">{activeStep.short}</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                      <div>
                        <p className="text-xs font-semibold text-zinc-500 mb-2 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-zinc-700" />
                          <span>What HR Does</span>
                        </p>
                        <p className="text-sm text-zinc-800 leading-relaxed">{activeStep.hrAction}</p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-zinc-950 mb-2 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-zinc-950" />
                          <span>What HireMe Automates</span>
                        </p>
                        <p className="text-sm text-zinc-800 leading-relaxed">{activeStep.systemAuto}</p>
                      </div>
                    </div>
                  </motion.div>
                </AnimatePresence>

                <div className="pt-6 mt-6 border-t border-zinc-200/80 flex items-center justify-between text-xs text-zinc-500">
                  <span>Click any stage to inspect automation handoffs</span>
                  <span className="font-mono tabular-nums text-zinc-800 font-semibold">
                    {activePipelineIdx + 1} / {copyText.pipelineSteps.length}
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Asymmetric Bento: Manual Drag vs Automated Pipeline + Proctoring + Privacy */}
        <section id="screening" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20 space-y-6">
          <motion.div {...revealMotion} className="saas-surface rounded-xl overflow-hidden">
            <div className="px-6 py-6 sm:px-8 border-b border-zinc-200/80">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-950">
                {copyText.comparisonHeading}
              </h2>
              <p className="mt-1.5 text-sm text-zinc-600">{copyText.comparisonSub}</p>
            </div>
            <div className="divide-y divide-zinc-200/70">
              {copyText.comparisonRows.map((row) => (
                <div
                  key={row.area}
                  className="px-6 py-4 sm:px-8 grid grid-cols-1 md:grid-cols-12 gap-3 md:gap-6 items-start hover:bg-zinc-50/70 transition-colors"
                >
                  <div className="md:col-span-3">
                    <p className="text-sm font-semibold text-zinc-950">{row.area}</p>
                  </div>
                  <div className="md:col-span-4 text-xs sm:text-[13px] text-zinc-500 leading-relaxed">
                    {row.manual}
                  </div>
                  <div className="md:col-span-5 text-xs sm:text-[13px] font-medium text-zinc-900 leading-relaxed flex items-start gap-2">
                    <Check className="w-4 h-4 text-zinc-950 shrink-0 mt-0.5" />
                    <span>{row.hireme}</span>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            <motion.div
              {...revealMotion}
              id="proctoring"
              className="md:col-span-6 saas-surface saas-card-interactive rounded-xl p-6 sm:p-8 flex flex-col justify-between"
            >
              <div>
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white mb-4 shadow-xs">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-zinc-950">
                  {copyText.proctoringCardTitle}
                </h3>
                <p className="mt-2.5 text-sm text-zinc-600 leading-relaxed">{copyText.proctoringCardBody}</p>
              </div>
              <ul className="mt-6 pt-5 border-t border-zinc-200/80 space-y-2.5">
                {copyText.proctoringPoints.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5 text-[13px] text-zinc-800">
                    <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </motion.div>

            <motion.div
              {...revealMotion}
              id="privacy"
              className="md:col-span-6 saas-surface saas-card-interactive rounded-xl p-6 sm:p-8 flex flex-col justify-between"
            >
              <div>
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80 mb-4">
                  <Lock className="w-5 h-5" />
                </div>
                <h3 className="font-display text-lg sm:text-xl font-bold text-zinc-950">
                  {copyText.privacyCardTitle}
                </h3>
                <p className="mt-2.5 text-sm text-zinc-600 leading-relaxed">{copyText.privacyCardBody}</p>
              </div>
              <ul className="mt-6 pt-5 border-t border-zinc-200/80 space-y-2.5">
                {copyText.privacyPoints.map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5 text-[13px] text-zinc-800">
                    <Clock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </div>
        </section>

        {/* Closing Conversion Band */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 lg:pb-20">
          <motion.div
            {...revealMotion}
            className="rounded-xl bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white px-6 py-10 sm:px-10 sm:py-12 flex flex-col sm:flex-row sm:items-center justify-between gap-6 shadow-[0_18px_40px_-24px_rgba(15,23,42,0.5)]"
          >
            <div className="max-w-lg">
              <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white">
                {copyText.closingTitle}
              </h2>
              <p className="mt-2 text-sm text-zinc-300 leading-relaxed">{copyText.closingSub}</p>
            </div>
            <button
              type="button"
              disabled={signingIn || authLoading}
              onClick={() => void handlePrimaryAction()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-zinc-950 bg-white rounded-lg hover:bg-zinc-200 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <span>{user ? copyText.closingCtaSignedIn : copyText.closingCtaSignIn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </motion.div>
        </section>
      </main>

      <footer className="bg-white border-t border-zinc-200/80 py-7">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500">
          <p>© {new Date().getFullYear()} HireMe.</p>
          <div className="flex items-center gap-6">
            <a href="#workflow" className="hover:text-zinc-950 transition-colors whitespace-nowrap">
              {copyText.navWorkflow}
            </a>
            <a href="#screening" className="hover:text-zinc-950 transition-colors whitespace-nowrap">
              {copyText.navScreening}
            </a>
            <a href="#proctoring" className="hover:text-zinc-950 transition-colors whitespace-nowrap">
              {copyText.navProctoring}
            </a>
            <a href="#privacy" className="hover:text-zinc-950 transition-colors whitespace-nowrap">
              {copyText.navPrivacy}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
