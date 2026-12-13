import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from './lib/firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { CompanyDashboard } from './components/CompanyDashboard';
import { PublicJobApplyPage } from './components/PublicJobApplyPage';
import { MockInterviewExamPage } from './components/MockInterviewExamPage';
import { SuperAdminPanel } from './components/SuperAdminPanel';
import { SUPER_ADMIN_EMAIL, type SystemSettings, type UserProfile } from './types';

function AppShell() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname || '/');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signupBlocked, setSignupBlocked] = useState(false);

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

  // Auth Readiness Gate + Automatic User Profile Bootstrap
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
            const isBootstrapAdmin =
              firebaseUser.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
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
              setProfile(null);
            } else {
              const displayName = (firebaseUser.displayName || 'Recruiter').slice(0, 120);
              const defaultCompany = `${displayName.split(' ')[0]} Recruiting`.slice(0, 120);
              const newProfilePayload = {
                uid: firebaseUser.uid,
                displayName,
                email: firebaseUser.email.slice(0, 140),
                companyName: defaultCompany,
                role: 'company' as const,
                status: 'active' as const,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              };
              await setDoc(userRef, newProfilePayload);
              const createdSnap = await getDoc(userRef);
              if (createdSnap.exists()) {
                setProfile(createdSnap.data() as UserProfile);
              }
            }
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${firebaseUser.uid}`);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const handleSignIn = async () => {
    await signInWithGoogle();
  };

  const handleSignOut = async () => {
    await signOutUser();
    navigate('/');
  };

  // Public Candidate CV Drop Portal (/apply/:jobId) — no auth required
  const applyMatch = pathname.match(/^\/apply\/([a-zA-Z0-9_-]+)\/?$/);
  if (applyMatch) {
    return <PublicJobApplyPage jobId={applyMatch[1]} onNavigate={navigate} />;
  }

  // Dedicated Token-Gated Mock Interview Exam Room (/interview/:interviewId) — no auth required
  const interviewMatch = pathname.match(/^\/interview\/([a-zA-Z0-9_-]+)\/?$/);
  if (interviewMatch) {
    return <MockInterviewExamPage interviewId={interviewMatch[1]} onNavigate={navigate} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-6">
        <div className="text-center">
          <Loader2 className="w-5 h-5 animate-spin text-neutral-900 mx-auto mb-2.5" />
          <p className="text-xs font-medium text-neutral-500 tracking-tight">Loading HireMe...</p>
        </div>
      </div>
    );
  }

  // Super Admin Control Panel (/admin)
  if (pathname.startsWith('/admin')) {
    if (!user) {
      return (
        <LandingPage
          user={null}
          authLoading={false}
          onSignIn={handleSignIn}
          onNavigate={navigate}
        />
      );
    }
    return <SuperAdminPanel user={user} onNavigate={navigate} />;
  }

  // Company Workspace Dashboard (/dashboard)
  if (pathname.startsWith('/dashboard')) {
    if (!user) {
      return (
        <LandingPage
          user={null}
          authLoading={false}
          onSignIn={handleSignIn}
          onNavigate={navigate}
        />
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
    return (
      <CompanyDashboard
        user={user}
        profile={profile}
        onProfileUpdate={setProfile}
        onSignOut={handleSignOut}
        onNavigate={navigate}
      />
    );
  }

  // Default Landing Page (/)
  return (
    <LandingPage
      user={user}
      authLoading={!authReady}
      onSignIn={handleSignIn}
      onNavigate={navigate}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
