import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface ServiceAccountCredentials {
  project_id?: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface ServiceAccountStatus {
  configured: boolean;
  projectId: string | null;
  clientEmail: string | null;
  hydratedFromFirestore: boolean;
  hydratedAt: string | null;
  lastHydrationError: string | null;
  lastCronPurgeAt: string | null;
  lastCronPurgedJobs: number;
  lastCronError: string | null;
}

let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;
let lastState: ServiceAccountStatus = {
  configured: false,
  projectId: null,
  clientEmail: null,
  hydratedFromFirestore: false,
  hydratedAt: null,
  lastHydrationError: null,
  lastCronPurgeAt: null,
  lastCronPurgedJobs: 0,
  lastCronError: null,
};

export function getFirebaseProjectMeta(): { projectId: string; databaseId: string } | null {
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

function parseServiceAccountCredentials(): ServiceAccountCredentials | null {
  const rawEnv = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!rawEnv) return null;

  let jsonText = rawEnv;
  if (!rawEnv.startsWith('{')) {
    try {
      const decoded = Buffer.from(rawEnv, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        jsonText = decoded;
      }
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(jsonText) as Partial<ServiceAccountCredentials>;
    if (
      typeof parsed.client_email === 'string' &&
      parsed.client_email.includes('@') &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('PRIVATE KEY')
    ) {
      return {
        project_id: typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined,
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri:
          typeof parsed.token_uri === 'string' &&
          parsed.token_uri.trim() === 'https://oauth2.googleapis.com/token'
            ? parsed.token_uri.trim()
            : 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function isServiceAccountConfigured(): boolean {
  const creds = parseServiceAccountCredentials();
  const meta = getFirebaseProjectMeta();
  const configured = Boolean(creds && meta);
  lastState.configured = configured;
  lastState.projectId = meta?.projectId || creds?.project_id || null;
  lastState.clientEmail = creds?.client_email || null;
  return configured;
}

export function getServiceAccountStatus(): ServiceAccountStatus {
  isServiceAccountConfigured();
  return { ...lastState };
}

export function recordHydrationState(update: {
  hydratedFromFirestore?: boolean;
  hydratedAt?: string | null;
  lastHydrationError?: string | null;
}): void {
  isServiceAccountConfigured();
  if (typeof update.hydratedFromFirestore === 'boolean') {
    lastState.hydratedFromFirestore = update.hydratedFromFirestore;
  }
  if (update.hydratedAt !== undefined) {
    lastState.hydratedAt = update.hydratedAt;
  }
  if (update.lastHydrationError !== undefined) {
    lastState.lastHydrationError = update.lastHydrationError;
  }
}

export function recordCronPurgeState(update: {
  lastCronPurgeAt?: string | null;
  lastCronPurgedJobs?: number;
  lastCronError?: string | null;
}): void {
  isServiceAccountConfigured();
  if (update.lastCronPurgeAt !== undefined) {
    lastState.lastCronPurgeAt = update.lastCronPurgeAt;
  }
  if (typeof update.lastCronPurgedJobs === 'number') {
    lastState.lastCronPurgedJobs = update.lastCronPurgedJobs;
  }
  if (update.lastCronError !== undefined) {
    lastState.lastCronError = update.lastCronError;
  }
}

export async function getServiceAccountAccessToken(): Promise<string | null> {
  const creds = parseServiceAccountCredentials();
  const meta = getFirebaseProjectMeta();
  if (!creds || !meta) {
    lastState.configured = false;
    return null;
  }
  lastState.configured = true;
  lastState.projectId = meta.projectId;
  lastState.clientEmail = creds.client_email;

  const nowMs = Date.now();
  if (cachedToken && nowMs < cachedToken.expiresAtMs - 60_000) {
    return cachedToken.accessToken;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: creds.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(creds.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`OAuth token exchange failed (${resp.status}): ${txt.slice(0, 140)}`);
    }
    const json = (await resp.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) {
      throw new Error('OAuth token response missing access_token');
    }
    const ttlMs = Math.max(120, Number(json.expires_in || 3600)) * 1000;
    cachedToken = {
      accessToken: json.access_token,
      expiresAtMs: nowMs + ttlMs,
    };
    return cachedToken.accessToken;
  } finally {
    clearTimeout(timer);
  }
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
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
    if ('__timestampIso' in (val as Record<string, unknown>)) {
      const iso = String((val as { __timestampIso: string }).__timestampIso);
      return { timestampValue: iso };
    }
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

export function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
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

export function decodeFirestoreDoc(docJson: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): { id: string; data: Record<string, unknown> } {
  const name = docJson.name || '';
  const id = name.split('/').pop() || '';
  const data = (fromFirestoreValue({ mapValue: { fields: docJson.fields || {} } }) || {}) as Record<
    string,
    unknown
  >;
  return { id, data };
}

function getBaseFirestoreUrl(): { baseUrl: string; rootDocPath: string } | null {
  const meta = getFirebaseProjectMeta();
  if (!meta) return null;
  const rootDocPath = `projects/${meta.projectId}/databases/${meta.databaseId}/documents`;
  return {
    baseUrl: `https://firestore.googleapis.com/v1/${rootDocPath}`,
    rootDocPath,
  };
}

export async function getServiceAccountDoc(
  docPath: string
): Promise<{ found: boolean; id: string; data: Record<string, unknown> } | null> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token) return null;

  const cleanPath = docPath.replace(/^\/+/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(`${base.baseUrl}/${cleanPath}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (resp.status === 404) {
      return { found: false, id: cleanPath.split('/').pop() || '', data: {} };
    }
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Firestore GET ${cleanPath} failed (${resp.status}): ${txt.slice(0, 140)}`);
    }
    const json = (await resp.json()) as { name?: string; fields?: Record<string, FirestoreValue> };
    const decoded = decodeFirestoreDoc(json);
    return { found: true, id: decoded.id, data: decoded.data };
  } finally {
    clearTimeout(timer);
  }
}

export async function setServiceAccountDoc(
  docPath: string,
  fieldsData: Record<string, unknown>,
  serverTimeFields: string[] = []
): Promise<boolean> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token) return false;

  const cleanPath = docPath.replace(/^\/+/, '');
  const docName = `${base.rootDocPath}/${cleanPath}`;
  const commitUrl = `${base.baseUrl}:commit`;

  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(fieldsData)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }

  const updateTransforms = serverTimeFields.map((fieldPath) => ({
    fieldPath,
    setToServerValue: 'REQUEST_TIME',
  }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            ...(updateTransforms.length > 0 ? { updateTransforms } : {}),
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Firestore SET ${cleanPath} failed (${resp.status}): ${txt.slice(0, 160)}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export async function patchServiceAccountDoc(
  docPath: string,
  fieldsData: Record<string, unknown>,
  serverTimeFields: string[] = []
): Promise<boolean> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token) return false;

  const cleanPath = docPath.replace(/^\/+/, '');
  const docName = `${base.rootDocPath}/${cleanPath}`;
  const commitUrl = `${base.baseUrl}:commit`;

  const fields: Record<string, FirestoreValue> = {};
  const fieldPaths: string[] = [];
  for (const [k, v] of Object.entries(fieldsData)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
      fieldPaths.push(k);
    }
  }

  const updateTransforms = serverTimeFields.map((fieldPath) => ({
    fieldPath,
    setToServerValue: 'REQUEST_TIME',
  }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(commitUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: docName,
              fields,
            },
            updateMask: { fieldPaths },
            ...(updateTransforms.length > 0 ? { updateTransforms } : {}),
          },
        ],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Firestore PATCH ${cleanPath} failed (${resp.status}): ${txt.slice(0, 160)}`);
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteServiceAccountDocs(docPaths: string[]): Promise<number> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token || docPaths.length === 0) return 0;

  let deleted = 0;
  const commitUrl = `${base.baseUrl}:commit`;
  for (let i = 0; i < docPaths.length; i += 200) {
    const slice = docPaths.slice(i, i + 200);
    const writes = slice.map((p) => ({
      delete: `${base.rootDocPath}/${p.replace(/^\/+/, '')}`,
    }));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(commitUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(`Firestore batch delete failed (${resp.status}): ${txt.slice(0, 160)}`);
      }
      deleted += slice.length;
    } finally {
      clearTimeout(timer);
    }
  }
  return deleted;
}

export async function listServiceAccountSubcollection(
  collectionPath: string,
  pageSize = 500
): Promise<Array<{ id: string; path: string; data: Record<string, unknown> }>> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token) return [];

  const cleanPath = collectionPath.replace(/^\/+/, '');
  const out: Array<{ id: string; path: string; data: Record<string, unknown> }> = [];
  let pageToken = '';

  do {
    const qs = new URLSearchParams({ pageSize: String(Math.min(1000, pageSize)) });
    if (pageToken) qs.set('pageToken', pageToken);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const resp = await fetch(`${base.baseUrl}/${cleanPath}?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (resp.status === 404) break;
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(`Firestore LIST ${cleanPath} failed (${resp.status}): ${txt.slice(0, 140)}`);
      }
      const json = (await resp.json()) as {
        documents?: Array<{ name?: string; fields?: Record<string, FirestoreValue> }>;
        nextPageToken?: string;
      };
      for (const d of json.documents || []) {
        const decoded = decodeFirestoreDoc(d);
        out.push({
          id: decoded.id,
          path: `${cleanPath}/${decoded.id}`,
          data: decoded.data,
        });
      }
      pageToken = json.nextPageToken || '';
    } finally {
      clearTimeout(timer);
    }
  } while (pageToken);

  return out;
}

export async function queryServiceAccountCollection(
  collectionId: string,
  filters: Array<{ field: string; op: 'EQUAL' | 'LESS_THAN_OR_EQUAL'; value: unknown }>,
  limit = 200
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const base = getBaseFirestoreUrl();
  const token = await getServiceAccountAccessToken();
  if (!base || !token) return [];

  const structuredFilters = filters.map((f) => ({
    fieldFilter: {
      field: { fieldPath: f.field },
      op: f.op,
      value: toFirestoreValue(f.value),
    },
  }));

  const where =
    structuredFilters.length === 1
      ? structuredFilters[0]
      : structuredFilters.length > 1
        ? {
            compositeFilter: {
              op: 'AND',
              filters: structuredFilters,
            },
          }
        : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(`${base.baseUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          ...(where ? { where } : {}),
          limit,
        },
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Firestore QUERY ${collectionId} failed (${resp.status}): ${txt.slice(0, 160)}`);
    }
    const rows = (await resp.json()) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreValue> };
    }>;
    const out: Array<{ id: string; data: Record<string, unknown> }> = [];
    for (const row of rows) {
      if (row.document) {
        out.push(decodeFirestoreDoc(row.document));
      }
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}
