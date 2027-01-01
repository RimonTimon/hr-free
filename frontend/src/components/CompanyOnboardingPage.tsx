import React, { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Building2, CheckCircle2, Globe, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { db, getEffectiveUserEmail } from '../lib/firebase';
import { apiNotifyAdminEvent, apiVerifyCompanyOnboarding } from '../lib/api';
import { buildPublicCompanyProjectionFields, computeCompanyCompletion } from '../lib/companyProfile';
import { isBootstrapAdminEmail, type SystemSettings, type UserProfile } from '../types';

interface CompanyOnboardingPageProps {
  user: User;
  existingProfile?: UserProfile | null;
  onComplete: (profile: UserProfile) => void;
  onCancel?: () => void;
  onSignOut: () => Promise<void>;
  onNavigate: (path: string) => void;
}

const COUNTRIES = [
  'Bangladesh',
  'United States',
  'United Kingdom',
  'Canada',
  'India',
  'Singapore',
  'United Arab Emirates',
  'Germany',
  'Australia',
  'Netherlands',
  'Japan',
  'Malaysia',
  'Indonesia',
  'Global / Remote-First',
];

const INDUSTRIES = [
  'Software & Technology',
  'Finance & Fintech',
  'E-commerce & Retail',
  'Healthcare & Biotech',
  'Education & EdTech',
  'Marketing & Agency',
  'Manufacturing & Logistics',
  'Consulting & Services',
  'Other',
];

const SIZES: Array<'1-10' | '11-50' | '51-200' | '201-1000' | '1000+'> = [
  '1-10',
  '11-50',
  '51-200',
  '201-1000',
  '1000+',
];

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          theme?: 'light' | 'dark' | 'auto';
        }
      ) => string;
      remove?: (widgetId: string) => void;
    };
  }
}

