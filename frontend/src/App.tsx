import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import {
  Building2,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  LogOut,
  MailCheck,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import {
  auth,
  db,
  getEffectiveUserEmail,
  isUserEmailEffectivelyVerified,
  resolveUserStaffRole,
  sendVerificationEmail,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  isBootstrapAdminEmail,
  type StaffRole,
  type SystemSettings,
  type UserProfile,
} from './types';

const LandingPage = lazy(() =>
  import('./components/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const CompanyDashboard = lazy(() =>
  import('./components/CompanyDashboard').then((m) => ({ default: m.CompanyDashboard }))
);
const CompanyOnboardingPage = lazy(() =>
  import('./components/CompanyOnboardingPage').then((m) => ({ default: m.CompanyOnboardingPage }))
);
const PublicJobApplyPage = lazy(() =>
  import('./components/PublicJobApplyPage').then((m) => ({ default: m.PublicJobApplyPage }))
);
const MockInterviewExamPage = lazy(() =>
  import('./components/MockInterviewExamPage').then((m) => ({ default: m.MockInterviewExamPage }))
);
const SuperAdminPanel = lazy(() =>
  import('./components/SuperAdminPanel').then((m) => ({ default: m.SuperAdminPanel }))
);
const CandidateStatusPage = lazy(() =>
  import('./components/CandidateStatusPage').then((m) => ({ default: m.CandidateStatusPage }))
);
const PublicCompanyProfilePage = lazy(() =>
  import('./components/PublicCompanyProfilePage').then((m) => ({ default: m.PublicCompanyProfilePage }))
);
const CompanyAccountStatusCard = lazy(() =>
  import('./components/CompanyAccountStatusCard').then((m) => ({ default: m.CompanyAccountStatusCard }))
);

function RouteLoader() {
  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
      <div className="text-center">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-950 mx-auto mb-2.5" />
        <p className="text-xs font-medium text-zinc-500 tracking-tight">Loading HireMe...</p>
      </div>
    </div>
  );
}

function AppShell() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffRole, setStaffRole] = useState<StaffRole | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState('');
  const [signupBlocked, setSignupBlocked] = useState(false);
  const [authError, setAuthError] = useState('');
  const [editingOnboarding, setEditingOnboarding] = useState(false);

  const [sendingVerification, setSendingVerification] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);
  const [verificationFeedback, setVerificationFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [checkingApproval, setCheckingApproval] = useState(false);
  const [approvalFeedback, setApprovalFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const autoSentVerificationUidsRef = useRef<Set<string>>(new Set());
  const syncSeqRef = useRef(0);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const syncUserWorkspaceState = useCallback(async (firebaseUser: User | null) => {
    const seq = ++syncSeqRef.current;
    setSignupBlocked(false);
    setVerificationFeedback(null);
    setApprovalFeedback(null);
    setProfileLoadError('');

    if (!firebaseUser) {
      setUser(null);
      setProfile(null);
      setStaffRole(null);
      setEditingOnboarding(false);
      setWorkspaceLoading(false);
      return;
    }

    setWorkspaceLoading(true);
    setAuthError('');
    try {
      // Attempt silent token refresh if mobile/cached Google session still shows unverified
      if (!isUserEmailEffectivelyVerified(firebaseUser)) {
        try {
          await firebaseUser.reload();
          await firebaseUser.getIdToken(true);
        } catch {
          // Ignore transient reload failures; user can retry from verification card
        }
      }
      if (seq !== syncSeqRef.current) return;

      const activeUser = auth.currentUser || firebaseUser;
      setUser(activeUser);

      if (!isUserEmailEffectivelyVerified(activeUser)) {
        setStaffRole(null);
        setProfile(null);
        return;
      }

      const [resolvedRole, snap] = await Promise.all([
        resolveUserStaffRole(activeUser),
        getDoc(doc(db, 'users', activeUser.uid)),
      ]);
      if (seq !== syncSeqRef.current) return;
      setStaffRole(resolvedRole);

      const activeEmail = getEffectiveUserEmail(activeUser);
      if (snap.exists()) {
        setProfile(snap.data() as UserProfile);
      } else if (activeEmail) {
        const isStaffAdmin = Boolean(resolvedRole) || isBootstrapAdminEmail(activeEmail);
        let allowSignups = true;
        if (!isStaffAdmin) {
          try {
            const settingsSnap = await getDoc(doc(db, 'system_settings', 'global'));
            if (settingsSnap.exists()) {
              const settingsData = settingsSnap.data() as Partial<SystemSettings>;
              if (settingsData.allowPublicSignups === false) {
                allowSignups = false;
              }
            }
          } catch {
            // Default allow if settings doc is missing
          }
        }
        if (seq !== syncSeqRef.current) return;

        if (!allowSignups) {
          setSignupBlocked(true);
        }
        setProfile(null);
      } else {
        setProfile(null);
      }
    } catch (err) {
      if (seq !== syncSeqRef.current) return;
      console.error('Auth profile check failed:', err);
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to load workspace permissions right now. Please refresh.';
      setProfileLoadError(message);
      setAuthError(message);
      setProfile(null);
    } finally {
      if (seq === syncSeqRef.current) {
        setWorkspaceLoading(false);
      }
    }
  }, []);

  // Auth Readiness Gate + Onboarding / Policy Check
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      await syncUserWorkspaceState(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, [syncUserWorkspaceState]);

  // Live Firestore profile sync: unlocks pending-review companies or reflects suspensions/edits immediately
  useEffect(() => {
    if (!authReady || !user || !isUserEmailEffectivelyVerified(user)) return;
    const unsubscribe = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        // Ignore unconfirmed optimistic local writes so a server rejection never unmounts the onboarding form and hides the real error.
        if (snap.exists() && snap.metadata.hasPendingWrites) {
          return;
        }
        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
          setSignupBlocked(false);
        } else {
          setProfile(null);
        }
      },
      (err) => {
        console.warn('Live user profile sync paused:', err.message);
      }
    );
    return unsubscribe;
  }, [authReady, user]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      const cred = await signInWithGoogle();
      if (cred?.user) {
        await syncUserWorkspaceState(cred.user);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const currentHost =
        typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      let message = err instanceof Error ? err.message : 'Unable to sign in right now.';
      if (code === 'auth/unauthorized-domain') {
        message = `This domain (${currentHost}) is not authorized in Firebase Authentication. Add "${currentHost}" in Firebase Console → Authentication → Settings → Authorized domains.`;
      } else if (code === 'auth/popup-closed-by-user') {
        message = 'Google sign-in popup was closed before finishing. Please try again.';
      } else if (code === 'auth/popup-blocked') {
        message = 'Browser blocked the sign-in popup. Please allow popups for this site and retry.';
      }
      setAuthError(message);
      throw new Error(message);
    }
  };

  const handleSignOut = async () => {
    setAuthError('');
    setProfileLoadError('');
    setEditingOnboarding(false);
    await signOutUser();
    navigate('/');
  };

  const formatVerificationError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const currentHost =
      typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    if (code === 'auth/missing-email') {
      return 'Your sign-in session did not expose an email address (often caused by "Create multiple accounts for each identity provider" in Firebase Authentication). Sign out and switch to another Google account, or enable "Link accounts that use the same email" in Firebase Console.';
    }
    if (code === 'auth/too-many-requests') {
      return 'Too many verification requests. Please wait a few minutes and check your Inbox, Spam, or Updates folder before trying again.';
    }
    if (code === 'auth/unauthorized-continue-uri') {
      return `Add "${currentHost}" to Firebase Console → Authentication → Settings → Authorized domains, then tap Send Verification Email again.`;
    }
    return err instanceof Error
      ? err.message
      : 'Unable to send verification email right now. Please try again.';
  };

  const handleSendVerificationEmail = useCallback(
    async (targetUser?: User | null) => {
      const current = targetUser || user;
      if (!current || sendingVerification) return;
      const targetEmail = getEffectiveUserEmail(current);
      if (!targetEmail) {
        setVerificationFeedback({
          type: 'error',
          text: 'No email address was returned by this login session. Enable "Link accounts that use the same email" in Firebase Console → Authentication → Settings → User account linking, then click Switch Google Account.',
        });
        return;
      }
      setSendingVerification(true);
      setVerificationFeedback(null);
      try {
        await sendVerificationEmail(current);
        setVerificationFeedback({
          type: 'success',
          text: `Verification link sent to ${targetEmail}. Check Inbox, Spam, or Updates, open the link, then tap "I've Verified — Continue".`,
        });
      } catch (err) {
        setVerificationFeedback({ type: 'error', text: formatVerificationError(err) });
      } finally {
        setSendingVerification(false);
      }
    },
    [sendingVerification, user]
  );

  // Automatically send a verification email once if a non-Gmail account arrives unverified
  useEffect(() => {
    if (!authReady || !user) return;
    if (isUserEmailEffectivelyVerified(user)) return;
    if (!pathname.startsWith('/dashboard') && !pathname.startsWith('/admin')) return;
    if (autoSentVerificationUidsRef.current.has(user.uid)) return;
    autoSentVerificationUidsRef.current.add(user.uid);
    void handleSendVerificationEmail(user);
  }, [authReady, handleSendVerificationEmail, pathname, user]);

  const handleCheckVerificationStatus = async () => {
    if (!user || checkingVerification) return;
    setCheckingVerification(true);
    setVerificationFeedback(null);
    try {
      await user.reload();
      await user.getIdToken(true);
      const refreshed = auth.currentUser;
      if (isUserEmailEffectivelyVerified(refreshed)) {
        await syncUserWorkspaceState(refreshed);
      } else {
        setVerificationFeedback({
          type: 'error',
          text: 'Email is not verified yet. Check your Inbox, Spam, or Updates folder for the Firebase verification link, or switch to a Gmail account.',
        });
      }
    } catch (err) {
      setVerificationFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not refresh session. Please try again.',
      });
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleRefreshApprovalStatus = async () => {
    if (!user || checkingApproval) return;
    setCheckingApproval(true);
    setApprovalFeedback(null);
    try {
      await user.getIdToken(true);
      const [resolvedRole, freshSnap] = await Promise.all([
        resolveUserStaffRole(user),
        getDoc(doc(db, 'users', user.uid)),
      ]);
      setStaffRole(resolvedRole);
      if (freshSnap.exists()) {
        const freshProfile = freshSnap.data() as UserProfile;
        setProfile(freshProfile);
        if (freshProfile.verificationStatus === 'pending_review' && !resolvedRole) {
          setApprovalFeedback({
            type: 'info',
            text: 'Still awaiting administrator review and approval. Please check back shortly.',
          });
        } else {
          setApprovalFeedback({
            type: 'success',
            text: 'Your company workspace has been approved!',
          });
        }
      }
    } catch (err) {
      setApprovalFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to refresh approval status right now.',
      });
    } finally {
      setCheckingApproval(false);
    }
  };

  // Public Candidate CV Drop Portal (/apply/:jobId) — no auth required
  const applyMatch = pathname.match(/^\/apply\/([a-zA-Z0-9_-]+)\/?$/);
  if (applyMatch) {
    return (
      <Suspense fallback={<RouteLoader />}>
        <PublicJobApplyPage jobId={applyMatch[1]} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Dedicated Token-Gated Mock Interview Exam Room (/interview/:interviewId) — no auth required
  const interviewMatch = pathname.match(/^\/interview\/([a-zA-Z0-9_-]+)\/?$/);
  if (interviewMatch) {
    return (
      <Suspense fallback={<RouteLoader />}>
        <MockInterviewExamPage interviewId={interviewMatch[1]} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Read-only Candidate Application Status Tracker (/status/:token) — no auth required
  const statusMatch = pathname.match(/^\/status\/([a-zA-Z0-9_-]{24,64})\/?$/);
  if (statusMatch) {
    return (
      <Suspense fallback={<RouteLoader />}>
        <CandidateStatusPage statusToken={statusMatch[1]} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Public Company Career Page (/company/:companyId) — no auth required
  const companyMatch = pathname.match(/^\/company\/([a-zA-Z0-9_-]{1,128})\/?$/);
  if (companyMatch) {
    return (
      <Suspense fallback={<RouteLoader />}>
        <PublicCompanyProfilePage companyId={companyMatch[1]} />
      </Suspense>
    );
  }

  if (!authReady) {
    return <RouteLoader />;
  }

  // Interactive Email Verification Screen (Shared for /dashboard and /admin)
  const renderEmailVerificationCard = () => (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
      <div className="max-w-md w-full saas-surface rounded-2xl p-7 sm:p-8 text-center space-y-4">
        <div className="w-11 h-11 rounded-xl bg-zinc-100 border border-zinc-950/[0.08] flex items-center justify-center mx-auto">
          <MailCheck className="w-5 h-5 text-zinc-950" />
        </div>
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
            Verify Your Email to Continue
          </h1>
          <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
            Signed in as <span className="font-semibold text-zinc-950">{getEffectiveUserEmail(user) || 'your Google account'}</span>. Confirm your email once before creating or managing a workspace.
          </p>
        </div>

        {verificationFeedback && (
          <div
            role="status"
            className={`rounded-lg border px-3.5 py-2.5 text-xs text-left font-medium ${
              verificationFeedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {verificationFeedback.text}
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={checkingVerification}
            onClick={() => void handleCheckVerificationStatus()}
            className="w-full saas-btn-primary px-4 py-2.5 text-sm"
          >
            {checkingVerification ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>{checkingVerification ? 'Checking...' : "I've Verified — Continue"}</span>
          </button>

          <button
            type="button"
            disabled={sendingVerification}
            onClick={() => void handleSendVerificationEmail()}
            className="w-full saas-btn-secondary px-4 py-2 text-xs"
          >
            {sendingVerification && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{sendingVerification ? 'Sending Link...' : 'Send Verification Email'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 transition-colors"
          >
            Switch Google Account / Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  // Super Admin / Moderator Control Panel (/admin)
  if (pathname.startsWith('/admin')) {
    if (workspaceLoading) {
      return <RouteLoader />;
    }
    if (!user) {
      return (
        <Suspense fallback={<RouteLoader />}>
          <LandingPage
            user={null}
            authLoading={false}
            authError={authError}
            onSignIn={handleSignIn}
            onNavigate={navigate}
          />
        </Suspense>
      );
    }
    if (!isUserEmailEffectivelyVerified(user)) {
      return renderEmailVerificationCard();
    }
    return (
      <Suspense fallback={<RouteLoader />}>
        <SuperAdminPanel
          user={user}
          initialStaffRole={staffRole}
          onSignOut={handleSignOut}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  // Company Workspace Dashboard (/dashboard)
  if (pathname.startsWith('/dashboard')) {
    if (workspaceLoading) {
      return <RouteLoader />;
    }
    if (!user) {
      return (
        <Suspense fallback={<RouteLoader />}>
          <LandingPage
            user={null}
            authLoading={false}
            authError={authError}
            onSignIn={handleSignIn}
            onNavigate={navigate}
          />
        </Suspense>
      );
    }
    if (!isUserEmailEffectivelyVerified(user)) {
      return renderEmailVerificationCard();
    }
    if (profileLoadError) {
      return (
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full saas-surface rounded-2xl p-8 text-center space-y-4">
            <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
              Unable to Load Account
            </h1>
            <p className="text-sm text-zinc-600 leading-relaxed">{profileLoadError}</p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void syncUserWorkspaceState(user)}
                className="flex-1 saas-btn-primary px-4 py-2.5 text-sm"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="saas-btn-secondary px-4 py-2.5 text-sm"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      );
    }
    if (signupBlocked) {
      return (
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full saas-surface rounded-2xl p-8 text-center">
            <h1 className="font-display text-xl font-bold tracking-tight text-zinc-950">
              New Signups Paused
            </h1>
            <p className="mt-2 text-sm text-zinc-600 leading-relaxed">
              Public company onboarding is currently paused by the platform administrator. Please contact support or try again later.
            </p>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-6 saas-btn-primary px-5 py-2.5 text-sm"
            >
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (!profile || profile.onboardingCompleted === false || editingOnboarding) {
      return (
        <Suspense fallback={<RouteLoader />}>
          <CompanyOnboardingPage
            user={user}
            existingProfile={profile}
            onComplete={(verifiedProfile) => {
              setProfile(verifiedProfile);
              setEditingOnboarding(false);
            }}
            onCancel={editingOnboarding ? () => setEditingOnboarding(false) : undefined}
            onSignOut={handleSignOut}
            onNavigate={navigate}
          />
        </Suspense>
      );
    }
    if (profile.status === 'suspended' && !staffRole) {
      const isRejected = profile.verificationStatus === 'rejected';
      return (
        <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 flex flex-col">
          <header className="h-14 border-b border-zinc-950/[0.08] bg-white/90 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="font-display text-sm font-bold tracking-tight text-zinc-950 flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950 text-[11px] font-bold text-white">
                H
              </span>
              <span>HireMe</span>
            </button>
            <div className="flex items-center gap-4 text-xs shrink-0">
              <span className="hidden sm:inline text-zinc-500 truncate max-w-[220px]">
                {getEffectiveUserEmail(user) || profile.email}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 font-medium text-zinc-600 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </header>
          <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
            <div className="w-full max-w-2xl space-y-4">
              <Suspense fallback={<RouteLoader />}>
                <CompanyAccountStatusCard
                  userId={user.uid}
                  userEmail={getEffectiveUserEmail(user) || profile.email || ''}
                  profile={profile}
                  isSuperAdmin={false}
                  onEditResubmit={isRejected ? () => setEditingOnboarding(true) : undefined}
                />
              </Suspense>
            </div>
          </main>
        </div>
      );
    }
    // Company account creation gate: hold non-staff new signups at a clean preview card until Admin/Moderator approves
    if (profile.verificationStatus === 'pending_review' && !staffRole) {
      return (
        <div className="min-h-screen bg-[#FAFAFA] text-zinc-900 flex flex-col">
          <header className="h-14 border-b border-zinc-950/[0.08] bg-white/90 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
            <button
              type="button"
              onClick={() => navigate('/')}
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
                <span>{getEffectiveUserEmail(user) || profile.email}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 font-medium text-zinc-600 hover:text-zinc-950 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </header>

          <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
            <div className="w-full max-w-lg saas-surface rounded-2xl p-6 sm:p-8 space-y-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending Administrator Review</span>
                </div>
                <h1 className="mt-2 font-display text-xl sm:text-2xl font-bold tracking-tight text-zinc-950">
                  Company Profile Submitted
                </h1>
                <p className="mt-1.5 text-sm text-zinc-600 leading-relaxed">
                  An administrator is reviewing your organization details. Once approved, your hiring workspace and job publishing unlock automatically.
                </p>
              </div>

              <div className="border-t border-b border-zinc-950/[0.08] divide-y divide-zinc-950/[0.06] text-xs">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-zinc-500 inline-flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Company</span>
                  </span>
                  <span className="font-semibold text-zinc-950 text-right">
                    {profile.companyName}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-zinc-500">Recruiter</span>
                  <span className="text-zinc-800 text-right">
                    {profile.displayName} ({profile.recruiterRole || 'Recruiter'})
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-zinc-500">Email</span>
                  <span className="text-zinc-800 font-mono text-[11px] text-right">
                    {profile.email}
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <span className="text-zinc-500">Region & Size</span>
                  <span className="text-zinc-800 text-right">
                    {profile.country || '—'} · {profile.companySize || '—'} · {profile.industry || '—'}
                  </span>
                </div>
                {profile.companyWebsite && (
                  <div className="py-2.5 flex items-center justify-between gap-4">
                    <span className="text-zinc-500 inline-flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-zinc-400" />
                      <span>Website</span>
                    </span>
                    <span className="text-zinc-800 truncate">{profile.companyWebsite}</span>
                  </div>
                )}
              </div>

              {approvalFeedback && (
                <p
                  role="status"
                  className={`rounded-lg border px-3.5 py-2 text-xs font-medium ${
                    approvalFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : approvalFeedback.type === 'error'
                        ? 'bg-red-50 border-red-200 text-red-900'
                        : 'bg-zinc-50 border-zinc-950/[0.08] text-zinc-700'
                  }`}
                >
                  {approvalFeedback.text}
                </p>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={checkingApproval}
                  onClick={() => void handleRefreshApprovalStatus()}
                  className="flex-1 saas-btn-primary px-4 py-2.5 text-xs"
                >
                  {checkingApproval ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{checkingApproval ? 'Checking...' : 'Refresh Approval Status'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingOnboarding(true)}
                  className="saas-btn-secondary px-4 py-2.5 text-xs"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
              </div>
            </div>
          </main>
        </div>
      );
    }
    return (
      <Suspense fallback={<RouteLoader />}>
        <CompanyDashboard
          user={user}
          profile={profile}
          staffRole={staffRole}
          onProfileUpdate={setProfile}
          onSignOut={handleSignOut}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  // Default Landing Page (/)
  return (
    <Suspense fallback={<RouteLoader />}>
      <LandingPage
        user={user}
        isSuperAdmin={Boolean(
          isUserEmailEffectivelyVerified(user) &&
            (Boolean(staffRole) || isBootstrapAdminEmail(getEffectiveUserEmail(user)))
        )}
        staffRole={staffRole}
        authLoading={!authReady}
        authError={authError}
        onSignIn={handleSignIn}
        onNavigate={navigate}
      />
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
