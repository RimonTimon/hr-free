import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

const DEFAULT_ADMIN_EMAILS = ['mdrimon01889@gmail.com'];
export const SUPER_ADMIN_EMAILS = Array.from(
  new Set([
    ...DEFAULT_ADMIN_EMAILS,
    ...(process.env.SUPER_ADMIN_EMAIL || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ])
);
export const SUPER_ADMIN_EMAIL = SUPER_ADMIN_EMAILS[0];

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

export type StaffRole = 'admin' | 'moderator';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  tokenEmailVerified: boolean;
  signInProvider: string;
  name?: string;
  isSuperAdmin: boolean;
  isModerator: boolean;
  staffRole: StaffRole | null;
}

declare global {
  namespace Express {
    interface Request {
      firebaseUser?: VerifiedFirebaseUser;
    }
  }
}

let certCache: CertCache | null = null;
let cachedProjectId: string | null = null;

let cachedFirebaseMeta: { projectId: string; databaseId: string } | null = null;

function getFirebaseMeta(): { projectId: string; databaseId: string } {
  if (cachedFirebaseMeta) return cachedFirebaseMeta;
  const candidates = [
    path.resolve(import.meta.dirname, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(import.meta.dirname, '..', 'firebase-applet-config.json'),
  ];
  for (const configPath of candidates) {
    if (fs.existsSync(configPath)) {
      const raw = fs.readFileSync(configPath, 'utf8');
      const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
      if (parsed.projectId) {
        cachedProjectId = parsed.projectId;
        cachedFirebaseMeta = {
          projectId: parsed.projectId,
          databaseId: parsed.firestoreDatabaseId || '(default)',
        };
        return cachedFirebaseMeta;
      }
    }
  }
  const envProjectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (envProjectId) {
    cachedProjectId = envProjectId;
    cachedFirebaseMeta = {
      projectId: envProjectId,
      databaseId: (process.env.FIREBASE_DATABASE_ID || '(default)').trim(),
    };
    return cachedFirebaseMeta;
  }
  throw new Error('Missing firebase-applet-config.json or FIREBASE_PROJECT_ID');
}

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  return getFirebaseMeta().projectId;
}

const accountStateCache = new Map<
  string,
  { exists: boolean; suspended: boolean; pendingReview: boolean; rejected: boolean; expiresAt: number }
>();

const staffRoleCache = new Map<string, { role: StaffRole | null; expiresAt: number }>();

function hashEmailInviteId(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

async function getDelegatedStaffRole(
  uid: string,
  email: string,
  bearerToken: string
): Promise<StaffRole | null> {
  const now = Date.now();
  const cached = staffRoleCache.get(uid);
  if (cached && now < cached.expiresAt) {
    return cached.role;
  }
  if (staffRoleCache.size > 500) {
    for (const [k, v] of staffRoleCache.entries()) {
      if (now >= v.expiresAt) staffRoleCache.delete(k);
    }
  }
  try {
    const fb = getFirebaseMeta();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const adminUrl = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents/admins/${encodeURIComponent(uid)}`;
    const resp = await fetch(adminUrl, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (resp.ok) {
      const docData = (await resp.json()) as { fields?: Record<string, { stringValue?: string }> };
      const rawRole = docData.fields?.role?.stringValue;
      const role: StaffRole = rawRole === 'moderator' ? 'moderator' : 'admin';
      staffRoleCache.set(uid, { role, expiresAt: now + 30_000 });
      return role;
    }

    if (email) {
      const inviteId = hashEmailInviteId(email);
      const invController = new AbortController();
      const invTimer = setTimeout(() => invController.abort(), 1800);
      const inviteUrl = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents/role_invites/${encodeURIComponent(inviteId)}`;
      const invResp = await fetch(inviteUrl, {
        headers: { Authorization: `Bearer ${bearerToken}` },
        signal: invController.signal,
      }).finally(() => clearTimeout(invTimer));

      if (invResp.ok) {
        const invData = (await invResp.json()) as { fields?: Record<string, { stringValue?: string }> };
        const invEmail = (invData.fields?.email?.stringValue || '').trim().toLowerCase();
        const invRole = invData.fields?.role?.stringValue;
        const claimedUid = (invData.fields?.claimedUid?.stringValue || '').trim();
        if (
          invEmail === email.trim().toLowerCase() &&
          (invRole === 'admin' || invRole === 'moderator') &&
          (!claimedUid || claimedUid === uid)
        ) {
          staffRoleCache.set(uid, { role: invRole, expiresAt: now + 30_000 });
          return invRole;
        }
      }
    }

    staffRoleCache.set(uid, { role: null, expiresAt: now + 15_000 });
    return null;
  } catch {
    return null;
  }
}

async function getAccountState(
  uid: string,
  bearerToken: string
): Promise<{ exists: boolean; suspended: boolean; pendingReview: boolean; rejected: boolean; checkFailed?: boolean }> {
  const now = Date.now();
  const cached = accountStateCache.get(uid);
  if (cached && now < cached.expiresAt) {
    return cached;
  }
  if (accountStateCache.size > 500) {
    for (const [k, v] of accountStateCache.entries()) {
      if (now >= v.expiresAt) accountStateCache.delete(k);
    }
  }

  try {
    const fb = getFirebaseMeta();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const url = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents/users/${encodeURIComponent(uid)}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (resp.status === 404) {
      const state = { exists: false, suspended: false, pendingReview: false, rejected: false };
      accountStateCache.set(uid, { ...state, expiresAt: now + 10_000 });
      return state;
    }
    if (!resp.ok) {
      return { exists: false, suspended: false, pendingReview: false, rejected: false, checkFailed: true };
    }
    const docData = (await resp.json()) as { fields?: Record<string, { stringValue?: string }> };
    const vStatus = docData.fields?.verificationStatus?.stringValue || '';
    const state = {
      exists: true,
      suspended: docData.fields?.status?.stringValue === 'suspended',
      pendingReview: vStatus === 'pending_review',
      rejected: vStatus === 'rejected',
    };
    accountStateCache.set(uid, { ...state, expiresAt: now + 30_000 });
    return state;
  } catch {
    return { exists: false, suspended: false, pendingReview: false, rejected: false, checkFailed: true };
  }
}

