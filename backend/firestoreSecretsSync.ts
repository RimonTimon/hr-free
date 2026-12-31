import fs from 'fs';
import path from 'path';
import type { AIRouterPersistentSnapshot, AIProvider, RotationScope, RotationStrategy } from './geminiRotator.ts';
import type { EmailRuntimeConfigStored } from './emailConfig.ts';
import type { CronConfigStored } from './cronConfig.ts';
import {
  getServiceAccountAccessToken,
  isServiceAccountConfigured,
  recordHydrationState,
} from './firebaseServiceAccount.ts';

export interface AdminSecretsDocument {
  version: number;
  aiPool: AIRouterPersistentSnapshot;
  emailConfig?: EmailRuntimeConfigStored | null;
  cronConfig?: CronConfigStored | null;
  updatedAt?: string;
}

export interface FirestoreSyncStatus {
  synced: boolean;
  lastSyncedAt: string | null;
  warning: string | null;
  rulesUpdateRequired: boolean;
}

type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

let lastSyncState: FirestoreSyncStatus = {
  synced: false,
  lastSyncedAt: null,
  warning: null,
  rulesUpdateRequired: false,
};

export function getFirestoreSyncStatus(): FirestoreSyncStatus {
  return { ...lastSyncState };
}

function getFirebaseMeta(): { projectId: string; databaseId: string } | null {
  try {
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
          return {
            projectId: parsed.projectId,
            databaseId: parsed.firestoreDatabaseId || '(default)',
          };
        }
      }
    }
    const envProject = (process.env.FIREBASE_PROJECT_ID || '').trim();
    if (envProject) {
      return {
        projectId: envProject,
        databaseId: (process.env.FIREBASE_DATABASE_ID || '(default)').trim(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((v) => fromFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function sanitizeAiSnapshotForFirestore(snap: AIRouterPersistentSnapshot): AIRouterPersistentSnapshot {
  const rotationScope: RotationScope =
    snap.rotationScope === 'single_provider' ? 'single_provider' : 'unified';
  const strategy: RotationStrategy =
    snap.strategy === 'least_used' || snap.strategy === 'failover' ? snap.strategy : 'round_robin';
  const provider: AIProvider =
    snap.provider === 'openai_compatible' ? 'openai_compatible' : 'groq';
  const model =
    (snap.model || '').trim().slice(0, 120) ||
    (provider === 'openai_compatible' ? 'openrouter/free' : 'openai/gpt-oss-120b');

  return {
    rotationScope,
    strategy,
    provider,
    model,
    customBaseUrl: 'https://openrouter.ai/api/v1',
    providerModels: snap.providerModels || {},
    customKeys: (snap.customKeys || []).slice(0, 25),
    disabledSlotIds: (snap.disabledSlotIds || []).slice(0, 30),
    agentOverrides: snap.agentOverrides || {},
  };
}

export async function loadAdminSecretsFromFirestore(
  bearerToken: string
): Promise<{
  ok: boolean;
  found: boolean;
  data?: AdminSecretsDocument;
  rulesUpdateRequired?: boolean;
  error?: string;
}> {
  if (!bearerToken) {
    return { ok: false, found: false, error: 'Missing auth token' };
  }
  const fb = getFirebaseMeta();
  if (!fb) {
    return { ok: false, found: false, error: 'Missing Firebase config' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents/admin_secrets/runtime`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${bearerToken}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (resp.status === 404) {
      lastSyncState = {
        synced: true,
        lastSyncedAt: lastSyncState.lastSyncedAt,
        warning: null,
        rulesUpdateRequired: false,
      };
      return { ok: true, found: false };
    }

    if (resp.status === 403) {
      lastSyncState = {
        synced: false,
        lastSyncedAt: lastSyncState.lastSyncedAt,
        warning:
          'Firebase Security Rules need publishing for /admin_secrets so API keys sync permanently in Firestore.',
        rulesUpdateRequired: true,
      };
      return { ok: false, found: false, rulesUpdateRequired: true, error: 'Permission denied by Firestore Rules' };
    }

    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return { ok: false, found: false, error: `HTTP ${resp.status}: ${txt.slice(0, 140)}` };
    }

    const docJson = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
    const decoded = fromFirestoreValue({ mapValue: { fields: docJson.fields || {} } }) as
      | Partial<AdminSecretsDocument>
      | undefined;

    lastSyncState = {
      synced: true,
      lastSyncedAt: typeof decoded?.updatedAt === 'string' ? decoded.updatedAt : new Date().toISOString(),
      warning: null,
      rulesUpdateRequired: false,
    };

    if (!decoded || !decoded.aiPool) {
      return { ok: true, found: false };
    }

    const rawEmail = decoded.emailConfig as EmailRuntimeConfigStored | null | undefined;
    const validEmail = rawEmail && rawEmail.provider === 'smtp' ? rawEmail : null;
    const rawCron = decoded.cronConfig as CronConfigStored | null | undefined;
    const validCron =
      rawCron && typeof rawCron.secret === 'string' && rawCron.secret.trim().length >= 24
        ? {
            secret: rawCron.secret.trim().slice(0, 256),
            updatedAt:
              typeof rawCron.updatedAt === 'string' ? rawCron.updatedAt.slice(0, 64) : '',
          }
        : null;

    return {
      ok: true,
      found: true,
      data: {
        version: Number(decoded.version || 1),
        aiPool: decoded.aiPool as AIRouterPersistentSnapshot,
        emailConfig: validEmail,
        cronConfig: validCron,
        updatedAt: typeof decoded.updatedAt === 'string' ? decoded.updatedAt : undefined,
      },
    };
  } catch (err) {
    return {
      ok: false,
      found: false,
      error: err instanceof Error ? err.message : 'Unable to load Firebase secrets',
    };
  }
}

export async function saveAdminSecretsToFirestore(
  bearerToken: string,
  payload: {
    aiPool: AIRouterPersistentSnapshot;
    emailConfig: EmailRuntimeConfigStored | null;
    cronConfig?: CronConfigStored | null;
  }
): Promise<FirestoreSyncStatus> {
  if (!bearerToken) {
    return {
      synced: false,
      lastSyncedAt: lastSyncState.lastSyncedAt,
      warning: 'Missing Super Admin bearer token for Firestore sync.',
      rulesUpdateRequired: false,
    };
  }
  const fb = getFirebaseMeta();
  if (!fb) {
    return {
      synced: false,
      lastSyncedAt: lastSyncState.lastSyncedAt,
      warning: 'Firebase project configuration unavailable.',
      rulesUpdateRequired: false,
    };
  }

  try {
    const cleanPool = sanitizeAiSnapshotForFirestore(payload.aiPool);
    const fields: Record<string, FirestoreValue> = {
      version: { integerValue: '1' },
      aiPool: toFirestoreValue(cleanPool),
      emailConfig:
        payload.emailConfig && payload.emailConfig.provider === 'smtp'
          ? toFirestoreValue(payload.emailConfig)
          : { nullValue: null },
      ...(payload.cronConfig !== undefined
        ? {
            cronConfig:
              payload.cronConfig && payload.cronConfig.secret
                ? toFirestoreValue({
                    secret: payload.cronConfig.secret,
                    updatedAt: payload.cronConfig.updatedAt || new Date().toISOString(),
                  })
                : { nullValue: null },
          }
        : {}),
    };

    const docName = `projects/${fb.projectId}/databases/${fb.databaseId}/documents/admin_secrets/runtime`;
    const commitUrl = `https://firestore.googleapis.com/v1/projects/${fb.projectId}/databases/${fb.databaseId}/documents:commit`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            updateTransforms: [
              {
                fieldPath: 'updatedAt',
                setToServerValue: 'REQUEST_TIME',
              },
            ],
          },
        ],
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (resp.status === 403) {
      lastSyncState = {
        synced: false,
        lastSyncedAt: lastSyncState.lastSyncedAt,
        warning:
          'Keys saved on server disk, but Firestore blocked permanent sync until you publish the updated firestore.rules in Firebase Console.',
        rulesUpdateRequired: true,
      };
      return getFirestoreSyncStatus();
    }

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      lastSyncState = {
        synced: false,
        lastSyncedAt: lastSyncState.lastSyncedAt,
        warning: `Firestore sync warning (HTTP ${resp.status}): ${errText.slice(0, 140)}`,
        rulesUpdateRequired: false,
      };
      return getFirestoreSyncStatus();
    }

    lastSyncState = {
      synced: true,
      lastSyncedAt: new Date().toISOString(),
      warning: null,
      rulesUpdateRequired: false,
    };
    return getFirestoreSyncStatus();
  } catch (err) {
    lastSyncState = {
      synced: false,
      lastSyncedAt: lastSyncState.lastSyncedAt,
      warning: err instanceof Error ? err.message : 'Firestore sync failed',
      rulesUpdateRequired: false,
    };
    return getFirestoreSyncStatus();
  }
}

export async function hydrateAdminSecretsOnBoot(
  aiRouter: {
    hasAdminKeysLoaded: () => boolean;
    importPersistentSnapshot: (snap: AIRouterPersistentSnapshot) => boolean;
  },
  emailMgr: {
    hasAdminConfig: () => boolean;
    importPersistentSnapshot: (cfg: EmailRuntimeConfigStored) => boolean;
  },
  cronMgr?: {
    hasAdminConfig: () => boolean;
    importPersistentSnapshot: (cfg: CronConfigStored) => boolean;
  }
): Promise<{ hydrated: boolean; source: 'service_account' | 'skipped'; error?: string }> {
  if (!isServiceAccountConfigured()) {
    recordHydrationState({
      hydratedFromFirestore: false,
      lastHydrationError: null,
    });
    return { hydrated: false, source: 'skipped' };
  }

  try {
    const token = await getServiceAccountAccessToken();
    if (!token) {
      recordHydrationState({
        hydratedFromFirestore: false,
        lastHydrationError: 'Service account access token unavailable.',
      });
      return { hydrated: false, source: 'skipped', error: 'Service account token unavailable' };
    }

    const loaded = await loadAdminSecretsFromFirestore(token);
    if (!loaded.ok) {
      const errMsg = loaded.error || 'Unable to load admin_secrets/runtime on boot';
      recordHydrationState({
        hydratedFromFirestore: false,
        lastHydrationError: errMsg,
      });
      return { hydrated: false, source: 'service_account', error: errMsg };
    }

    if (loaded.found && loaded.data) {
      let applied = false;
      if (!aiRouter.hasAdminKeysLoaded() && (loaded.data.aiPool.customKeys?.length || 0) > 0) {
        if (aiRouter.importPersistentSnapshot(loaded.data.aiPool)) {
          applied = true;
        }
      }
      if (!emailMgr.hasAdminConfig() && loaded.data.emailConfig) {
        if (emailMgr.importPersistentSnapshot(loaded.data.emailConfig)) {
          applied = true;
        }
      }
      if (cronMgr && !cronMgr.hasAdminConfig() && loaded.data.cronConfig) {
        if (cronMgr.importPersistentSnapshot(loaded.data.cronConfig)) {
          applied = true;
        }
      }
      recordHydrationState({
        hydratedFromFirestore: true,
        hydratedAt: new Date().toISOString(),
        lastHydrationError: null,
      });
      return { hydrated: applied, source: 'service_account' };
    }

    recordHydrationState({
      hydratedFromFirestore: true,
      hydratedAt: new Date().toISOString(),
      lastHydrationError: null,
    });
    return { hydrated: false, source: 'service_account' };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Boot hydration failed';
    recordHydrationState({
      hydratedFromFirestore: false,
      lastHydrationError: errMsg.slice(0, 180),
    });
    return { hydrated: false, source: 'service_account', error: errMsg };
  }
}
