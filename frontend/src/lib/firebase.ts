import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';
import { isBootstrapAdminEmail, type StaffRole } from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('email');
googleProvider.addScope('profile');
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

export function getEffectiveUserEmail(user: User | null | undefined): string {
  if (!user) return '';
  if (user.email && user.email.trim()) return user.email.trim();
  const providerEmail = user.providerData?.find((p) => p?.email && p.email.trim())?.email;
  return (providerEmail || '').trim();
}

export function isUserEmailEffectivelyVerified(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  return Boolean(user.providerData?.some((p) => p?.providerId === 'google.com'));
}

export async function sendVerificationEmail(user: User) {
  try {
    return await sendEmailVerification(user, {
      url: `${window.location.origin}/dashboard`,
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
      return sendEmailVerification(user);
    }
    throw err;
  }
}

export async function hashEmailKey(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function resolveUserStaffRole(user: User | null): Promise<StaffRole | null> {
  if (!user || !isUserEmailEffectivelyVerified(user)) return null;
  const emailLower = getEffectiveUserEmail(user).toLowerCase();
  if (isBootstrapAdminEmail(emailLower)) {
    return 'admin';
  }

  let existingAdminRole: StaffRole | null = null;
  let existingAdminData: Record<string, unknown> | null = null;
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) {
      existingAdminData = adminSnap.data() as Record<string, unknown>;
      existingAdminRole = existingAdminData.role === 'moderator' ? 'moderator' : 'admin';
    }
  } catch {
    // Ignore permission errors on direct admin lookup
  }

  if (emailLower) {
    try {
      const inviteId = await hashEmailKey(emailLower);
      const inviteSnap = await getDoc(doc(db, 'role_invites', inviteId));
      if (inviteSnap.exists()) {
        const invData = inviteSnap.data() as {
          email?: string;
          role?: string;
          grantedByUid?: string;
          grantedByEmail?: string;
          claimedUid?: string;
        };
        const inviteRole: StaffRole = invData.role === 'moderator' ? 'moderator' : 'admin';
        if ((invData.email || '').toLowerCase() === emailLower) {
          // Ensure /admins/{uid} exists & matches the latest invite role
          if (!existingAdminData) {
            await setDoc(doc(db, 'admins', user.uid), {
              uid: user.uid,
              email: emailLower,
              role: inviteRole,
              grantedBy: invData.grantedByUid || '',
              grantedByEmail: invData.grantedByEmail || '',
              inviteId,
              grantedAt: serverTimestamp(),
            }).catch(() => undefined);
          } else if (
            existingAdminData.role !== inviteRole ||
            existingAdminData.inviteId !== inviteId
          ) {
            await updateDoc(doc(db, 'admins', user.uid), {
              role: inviteRole,
              inviteId,
            }).catch(() => undefined);
          }

          if (invData.claimedUid !== user.uid) {
            await updateDoc(doc(db, 'role_invites', inviteId), {
              claimedUid: user.uid,
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
          return inviteRole;
        }
      }
    } catch {
      // No role invite exists or permission denied when checking missing invite
    }
  }

  return existingAdminRole;
}

export function generateSafeId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}-${hex}`;
}