export function clearAccountStateCache(uid: string): void {
  accountStateCache.delete(uid);
  staffRoleCache.delete(uid);
}

async function getGoogleCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && certCache && Date.now() < certCache.expiresAt) {
    return certCache.certs;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: controller.signal }
    );
    if (!res.ok) {
      throw new Error(`Unable to fetch Firebase public keys (${res.status})`);
    }

    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
    const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
    const certs = (await res.json()) as Record<string, string>;

    certCache = {
      certs,
      expiresAt: Date.now() + maxAgeSec * 1000,
    };
    return certs;
  } finally {
    clearTimeout(timer);
  }
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const json = Buffer.from(normalized + pad, 'base64').toString('utf8');
  return JSON.parse(json) as T;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  if (!idToken || idToken.length > 8192) {
    throw new Error('Malformed or oversized Firebase ID token');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    firebase?: {
      sign_in_provider?: string;
    };
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm');
  }

  const projectId = getFirebaseProjectId();
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  const nowSec = Math.floor(Date.now() / 1000);

  if (payload.aud !== projectId) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
    throw new Error('Token missing valid subject');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (!payload.iat || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at invalid');
  }

  let certs = await getGoogleCerts();
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGoogleCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown signing key ID');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const sigNormalized = signatureB64.replace(/-/g, '+').replace(/_/g, '/');
  const sigPad = sigNormalized.length % 4 === 0 ? '' : '='.repeat(4 - (sigNormalized.length % 4));
  const signatureBuf = Buffer.from(sigNormalized + sigPad, 'base64');

  if (!verifier.verify(certPem, signatureBuf)) {
    throw new Error('Invalid token signature');
  }

  const email = (payload.email || '').toLowerCase();
  const signInProvider = payload.firebase?.sign_in_provider || '';
  const tokenEmailVerified = Boolean(payload.email_verified);
  const emailVerified = tokenEmailVerified || signInProvider === 'google.com';
  const isBootstrapOwner = tokenEmailVerified && SUPER_ADMIN_EMAILS.includes(email);

  return {
    uid: payload.sub,
    email,
    emailVerified,
    tokenEmailVerified,
    signInProvider,
    name: payload.name,
    isSuperAdmin: isBootstrapOwner,
    isModerator: false,
    staffRole: isBootstrapOwner ? 'admin' : null,
  };
}

export async function requireFirebaseAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const user = await verifyFirebaseIdToken(token);
    if (!user.emailVerified) {
      res.status(403).json({ error: 'Verified email account required.' });
      return;
    }
    if (!user.isSuperAdmin) {
      const delegatedRole = await getDelegatedStaffRole(
        user.uid,
        user.tokenEmailVerified ? user.email : '',
        token
      );
      if (delegatedRole === 'admin') {
        user.isSuperAdmin = true;
        user.staffRole = 'admin';
      } else if (delegatedRole === 'moderator') {
        user.isModerator = true;
        user.staffRole = 'moderator';
      }
    }
    if (!user.isSuperAdmin && !user.isModerator) {
      const state = await getAccountState(user.uid, token);
      if (state.checkFailed) {
        res.status(503).json({ error: 'Unable to verify workspace status right now. Please retry.' });
        return;
      }
      if (state.suspended) {
        res.status(403).json({ error: 'Your company workspace has been suspended by the platform administrator.' });
        return;
      }
    }
    req.firebaseUser = user;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unauthorized';
    res.status(401).json({ error: `Invalid or expired session: ${msg}` });
  }
}

export async function requireActiveCompanyAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireFirebaseAuth(req, res, async () => {
    const user = req.firebaseUser;
    if (!user) return;
    if (user.isSuperAdmin || user.isModerator) {
      next();
      return;
    }
    const token = req.headers.authorization?.slice(7).trim() || '';
    const state = await getAccountState(user.uid, token);
    if (state.checkFailed) {
      res.status(503).json({ error: 'Unable to verify workspace status right now. Please retry.' });
      return;
    }
    if (!state.exists) {
      res.status(403).json({ error: 'Please complete your company profile verification first.' });
      return;
    }
    if (state.pendingReview) {
      res.status(403).json({ error: 'Your company workspace is awaiting admin preview and approval.' });
      return;
    }
    if (state.rejected) {
      res.status(403).json({ error: 'Your company workspace application was rejected by the administrator.' });
      return;
    }
    next();
  });
}

export async function requireStaffAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireFirebaseAuth(req, res, () => {
    if (!req.firebaseUser?.isSuperAdmin && !req.firebaseUser?.isModerator) {
      res.status(403).json({ error: 'Admin or Moderator access required.' });
      return;
    }
    next();
  });
}

export async function requireSuperAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireFirebaseAuth(req, res, () => {
    if (!req.firebaseUser?.isSuperAdmin) {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    next();
  });
}
