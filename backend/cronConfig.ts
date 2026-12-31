import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface CronConfigStored {
  secret: string;
  updatedAt: string;
}

export interface CronConfigPublicStatus {
  source: 'env' | 'admin' | 'none';
  configured: boolean;
  secretHint: string;
  hasEnvFallback: boolean;
  endpointPath: string;
  updatedAt: string | null;
}

const CRON_SECRET_RE = /^[\x21-\x7E]{24,256}$/;

function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function resolvePersistentDir(): string {
  const localDir = path.resolve(process.cwd(), '.hireme-runtime');
  try {
    fs.mkdirSync(localDir, { recursive: true, mode: 0o700 });
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return '/tmp';
  }
}

function resolveConfigFilePath(): string {
  const custom = (process.env.RUNTIME_CRON_CONFIG_PATH || '').trim();
  if (custom) {
    const resolved = path.resolve(custom);
    const allowedBase = path.resolve(process.cwd());
    if (resolved.startsWith(allowedBase + path.sep) || resolved.startsWith('/tmp/')) {
      return resolved;
    }
  }
  return path.join(resolvePersistentDir(), 'cron-config.json');
}

class CronRuntimeManager {
  private adminConfig: CronConfigStored | null = null;
  private readonly configPath: string;

  constructor() {
    this.configPath = resolveConfigFilePath();
    this.loadFromDisk();
  }

  private getEnvSecret(): string {
    const raw = (process.env.CRON_SECRET || '').trim();
    return raw;
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.configPath)) return;
      const raw = fs.readFileSync(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CronConfigStored>;
      const secret = typeof parsed?.secret === 'string' ? parsed.secret.trim() : '';
      if (!CRON_SECRET_RE.test(secret)) return;
      this.adminConfig = {
        secret,
        updatedAt:
          typeof parsed.updatedAt === 'string' && parsed.updatedAt
            ? parsed.updatedAt.slice(0, 64)
            : new Date().toISOString(),
      };
    } catch {
      // Ignore unreadable runtime cache file
    }
  }

  private saveToDisk(): void {
    try {
      const dir = path.dirname(this.configPath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!this.adminConfig) {
        if (fs.existsSync(this.configPath)) {
          fs.unlinkSync(this.configPath);
        }
        return;
      }
      const tmpPath = `${this.configPath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.adminConfig), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, this.configPath);
    } catch {
      // Best-effort disk persistence; Firestore remains primary backup when configured
    }
  }

  hasAdminConfig(): boolean {
    return Boolean(this.adminConfig?.secret);
  }

  getEffectiveSecret(): string {
    const envSecret = this.getEnvSecret();
    if (envSecret) return envSecret;
    return this.adminConfig?.secret || '';
  }

  generateSecret(): string {
    return crypto.randomBytes(32).toString('hex');
  }

  setRuntimeSecret(rawSecret?: string, shouldGenerate?: boolean): {
    status: CronConfigPublicStatus;
    secretForOnce: string;
  } {
    const candidate = shouldGenerate
      ? this.generateSecret()
      : String(rawSecret || '').trim();

    if (!CRON_SECRET_RE.test(candidate)) {
      throw new Error(
        'Cron secret must be 24–256 printable characters with no spaces.'
      );
    }

    this.adminConfig = {
      secret: candidate,
      updatedAt: new Date().toISOString(),
    };
    this.saveToDisk();

    return {
      status: this.getPublicStatus(),
      secretForOnce: candidate,
    };
  }

  clearRuntimeConfig(): CronConfigPublicStatus {
    this.adminConfig = null;
    this.saveToDisk();
    return this.getPublicStatus();
  }

  exportPersistentSnapshot(): CronConfigStored | null {
    if (!this.adminConfig?.secret) return null;
    return {
      secret: this.adminConfig.secret,
      updatedAt: this.adminConfig.updatedAt,
    };
  }

  importPersistentSnapshot(snap: CronConfigStored | null | undefined): boolean {
    if (!snap || typeof snap.secret !== 'string') return false;
    const clean = snap.secret.trim();
    if (!CRON_SECRET_RE.test(clean)) return false;
    this.adminConfig = {
      secret: clean,
      updatedAt:
        typeof snap.updatedAt === 'string' && snap.updatedAt
          ? snap.updatedAt.slice(0, 64)
          : new Date().toISOString(),
    };
    this.saveToDisk();
    return true;
  }

  getPublicStatus(): CronConfigPublicStatus {
    const envSecret = this.getEnvSecret();
    if (envSecret) {
      return {
        source: 'env',
        configured: true,
        secretHint: maskSecret(envSecret),
        hasEnvFallback: true,
        endpointPath: '/api/cron/run-retention',
        updatedAt: this.adminConfig?.updatedAt || null,
      };
    }
    if (this.adminConfig?.secret) {
      return {
        source: 'admin',
        configured: true,
        secretHint: maskSecret(this.adminConfig.secret),
        hasEnvFallback: false,
        endpointPath: '/api/cron/run-retention',
        updatedAt: this.adminConfig.updatedAt,
      };
    }
    return {
      source: 'none',
      configured: false,
      secretHint: '',
      hasEnvFallback: false,
      endpointPath: '/api/cron/run-retention',
      updatedAt: null,
    };
  }
}

export const cronConfigManager = new CronRuntimeManager();
