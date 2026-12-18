import fs from 'fs';
import path from 'path';

export type EmailProviderChoice = 'smtp';

export interface EmailRuntimeConfigStored {
  provider: EmailProviderChoice;
  senderEmail?: string;
  senderName?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom?: string;
  updatedAt: string;
}

export interface EmailConfigPublicStatus {
  source: 'admin' | 'env' | 'none';
  configured: boolean;
  primaryProvider: 'python_smtp' | 'manual';
  providerLabel: string;
  senderEmail: string;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  keyHint: string;
  hasEnvFallback: boolean;
  updatedAt: string | null;
}

export interface PreparedSmtpConfigInput {
  provider: EmailProviderChoice;
  senderName: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  updatedAt: string;
}

export const DEFAULT_GMAIL_SMTP_HOST = 'smtp.gmail.com';

const STRICT_EMAIL_RE =
  /^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$/;

const DUMMY_PASS_SET = new Set([
  'password',
  '12345678',
  '123456789',
  'abcdefghijklmnop',
  'app-password',
  'your-app-password',
  'changeme',
]);

function cleanLine(value: unknown, maxLen = 180): string {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractEmailAddress(raw: string): string {
  const match = raw.match(/<([^<>]+)>/);
  return (match ? match[1] : raw).trim();
}

function isValidEmail(raw: string): boolean {
  const addr = extractEmailAddress(raw);
  return Boolean(addr) && STRICT_EMAIL_RE.test(addr);
}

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

function getEmailRuntimeConfigPath(): string {
  const explicit = (process.env.RUNTIME_EMAIL_CONFIG_PATH || '').trim();
  if (explicit) return path.resolve(explicit);
  const aiCfg = (process.env.RUNTIME_CONFIG_PATH || '').trim();
  if (aiCfg) {
    return path.join(path.dirname(path.resolve(aiCfg)), 'hireme-email-runtime.json');
  }
  const preferred = path.join(resolvePersistentDir(), 'hireme-email-runtime.json');
  if (fs.existsSync(preferred)) return preferred;
  const legacyTmp = path.resolve('/tmp', 'hireme-email-runtime.json');
  if (fs.existsSync(legacyTmp)) return legacyTmp;
  return preferred;
}

export function normalizeGoogleSmtpHost(explicitHost: string): string {
  const raw = explicitHost.trim().toLowerCase();
  if (!raw) return DEFAULT_GMAIL_SMTP_HOST;
  if (raw === 'smtp.gmail.com' || raw === 'smtp-relay.gmail.com') return raw;
  if (raw === 'localhost' || raw === '127.0.0.1') return raw;
  return DEFAULT_GMAIL_SMTP_HOST;
}

export function normalizeGoogleSmtpPass(rawPass: unknown, host: string): string {
  const cleaned = String(rawPass ?? '')
    .replace(/[\r\n\0\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim();
  if (!cleaned) return '';
  const lowerHost = host.toLowerCase();
  if (lowerHost.includes('gmail.com') || lowerHost === DEFAULT_GMAIL_SMTP_HOST) {
    return cleaned.replace(/\s+/g, '').slice(0, 200);
  }
  return cleaned.slice(0, 200);
}

function normalizeSmtpPort(explicitPort: number): number {
  if (explicitPort === 465 || explicitPort === 587) return explicitPort;
  if (Number.isInteger(explicitPort) && explicitPort > 0 && explicitPort <= 65535) {
    return explicitPort;
  }
  return 587;
}

class EmailRuntimeManager {
  private runtime: EmailRuntimeConfigStored | null = null;

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    const cfgPath = getEmailRuntimeConfigPath();
    try {
      if (!fs.existsSync(cfgPath)) return;
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as EmailRuntimeConfigStored;
      if (parsed && parsed.provider === 'smtp' && parsed.smtpUser && parsed.smtpPass) {
        const host = normalizeGoogleSmtpHost(parsed.smtpHost || '');
        const pass = normalizeGoogleSmtpPass(parsed.smtpPass, host);
        const user = extractEmailAddress(cleanLine(parsed.smtpUser, 140)).toLowerCase();
        if (pass && isValidEmail(user)) {
          this.runtime = {
            provider: 'smtp',
            senderName: cleanLine(parsed.senderName || 'HireMe', 80) || 'HireMe',
            smtpHost: host,
            smtpPort: normalizeSmtpPort(Number(parsed.smtpPort || 587)),
            smtpUser: user,
            smtpPass: pass,
            smtpFrom: extractEmailAddress(cleanLine(parsed.smtpFrom || user, 140)).toLowerCase() || user,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
          };
          return;
        }
      }
      // Clean up legacy Brevo/Resend/incomplete runtime configs
      this.runtime = null;
      this.persistToDisk();
    } catch {
      // Ignore corrupt runtime file
    }
  }

  private persistToDisk(): void {
    const cfgPath = getEmailRuntimeConfigPath();
    try {
      fs.mkdirSync(path.dirname(cfgPath), { recursive: true, mode: 0o700 });
      if (!this.runtime) {
        if (fs.existsSync(cfgPath)) {
          fs.unlinkSync(cfgPath);
        }
        return;
      }
      fs.writeFileSync(cfgPath, JSON.stringify(this.runtime), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Non-fatal on read-only FS
    }
  }

  public hasAdminConfig(): boolean {
    return Boolean(this.runtime && this.runtime.provider === 'smtp' && this.runtime.smtpUser && this.runtime.smtpPass);
  }

  public exportPersistentSnapshot(): EmailRuntimeConfigStored | null {
    return this.runtime ? { ...this.runtime } : null;
  }

  /**
   * Restores persisted email config from Firestore. Returns true if a legacy
   * non-Gmail provider was stripped so Firestore can be healed automatically.
   */
  public importPersistentSnapshot(saved: EmailRuntimeConfigStored | null | undefined): boolean {
    if (!saved) return false;
    if (saved.provider !== 'smtp' || !saved.smtpUser || !saved.smtpPass) {
      this.runtime = null;
      this.persistToDisk();
      return true;
    }
    const host = normalizeGoogleSmtpHost(saved.smtpHost || '');
    const user = extractEmailAddress(cleanLine(saved.smtpUser, 140)).toLowerCase();
    const pass = normalizeGoogleSmtpPass(saved.smtpPass, host);
    if (!pass || !isValidEmail(user)) {
      this.runtime = null;
      this.persistToDisk();
      return true;
    }
    this.runtime = {
      provider: 'smtp',
      senderName: cleanLine(saved.senderName || 'HireMe', 80) || 'HireMe',
      smtpHost: host,
      smtpPort: normalizeSmtpPort(Number(saved.smtpPort || 587)),
      smtpUser: user,
      smtpPass: pass,
      smtpFrom: extractEmailAddress(cleanLine(saved.smtpFrom || user, 140)).toLowerCase() || user,
      updatedAt: saved.updatedAt || new Date().toISOString(),
    };
    this.persistToDisk();
    return false;
  }

  private hasEnvEmailConfigured(): boolean {
    const smtpUser = extractEmailAddress((process.env.SMTP_USER || '').trim()).toLowerCase();
    const host = normalizeGoogleSmtpHost(process.env.SMTP_HOST || '');
    const smtpPass = normalizeGoogleSmtpPass(process.env.SMTP_PASS || '', host);
    const smtpFrom = extractEmailAddress((process.env.SMTP_FROM || smtpUser).trim()).toLowerCase();
    return Boolean(host && smtpUser && smtpPass && isValidEmail(smtpUser) && isValidEmail(smtpFrom));
  }

  public prepareRuntimeConfig(input: {
    provider?: string;
    senderName?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    smtpFrom?: string;
  }): PreparedSmtpConfigInput {
    if (input.provider && input.provider !== 'smtp') {
      throw new Error('Only Google Mail (Gmail SMTP) delivery is supported.');
    }

    const smtpUser = extractEmailAddress(cleanLine(input.smtpUser, 140)).toLowerCase();
    if (!isValidEmail(smtpUser)) {
      throw new Error('Enter a valid Gmail or Google Workspace email address (e.g. you@gmail.com).');
    }

    const smtpHost = normalizeGoogleSmtpHost(cleanLine(input.smtpHost, 140));
    const smtpPort = normalizeSmtpPort(Number(input.smtpPort || 587));
    const senderName = cleanLine(input.senderName || 'HireMe', 80) || 'HireMe';

    let smtpPass = normalizeGoogleSmtpPass(input.smtpPass, smtpHost);
    if (
      !smtpPass &&
      this.runtime?.provider === 'smtp' &&
      this.runtime.smtpPass &&
      (this.runtime.smtpUser || '').toLowerCase() === smtpUser
    ) {
      smtpPass = this.runtime.smtpPass;
    }

    if (!smtpPass || smtpPass.length < 8) {
      throw new Error(
        'Enter your 16-character Google App Password (turn on 2-Step Verification and create one under Google Account -> App Passwords).'
      );
    }
    if (DUMMY_PASS_SET.has(smtpPass.toLowerCase())) {
      throw new Error('Enter a real Google App Password instead of a placeholder value.');
    }

    const rawFrom = cleanLine(input.smtpFrom || smtpUser, 140);
    const smtpFrom = extractEmailAddress(rawFrom).toLowerCase() || smtpUser;
    if (!isValidEmail(smtpFrom)) {
      throw new Error('Enter a valid sender email address.');
    }

    return {
      provider: 'smtp',
      senderName,
      smtpHost,
      smtpPort,
      smtpUser,
      smtpPass,
      smtpFrom,
      updatedAt: new Date().toISOString(),
    };
  }

  public commitRuntimeConfig(prepared: PreparedSmtpConfigInput): EmailConfigPublicStatus {
    this.runtime = {
      provider: 'smtp',
      senderName: prepared.senderName,
      smtpHost: prepared.smtpHost,
      smtpPort: prepared.smtpPort,
      smtpUser: prepared.smtpUser,
      smtpPass: prepared.smtpPass,
      smtpFrom: prepared.smtpFrom,
      updatedAt: prepared.updatedAt,
    };
    this.persistToDisk();
    return this.getPublicStatus();
  }

  public setRuntimeConfig(input: {
    provider?: string;
    senderName?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    smtpFrom?: string;
  }): EmailConfigPublicStatus {
    const prepared = this.prepareRuntimeConfig(input);
    return this.commitRuntimeConfig(prepared);
  }

  public clearRuntimeConfig(): EmailConfigPublicStatus {
    this.runtime = null;
    this.persistToDisk();
    return this.getPublicStatus();
  }

  /**
   * Builds effective env vars passed to python_agents/email_agent.py and Node SMTP fallback.
   * Exclusively configures Google Mail SMTP and clears legacy third-party email API keys.
   */
  public getEffectiveEmailEnv(): Record<string, string> {
    const clearedLegacy = {
      BREVO_API_KEY: '',
      BREVO_SENDER_EMAIL: '',
      RESEND_API_KEY: '',
      RESEND_FROM: '',
    };

    if (!this.runtime) {
      const smtpUser = extractEmailAddress((process.env.SMTP_USER || '').trim()).toLowerCase();
      const smtpHost = smtpUser ? normalizeGoogleSmtpHost(process.env.SMTP_HOST || '') : '';
      const smtpPass = normalizeGoogleSmtpPass(process.env.SMTP_PASS || '', smtpHost || DEFAULT_GMAIL_SMTP_HOST);
      const smtpFrom = extractEmailAddress((process.env.SMTP_FROM || smtpUser).trim()).toLowerCase();
      return {
        ...clearedLegacy,
        SMTP_HOST: smtpHost,
        SMTP_PORT: String(normalizeSmtpPort(Number(process.env.SMTP_PORT || 587))),
        SMTP_USER: smtpUser,
        SMTP_PASS: smtpPass,
        SMTP_FROM: smtpFrom,
        SMTP_SENDER_NAME: cleanLine(process.env.SMTP_SENDER_NAME || 'HireMe', 80) || 'HireMe',
      };
    }

    return {
      ...clearedLegacy,
      SMTP_HOST: this.runtime.smtpHost || DEFAULT_GMAIL_SMTP_HOST,
      SMTP_PORT: String(this.runtime.smtpPort || 587),
      SMTP_USER: this.runtime.smtpUser || '',
      SMTP_PASS: this.runtime.smtpPass || '',
      SMTP_FROM: this.runtime.smtpFrom || this.runtime.smtpUser || '',
      SMTP_SENDER_NAME: this.runtime.senderName || 'HireMe',
    };
  }

  public getPublicStatus(): EmailConfigPublicStatus {
    const hasEnvFallback = this.hasEnvEmailConfigured();

    if (this.runtime) {
      const host = this.runtime.smtpHost || DEFAULT_GMAIL_SMTP_HOST;
      const port = this.runtime.smtpPort || 587;
      return {
        source: 'admin',
        configured: true,
        primaryProvider: 'python_smtp',
        providerLabel: `Google Mail SMTP (${host}:${port} · Admin Panel)`,
        senderEmail: this.runtime.smtpFrom || this.runtime.smtpUser || '',
        senderName: this.runtime.senderName || 'HireMe',
        smtpHost: host,
        smtpPort: port,
        smtpUser: this.runtime.smtpUser || '',
        keyHint: maskSecret(this.runtime.smtpPass || ''),
        hasEnvFallback,
        updatedAt: this.runtime.updatedAt,
      };
    }

    const env = this.getEffectiveEmailEnv();
    if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && isValidEmail(env.SMTP_FROM || env.SMTP_USER)) {
      return {
        source: 'env',
        configured: true,
        primaryProvider: 'python_smtp',
        providerLabel: `Google Mail SMTP (${env.SMTP_HOST}:${env.SMTP_PORT} · Env)`,
        senderEmail: env.SMTP_FROM || env.SMTP_USER,
        senderName: env.SMTP_SENDER_NAME || 'HireMe',
        smtpHost: env.SMTP_HOST,
        smtpPort: Number(env.SMTP_PORT || 587),
        smtpUser: env.SMTP_USER,
        keyHint: maskSecret(env.SMTP_PASS),
        hasEnvFallback,
        updatedAt: null,
      };
    }

    return {
      source: 'none',
      configured: false,
      primaryProvider: 'manual',
      providerLabel: 'Not Configured (Browser Dispatch Fallback)',
      senderEmail: '',
      senderName: 'HireMe',
      smtpHost: DEFAULT_GMAIL_SMTP_HOST,
      smtpPort: 587,
      smtpUser: '',
      keyHint: '',
      hasEnvFallback,
      updatedAt: null,
    };
  }
}

export const emailConfigManager = new EmailRuntimeManager();
