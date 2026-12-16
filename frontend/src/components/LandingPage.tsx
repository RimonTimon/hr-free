import React, { useState } from 'react';
import { ArrowRight, ArrowUpRight, CheckCircle2, FileText, ShieldCheck } from 'lucide-react';
import type { User } from 'firebase/auth';
import { getEffectiveUserEmail, isUserEmailEffectivelyVerified } from '../lib/firebase';
import { isBootstrapAdminEmail, type LanguageCode, type StaffRole } from '../types';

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
  en: {
    navCapabilities: 'Capabilities',
    navProctoring: 'Proctoring',
    navPrivacy: 'Privacy',
    navActionSignedIn: 'Open Workspace',
    navActionSignIn: 'Start Hiring',
    navActionBusy: 'Signing in...',
    heroTitle: 'Shortlist top candidates without sorting hundreds of CVs.',
    heroSub:
      'Publish roles, rank incoming resumes automatically, run proctored mock interviews, and invite finalists from one workspace.',
    ctaSignedIn: 'Go to Workspace',
    ctaSignIn: 'Continue with Google',
    superAdmin: 'Super Admin',
    trustMeta: ['No candidate sign-up', '24h CV auto-purge'],
    previewTabScreening: 'CV Ranking',
    previewTabProctoring: 'Exam Integrity',
    previewRole: 'Full-Stack Engineer · Remote',
    previewSampleApplicants: [
      {
        rank: '#1',
        name: 'Nadia Rahman',
        meta: '5 yrs · React, Python, PostgreSQL',
        score: '94%',
        state: 'Shortlisted',
      },
      {
        rank: '#2',
        name: 'Tanvir Hasan',
        meta: '4 yrs · TypeScript, Node.js, Firebase',
        score: '89%',
        state: 'Shortlisted',
      },
      {
        rank: '#3',
        name: 'Farhana Kabir',
        meta: '3 yrs · React, Tailwind, REST APIs',
        score: '76%',
        state: 'In Review',
      },
    ],
    previewExamPrompt: 'Explain how you would prevent duplicate job submissions under concurrent traffic.',
    previewExamReply:
      'Use an idempotency key per candidate email and role inside a transactional write, backed by server validation.',
    previewTelemetry: [
      { label: 'Tab Switches', value: '0' },
      { label: 'Paste Blocks', value: '0' },
      { label: 'Focus Losses', value: '0' },
      { label: 'Integrity', value: '98%' },
    ],
    pillars: [
      {
        id: 'capabilities',
        num: '01',
        title: 'Direct CV Intake & AI Ranking',
        desc: 'Share a clean apply link where candidates drop PDF or DOCX resumes without signing up, then rank everyone by skill and role fit.',
      },
      {
        id: 'proctoring',
        num: '02',
        title: 'Proctored Adaptive Mock Exams',
        desc: 'Shortlisted applicants receive private interview links with adaptive follow-up questions plus live tab, focus, and paste tracking.',
      },
      {
        id: 'privacy',
        num: '03',
        title: 'Finalist Mailer & 24h Auto-Purge',
        desc: 'Send interview invites to top scorers, transparent skill feedback to others, and automatically erase raw CVs 24 hours after closing.',
      },
    ],
    closingTitle: 'Ready to review your next shortlist?',
    closingSub: 'Launch a hiring pipeline in minutes using your Google workspace account.',
    closingCtaSignedIn: 'Open Workspace',
    closingCtaSignIn: 'Start Hiring',
  },
  bn: {
    navCapabilities: 'সুবিধাসমূহ',
    navProctoring: 'প্রোক্টরিং',
    navPrivacy: 'প্রাইভেসি',
    navActionSignedIn: 'ওয়ার্কস্পেস খুলুন',
    navActionSignIn: 'শুরু করুন',
    navActionBusy: 'সাইন ইন হচ্ছে...',
    heroTitle: 'শত শত সিভি হাতে না ঘেঁটেই সেরা প্রার্থী বাছাই করুন।',
    heroSub:
      'জব পাবলিশ করুন, এআই দিয়ে সিভি র‍্যাংক করুন, প্রোক্টরড মক ইন্টারভিউ নিন এবং টপ প্রার্থীদের এক জায়গা থেকেই ইনভাইট পাঠান।',
    ctaSignedIn: 'ওয়ার্কস্পেসে যান',
    ctaSignIn: 'গুগল দিয়ে শুরু করুন',
    superAdmin: 'সুপার এডমিন',
    trustMeta: ['প্রার্থীর সাইন-আপ লাগবে না', '২৪ ঘন্টায় সিভি অটো-রিমুভ'],
    previewTabScreening: 'সিভি র‍্যাংকিং',
    previewTabProctoring: 'এক্সাম প্রোক্টরিং',
    previewRole: 'ফুল-স্ট্যাক ইঞ্জিনিয়ার · রিমোট',
    previewSampleApplicants: [
      {
        rank: '#1',
        name: 'নাদিয়া রহমান',
        meta: '৫ বছর · React, Python, PostgreSQL',
        score: '94%',
        state: 'Shortlisted',
      },
      {
        rank: '#2',
        name: 'তানভীর হাসান',
        meta: '৪ বছর · TypeScript, Node.js, Firebase',
        score: '89%',
        state: 'Shortlisted',
      },
      {
        rank: '#3',
        name: 'ফারহানা কবির',
        meta: '৩ বছর · React, Tailwind, REST APIs',
        score: '76%',
        state: 'In Review',
      },
    ],
    previewExamPrompt: 'একসাথে অনেক আবেদন এলে ডুপ্লিকেট সাবমিশন কীভাবে প্রতিরোধ করবেন?',
    previewExamReply:
      'প্রতিটি প্রার্থী ও রোলের জন্য ইউনিক কী ব্যবহার করে ট্রানজ্যাকশনাল রাইট এবং সার্ভার-সাইড ভ্যালিডেশন প্রয়োগ করবো।',
    previewTelemetry: [
      { label: 'Tab Switches', value: '0' },
      { label: 'Paste Blocks', value: '0' },
      { label: 'Focus Losses', value: '0' },
      { label: 'Integrity', value: '98%' },
    ],
    pillars: [
      {
        id: 'capabilities',
        num: '01',
        title: 'সরাসরি সিভি সংগ্রহ ও এআই র‍্যাংকিং',
        desc: 'প্রার্থীরা কোনো একাউন্ট ছাড়াই পোর্টাল লিংকে PDF বা DOCX সিভি জমা দেবে, আর সিস্টেম দক্ষতা অনুযায়ী র‍্যাংক তৈরি করবে।',
      },
      {
        id: 'proctoring',
        num: '02',
        title: 'প্রোক্টরড অ্যাডাপ্টিভ মক ইন্টারভিউ',
        desc: 'শর্টলিস্টেড প্রার্থীদের প্রাইভেট এক্সাম লিংক পাঠান—যেখানে উত্তরের ওপর ভিত্তি করে প্রশ্ন হবে এবং ট্যাব/পেস্ট লগ থাকবে।',
      },
      {
        id: 'privacy',
        num: '03',
        title: 'টপ-এন মেইলার ও ২৪ ঘন্টায় অটো-রিমুভ',
        desc: 'টপ প্রার্থীদের ইন্টারভিউ ইনভাইট, অন্যদের স্কিল ফিডব্যাক পাঠান এবং হায়ারিং শেষের ২৪ ঘন্টা পর সব সিভি স্বয়ংক্রিয়ভাবে মুছে ফেলুন।',
      },
    ],
    closingTitle: 'পরবর্তী শর্টলিস্ট তৈরি করতে প্রস্তুত?',
    closingSub: 'আপনার গুগল একাউন্ট দিয়ে কয়েক মিনিটেই প্রথম হায়ারিং পাইপলাইন চালু করুন।',
    closingCtaSignedIn: 'ওয়ার্কস্পেস খুলুন',
    closingCtaSignIn: 'এখনই শুরু করুন',
  },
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
  const [lang, setLang] = useState<LanguageCode>('en');
  const [previewMode, setPreviewMode] = useState<'screening' | 'proctoring'>('screening');
  const [signingIn, setSigningIn] = useState(false);
  const [localAuthError, setLocalAuthError] = useState('');
  const displayedAuthError = localAuthError || externalAuthError || '';
  const copyText = LANDING_COPY[lang];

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

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-neutral-900 flex flex-col">
      {/* Strict 3-Zone Top Navigation Contract */}
      <header className="sticky top-0 z-30 bg-[#FAFAFA]/90 backdrop-blur-md border-b border-black/[0.06]">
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

          <nav className="hidden md:flex items-center gap-8 text-[13px] font-medium text-neutral-600">
            <a
              href="#capabilities"
              className="hover:text-neutral-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {copyText.navCapabilities}
            </a>
            <a
              href="#proctoring"
              className="hover:text-neutral-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {copyText.navProctoring}
            </a>
            <a
              href="#privacy"
              className="hover:text-neutral-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              {copyText.navPrivacy}
            </a>
          </nav>

          <button
            type="button"
            disabled={signingIn || authLoading}
            onClick={() => void handlePrimaryAction()}
            className="px-4 py-2 text-[13px] font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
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
        {/* Hero Split with Interactive Product Preview */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 lg:pt-20 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <h1 className="font-display text-[36px] sm:text-[46px] lg:text-[52px] font-bold tracking-[-0.03em] text-neutral-950 leading-[1.06] max-w-xl">
                {copyText.heroTitle}
              </h1>
              <p className="mt-4 text-[15px] sm:text-base text-neutral-600 leading-relaxed max-w-lg">
                {copyText.heroSub}
              </p>

              {displayedAuthError && (
                <p className="mt-4 rounded-lg border border-red-200 bg-red-50/80 px-3.5 py-2.5 text-xs text-red-700 font-medium">
                  {displayedAuthError}
                </p>
              )}

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={signingIn || authLoading}
                  onClick={() => void handlePrimaryAction()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-neutral-950 rounded-lg hover:bg-neutral-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <span>{user ? copyText.ctaSignedIn : copyText.ctaSignIn}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-neutral-700 hover:text-neutral-950 rounded-lg border border-black/[0.09] bg-white hover:bg-neutral-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{adminBtnLabel}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                )}
              </div>

              <div className="mt-7 pt-5 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500">
                  <span>{copyText.trustMeta[0]}</span>
                  <span aria-hidden="true">·</span>
                  <span>{copyText.trustMeta[1]}</span>
                </div>

                <div className="inline-flex items-center p-0.5 bg-black/[0.05] rounded-md shrink-0">
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      lang === 'en' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-900'
                    }`}
                  >
                    EN
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('bn')}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      lang === 'bn' ? 'bg-white text-neutral-950 shadow-2xs' : 'text-neutral-500 hover:text-neutral-900'
                    }`}
                  >
                    বাং
                  </button>
                </div>
              </div>
            </div>

            {/* Interactive Product Preview Surface */}
            <div className="lg:col-span-6 flex">
              <div className="w-full saas-surface rounded-2xl overflow-hidden flex flex-col justify-between">
                <div className="px-5 py-3.5 border-b border-black/[0.06] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-neutral-900 truncate">{copyText.previewRole}</p>
                  </div>

                  <div className="inline-flex items-center p-0.5 bg-black/[0.05] rounded-lg shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewMode('screening')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        previewMode === 'screening'
                          ? 'bg-white text-neutral-950 shadow-2xs'
                          : 'text-neutral-600 hover:text-neutral-950'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      <span>{copyText.previewTabScreening}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewMode('proctoring')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        previewMode === 'proctoring'
                          ? 'bg-white text-neutral-950 shadow-2xs'
                          : 'text-neutral-600 hover:text-neutral-950'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>{copyText.previewTabProctoring}</span>
                    </button>
                  </div>
                </div>

                {previewMode === 'screening' ? (
                  <div className="divide-y divide-black/[0.05] flex-1">
                    {copyText.previewSampleApplicants.map((row) => (
                      <div
                        key={row.rank}
                        className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-neutral-50/70 transition-colors"
                      >
                        <div className="flex items-baseline gap-3.5 min-w-0">
                          <span className="font-mono text-xs font-semibold text-neutral-400 tabular-nums shrink-0">
                            {row.rank}
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-neutral-950 truncate">{row.name}</p>
                            <p className="text-xs text-neutral-500 truncate mt-0.5">{row.meta}</p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-sm font-semibold text-neutral-950 tabular-nums">
                            {row.score}
                          </p>
                          <p
                            className={`text-[11px] font-medium mt-0.5 ${
                              row.state === 'Shortlisted' ? 'text-emerald-700' : 'text-neutral-500'
                            }`}
                          >
                            {row.state}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-5 space-y-4 flex-1 flex flex-col justify-between bg-white">
                    <div className="space-y-3">
                      <div className="rounded-xl border border-black/[0.06] bg-[#FAFAFA] p-3.5">
                        <p className="text-[11px] font-medium text-neutral-400 mb-1">Adaptive Prompt</p>
                        <p className="text-[13px] text-neutral-900 leading-relaxed">{copyText.previewExamPrompt}</p>
                      </div>
                      <div className="rounded-xl bg-neutral-950 text-white p-3.5 ml-6">
                        <p className="text-[13px] leading-relaxed text-neutral-100">{copyText.previewExamReply}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 saas-grid-frame rounded-xl overflow-hidden gap-px">
                      {copyText.previewTelemetry.map((metric) => (
                        <div key={metric.label} className="bg-white px-3 py-2.5">
                          <p className="text-[11px] text-neutral-500 truncate">{metric.label}</p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-neutral-950 tabular-nums">
                            {metric.value}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="px-5 py-3 border-t border-black/[0.06] bg-[#FAFAFA] flex items-center justify-between text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span className="truncate">
                      {previewMode === 'screening'
                        ? lang === 'en'
                          ? 'Ranked by skills, scope, and years of experience'
                          : 'স্কিল ও অভিজ্ঞতা অনুযায়ী স্বয়ংক্রিয় র‍্যাংকিং'
                        : lang === 'en'
                          ? 'Tab, paste, and focus logs verified on submission'
                          : 'সাবমিশনের সাথে ট্যাব, পেস্ট ও ফোকাস রিপোর্ট সংযুক্ত'}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities — 3 Clean Outcome Blocks */}
        <section id="capabilities" className="bg-white border-y border-black/[0.06]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/[0.06]">
              {copyText.pillars.map((pillar) => (
                <div key={pillar.id} id={pillar.id === 'capabilities' ? undefined : pillar.id} className="py-10 md:px-7 first:md:pl-0 last:md:pr-0">
                  <p className="font-mono text-xs font-medium text-neutral-400 tabular-nums">
                    {pillar.num}
                  </p>
                  <h2 className="mt-2.5 font-display text-lg font-semibold tracking-tight text-neutral-950">
                    {pillar.title}
                  </h2>
                  <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
                    {pillar.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Closing Conversion Band */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-16">
          <div className="rounded-2xl bg-neutral-950 text-white px-6 py-9 sm:px-10 sm:py-11 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="max-w-lg">
              <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-white">
                {copyText.closingTitle}
              </h2>
              <p className="mt-2 text-sm text-neutral-300 leading-relaxed">
                {copyText.closingSub}
              </p>
            </div>
            <button
              type="button"
              disabled={signingIn || authLoading}
              onClick={() => void handlePrimaryAction()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-neutral-950 bg-white rounded-lg hover:bg-neutral-100 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 self-start sm:self-center"
            >
              <span>{user ? copyText.closingCtaSignedIn : copyText.closingCtaSignIn}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-black/[0.06] py-7">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <p>© {new Date().getFullYear()} HireMe.</p>
          <div className="flex items-center gap-6">
            <a href="#capabilities" className="hover:text-neutral-950 transition-colors whitespace-nowrap">
              {copyText.navCapabilities}
            </a>
            <a href="#proctoring" className="hover:text-neutral-950 transition-colors whitespace-nowrap">
              {copyText.navProctoring}
            </a>
            <a href="#privacy" className="hover:text-neutral-950 transition-colors whitespace-nowrap">
              {copyText.navPrivacy}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
