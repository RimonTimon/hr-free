import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import {
  auth,
  db,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { isBootstrapAdminEmail, type SystemSettings, type UserProfile } from './types';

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

function RouteLoader() {
  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
      <div className="text-center">
        <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
        <p className="text-xs font-medium text-neutral-500 tracking-tight">Loading HireMe...</p>
      </div>
    </div>
  );
}

function AppShell() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signupBlocked, setSignupBlocked] = useState(false);
  const [authError, setAuthError] = useState('');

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

  // Auth Readiness Gate + Onboarding / Policy Check
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setSignupBlocked(false);
      if (firebaseUser) {
        try {
          const userRef = doc(db, 'users', firebaseUser.uid);
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            setProfile(snap.data() as UserProfile);
          } else if (firebaseUser.emailVerified && firebaseUser.email) {
            const isBootstrapAdmin = isBootstrapAdminEmail(firebaseUser.email);
            let allowSignups = true;
            if (!isBootstrapAdmin) {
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

            if (!allowSignups) {
              setSignupBlocked(true);
            }
            setProfile(null);
          } else {
            setProfile(null);
          }
        } catch (err) {
          console.error('Auth profile check failed:', err);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Unable to load workspace permissions right now. Please refresh.'
          );
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      let message = err instanceof Error ? err.message : 'Unable to sign in right now.';
      if (code === 'auth/unauthorized-domain') {
        message =
          'This custom domain is not yet authorized in Firebase Authentication. Add your domain in Firebase Console → Authentication → Settings → Authorized domains.';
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
    await signOutUser();
    navigate('/');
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

  if (!authReady) {
    return <RouteLoader />;
  }

  // Super Admin Control Panel (/admin)
  if (pathname.startsWith('/admin')) {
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
    return (
      <Suspense fallback={<RouteLoader />}>
        <SuperAdminPanel user={user} onSignOut={handleSignOut} onNavigate={navigate} />
      </Suspense>
    );
  }

  // Company Workspace Dashboard (/dashboard)
  if (pathname.startsWith('/dashboard')) {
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
    if (!user.emailVerified) {
      return (
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
            <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
              Email Verification Required
            </h1>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              Please sign in with a verified Google account email before creating or managing a company workspace.
            </p>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (signupBlocked) {
      return (
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
            <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
              New Signups Paused
            </h1>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              Public company onboarding is currently paused by the platform administrator. Please contact support or try again later.
            </p>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (profile?.status === 'suspended') {
      return (
        <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-black/[0.07] rounded-xl p-8 text-center">
            <h1 className="font-display text-xl font-semibold tracking-tight text-neutral-950">
              Account Suspended
            </h1>
            <p className="mt-2 text-sm text-neutral-600 leading-relaxed">
              Your company workspace has been paused by the platform administrator.
            </p>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      );
    }
    if (!profile || profile.onboardingCompleted === false) {
      return (
        <Suspense fallback={<RouteLoader />}>
          <CompanyOnboardingPage
            user={user}
            existingProfile={profile}
            onComplete={(verifiedProfile) => setProfile(verifiedProfile)}
            onSignOut={handleSignOut}
            onNavigate={navigate}
          />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<RouteLoader />}>
        <CompanyDashboard
          user={user}
          profile={profile}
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
          user?.emailVerified &&
            (isBootstrapAdminEmail(user.email) || profile?.role === 'super_admin')
        )}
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