export const CompanyOnboardingPage: React.FC<CompanyOnboardingPageProps> = ({
  user,
  existingProfile,
  onComplete,
  onCancel,
  onSignOut,
  onNavigate,
}) => {
  const turnstileSiteKey = ((import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || '').trim();
  const turnstileRef = useRef<HTMLDivElement | null>(null);

  const detectedEmail = getEffectiveUserEmail(user);
  const [contactEmail, setContactEmail] = useState(
    existingProfile?.email || detectedEmail
  );
  const [companyName, setCompanyName] = useState(
    existingProfile?.companyName || ''
  );
  const [companyWebsite, setCompanyWebsite] = useState(
    existingProfile?.companyWebsite || ''
  );
  const [country, setCountry] = useState(existingProfile?.country || 'Bangladesh');
  const [companySize, setCompanySize] = useState<'1-10' | '11-50' | '51-200' | '201-1000' | '1000+'>(
    existingProfile?.companySize || '11-50'
  );
  const [industry, setIndustry] = useState(existingProfile?.industry || 'Software & Technology');
  const [recruiterRole, setRecruiterRole] = useState(
    existingProfile?.recruiterRole || 'HR / Talent Acquisition'
  );
  const [linkedInUrl, setLinkedInUrl] = useState(existingProfile?.linkedInUrl || '');
  const [confirmedAuthentic, setConfirmedAuthentic] = useState(Boolean(existingProfile));

  // Invisible honeypot field against automated bots
  const [websiteConfirm, setWebsiteConfirm] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!turnstileSiteKey || !turnstileRef.current) return;
    let widgetId: string | null = null;
    let mounted = true;

    const renderWidget = () => {
      if (!mounted || !turnstileRef.current || !window.turnstile) return;
      widgetId = window.turnstile.render(turnstileRef.current, {
        sitekey: turnstileSiteKey,
        theme: 'light',
        callback: (token: string) => {
          if (mounted) setTurnstileToken(token);
        },
        'expired-callback': () => {
          if (mounted) setTurnstileToken('');
        },
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src*="challenges.cloudflare.com/turnstile"]'
      );
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.onload = renderWidget;
        document.head.appendChild(script);
      } else {
        existingScript.addEventListener('load', renderWidget);
      }
    }

    return () => {
      mounted = false;
      if (widgetId && window.turnstile?.remove) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [turnstileSiteKey]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (!confirmedAuthentic) {
      setErrorMsg('Please confirm that you represent a legitimate hiring organization.');
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg('Please complete the security verification check.');
      return;
    }

    let resolvedAccountEmail = (detectedEmail || contactEmail).trim().slice(0, 140);
    if (!resolvedAccountEmail || !resolvedAccountEmail.includes('@')) {
      setErrorMsg('Please enter a valid company or Gmail contact address.');
      return;
    }

    setSubmitting(true);
    try {
      // Prefer the Firebase ID token email claim, then firebase.identities.email, then provider/contact email
      // (some Google sessions omit top-level token.email when Firebase Auth separates accounts per provider).
      if (!existingProfile) {
        const tokenResult = await user.getIdTokenResult();
        const claims = tokenResult.claims as {
          email?: unknown;
          firebase?: {
            sign_in_provider?: unknown;
            identities?: { email?: unknown };
          };
        };
        const tokenEmail =
          typeof claims?.email === 'string' ? claims.email.trim() : '';
        const identitiesEmail = Array.isArray(claims?.firebase?.identities?.email)
          ? String(claims.firebase.identities.email[0] || '').trim()
          : '';
        const signInProvider =
          typeof claims?.firebase?.sign_in_provider === 'string'
            ? claims.firebase.sign_in_provider
            : '';
        const isGoogleSession =
          signInProvider === 'google.com' ||
          Boolean(user.providerData?.some((p) => p?.providerId === 'google.com'));

        if (tokenEmail) {
          resolvedAccountEmail = tokenEmail.slice(0, 140);
        } else if (identitiesEmail) {
          resolvedAccountEmail = identitiesEmail.slice(0, 140);
        } else if (!isGoogleSession) {
          setErrorMsg(
            'Your sign-in token did not include an email address. Enable "Link accounts that use the same email" in Firebase Console → Authentication → Settings → User account linking, then sign out and sign in again.'
          );
          setSubmitting(false);
          return;
        }

        if (!tokenEmail && isBootstrapAdminEmail(resolvedAccountEmail)) {
          setErrorMsg(
            'Please sign in with the verified primary administrator Google account to access this email.'
          );
          setSubmitting(false);
          return;
        }

        if (!isBootstrapAdminEmail(resolvedAccountEmail)) {
          const settingsSnap = await getDoc(doc(db, 'system_settings', 'global')).catch(() => null);
          if (settingsSnap?.exists()) {
            const settingsData = settingsSnap.data() as Partial<SystemSettings>;
            if (settingsData.allowPublicSignups === false) {
              setErrorMsg(
                'Public company signups are currently paused by the administrator (system_settings/global → allowPublicSignups is false).'
              );
              setSubmitting(false);
              return;
            }
          }
        }
      }

      const result = await apiVerifyCompanyOnboarding({
        companyName: companyName.trim(),
        companyWebsite: companyWebsite.trim(),
        country,
        companySize,
        industry,
        recruiterRole: recruiterRole.trim(),
        linkedInUrl: linkedInUrl.trim(),
        contactEmail: resolvedAccountEmail,
        websiteConfirm,
        turnstileToken,
      });

      const userRef = doc(db, 'users', user.uid);
      const displayName = (user.displayName || '').trim().slice(0, 120) || 'Recruiter';

      const isResubmittingRejected = existingProfile?.verificationStatus === 'rejected';
      if (existingProfile) {
        await updateDoc(userRef, {
          displayName,
          companyName: result.normalized.companyName,
          companyWebsite: result.normalized.companyWebsite,
          country: result.normalized.country,
          companySize: result.normalized.companySize,
          industry: result.normalized.industry,
          recruiterRole: result.normalized.recruiterRole,
          linkedInUrl: result.normalized.linkedInUrl,
          domainMatch: Boolean(result.domainMatch),
          websiteReachable: Boolean(result.websiteReachable),
          onboardingCompleted: true,
          ...(isResubmittingRejected
            ? {
                verificationStatus: 'pending_review' as const,
                status: 'active' as const,
                rejectionReason: '',
              }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(userRef, {
          uid: user.uid,
          displayName,
          email: resolvedAccountEmail,
          companyName: result.normalized.companyName,
          companyWebsite: result.normalized.companyWebsite,
          country: result.normalized.country,
          companySize: result.normalized.companySize,
          industry: result.normalized.industry,
          recruiterRole: result.normalized.recruiterRole,
          linkedInUrl: result.normalized.linkedInUrl,
          domainMatch: Boolean(result.domainMatch),
          websiteReachable: Boolean(result.websiteReachable),
          verificationStatus: result.verificationStatus,
          onboardingCompleted: true,
          role: 'company' as const,
          status: 'active' as const,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (!existingProfile || isResubmittingRejected) {
        void apiNotifyAdminEvent({
          event: 'company_signup_pending',
          companyName: result.normalized.companyName,
          contactEmail: resolvedAccountEmail,
          companyWebsite: result.normalized.companyWebsite,
          domainMatch: Boolean(result.domainMatch),
          websiteReachable: Boolean(result.websiteReachable),
          adminUrl: `${window.location.origin}/admin`,
        });
      }

      // Seed initial manual company profile (/companies & /public_companies) without auto-verifying
      const companyRef = doc(db, 'companies', user.uid);
      const pubCompanyRef = doc(db, 'public_companies', user.uid);
      const existingCompanySnap = await getDoc(companyRef).catch(() => null);
      if (!existingCompanySnap || !existingCompanySnap.exists()) {
        const seedFields = {
          companyName: result.normalized.companyName,
          industry: result.normalized.industry,
          companySize: result.normalized.companySize,
          tagline: '',
          description: '',
          companyType: '',
          foundedYear: null,
          website: result.normalized.companyWebsite || '',
          officialEmail: resolvedAccountEmail,
          contactPersonName: displayName,
          contactPersonRole: result.normalized.recruiterRole,
          country: result.normalized.country,
          city: '',
          headquarters: '',
          linkedInUrl: result.normalized.linkedInUrl || '',
        };
        const comp = computeCompanyCompletion(seedFields);
        await setDoc(companyRef, {
          companyId: user.uid,
          ownerUid: user.uid,
          ...seedFields,
          profileCompletion: comp.overallPercentage,
          requiredComplete: comp.requiredComplete,
          sectionCompletion: Object.fromEntries(
            comp.sections.map((s) => [s.key, s.percentage])
          ),
          missingFields: [...comp.missingRequired, ...comp.missingOptional].slice(0, 30),
          companyVerificationStatus: 'incomplete',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);

        await setDoc(pubCompanyRef, {
          ...buildPublicCompanyProjectionFields(user.uid, seedFields, comp.overallPercentage),
          verificationBadgeStatus: 'none',
          verifiedAt: null,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      const freshSnap = await getDoc(userRef);
      if (freshSnap.exists()) {
        onComplete(freshSnap.data() as UserProfile);
      } else {
        onComplete({
          uid: user.uid,
          displayName,
          email: resolvedAccountEmail,
          companyName: result.normalized.companyName,
          companyWebsite: result.normalized.companyWebsite,
          country: result.normalized.country,
          companySize: result.normalized.companySize,
          industry: result.normalized.industry,
          recruiterRole: result.normalized.recruiterRole,
          linkedInUrl: result.normalized.linkedInUrl,
          domainMatch: Boolean(result.domainMatch),
          websiteReachable: Boolean(result.websiteReachable),
          verificationStatus: isResubmittingRejected ? 'pending_review' : result.verificationStatus,
          onboardingCompleted: true,
          role: 'company',
          status: 'active',
          createdAt: existingProfile?.createdAt || null,
          updatedAt: null,
        } as unknown as UserProfile);
      }
    } catch (err) {
      console.error('Company onboarding failed:', err);
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : '';
      if (code === 'permission-denied' || /insufficient permissions/i.test(rawMsg)) {
        if (existingProfile?.verificationStatus === 'rejected') {
          setErrorMsg(
            'Unable to resubmit just yet. Please wait 10 seconds after the last update and try again.'
          );
        } else {
          setErrorMsg(
            `Account creation was blocked by database permissions (${code || 'permission-denied'}). Check that allowPublicSignups is true in system_settings/global and try signing out and back in.`
          );
        }
      } else {
        setErrorMsg(
          rawMsg ||
            'Unable to verify your company workspace. Please check your website URL and try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 flex flex-col">
      <header className="h-14 border-b border-zinc-950/[0.08] bg-white/90 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="font-display text-sm font-bold tracking-tight text-zinc-950 flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950 text-[11px] font-bold text-white">
            H
          </span>
          <span>HireMe</span>
        </button>

        <div className="flex items-center gap-4 text-xs shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1.5 text-zinc-500">
            <CheckCircle2 className="w-3.5 h-3.5 text-zinc-900" />
            <span>{detectedEmail || contactEmail || 'Google Account'}</span>
          </span>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 font-medium text-zinc-600 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-2xl grid grid-cols-1 gap-6">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
              {existingProfile ? 'Update Company Profile' : 'Set Up Your Hiring Workspace'}
            </h1>
            <p className="mt-1.5 text-sm text-zinc-600">
              Submit your organization details for quick administrator review and workspace activation.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="saas-surface rounded-2xl p-6 sm:p-8 space-y-5">
            {/* Hidden honeypot for automated bots */}
            <div className="hidden" aria-hidden="true">
              <label htmlFor="websiteConfirm">Leave blank</label>
              <input
                id="websiteConfirm"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={websiteConfirm}
                onChange={(e) => setWebsiteConfirm(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Company / Organization Name *
                </label>
                <div className="relative">
                  <Building2 className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Your company name"
                    className="saas-input pl-8"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Company Website (Optional)
                </label>
                <div className="relative">
                  <Globe className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    maxLength={200}
                    value={companyWebsite}
                    onChange={(e) => setCompanyWebsite(e.target.value)}
                    placeholder="https://yourcompany.com"
                    className="saas-input pl-8"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Country / Region *
                </label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="saas-input"
                >
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Company Size *
                </label>
                <select
                  value={companySize}
                  onChange={(e) => setCompanySize(e.target.value as typeof companySize)}
                  className="saas-input"
                >
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s} employees
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Industry *
                </label>
                <select
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="saas-input"
                >
                  {INDUSTRIES.map((ind) => (
                    <option key={ind} value={ind}>
                      {ind}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Your Role / Designation *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={recruiterRole}
                  onChange={(e) => setRecruiterRole(e.target.value)}
                  placeholder="e.g. Head of Talent / CTO / Founder"
                  className="saas-input"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  LinkedIn Company Page (Optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={linkedInUrl}
                  onChange={(e) => setLinkedInUrl(e.target.value)}
                  placeholder="https://linkedin.com/company/..."
                  className="saas-input"
                />
              </div>
            </div>

            {!detectedEmail && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Account / Contact Email *
                </label>
                <input
                  type="email"
                  required
                  minLength={5}
                  maxLength={140}
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  placeholder="name@company.com or your Gmail"
                  className="saas-input"
                />
              </div>
            )}

            {turnstileSiteKey && (
              <div className="pt-1">
                <div ref={turnstileRef} />
              </div>
            )}

            <label className="flex items-start gap-2.5 pt-3 border-t border-zinc-950/[0.08] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmedAuthentic}
                onChange={(e) => setConfirmedAuthentic(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 accent-zinc-950 text-zinc-950 focus:ring-zinc-950"
              />
              <span className="text-xs text-zinc-600 leading-relaxed">
                I confirm that I represent an authentic organization hiring for real roles, and I understand spam or fraudulent listings result in workspace suspension.
              </span>
            </label>

            {errorMsg && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 font-medium"
              >
                {errorMsg}
              </div>
            )}

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-1.5 text-xs text-zinc-500">
                <ShieldCheck className="w-4 h-4 text-zinc-900 shrink-0" />
                <span>Administrators verify your profile before activating job publishing.</span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onCancel && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onCancel}
                    className="px-4 py-2.5 rounded-lg border border-zinc-950/[0.12] bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 whitespace-nowrap"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="saas-btn-primary px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {submitting
                      ? 'Submitting...'
                      : existingProfile
                        ? 'Save & Submit for Approval'
                        : 'Submit for Approval'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
