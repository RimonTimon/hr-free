import fs from 'fs';
import path from 'path';

export type EmailProviderChoice = 'brevo' | 'resend' | 'smtp';

export interface EmailRuntimeConfigStored {
  provider: EmailProviderChoice;
  apiKey?: string;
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
  primaryProvider: 'brevo' | 'resend' | 'python_smtp' | 'manual';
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

const STRICT_EMAIL_RE =
  /^[^\s@,;<>()[\]\\]{1,64}@[^\s@,;<>()[\]\\]{1,190}\.[^\s@,;<>()[\]\\]{2,24}$/;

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

function detectSmtpHost(user: string, explicitHost: string, explicitPort: number): { host: string; port: number } {
  let host = explicitHost.trim();
  const domain = user.includes('@') ? user.split('@')[1].toLowerCase() : '';
  if (!host && domain) {
    if (domain === 'gmail.com' || domain === 'googlemail.com') host = 'smtp.gmail.com';
    else if (domain === 'outlook.com' || domain === 'hotmail.com' || domain === 'live.com')
      host = 'smtp-mail.outlook.com';
    else if (domain === 'yahoo.com' || domain === 'yahoo.co.uk') host = 'smtp.mail.yahoo.com';
    else if (domain === 'zoho.com' || domain === 'zohomail.com') host = 'smtp.zoho.com';
  }
  const port = explicitPort > 0 && explicitPort <= 65535 ? explicitPort : 587;
  return { host, port };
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
      if (
        parsed &&
        (parsed.provider === 'brevo' || parsed.provider === 'resend' || parsed.provider === 'smtp')
      ) {
        this.runtime = parsed;
      }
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
    return Boolean(this.runtime);
  }

  public exportPersistentSnapshot(): EmailRuntimeConfigStored | null {
    return this.runtime ? { ...this.runtime } : null;
  }

  public importPersistentSnapshot(saved: EmailRuntimeConfigStored | null | undefined): void {
    if (!saved || (saved.provider !== 'brevo' && saved.provider !== 'resend' && saved.provider !== 'smtp')) {
      return;
    }
    this.runtime = { ...saved };
    this.persistToDisk();
  }

  private hasEnvEmailConfigured(): boolean {
    const brevoKey = (process.env.BREVO_API_KEY || '').trim();
    const brevoSender = (
      process.env.BREVO_SENDER_EMAIL ||
      process.env.SMTP_FROM ||
      process.env.SMTP_USER ||
      ''
    ).trim();
    if (brevoKey && isValidEmail(brevoSender)) return true;

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) return true;

    const smtpUser = (process.env.SMTP_USER || '').trim();
    const smtpPass = (process.env.SMTP_PASS || '').trim();
    const { host } = detectSmtpHost(
      smtpUser,
      process.env.SMTP_HOST || '',
      Number(process.env.SMTP_PORT || 587)
    );
    return Boolean(host && smtpUser && smtpPass && isValidEmail(process.env.SMTP_FROM || smtpUser));
  }

  public setRuntimeConfig(input: {
    provider: EmailProviderChoice;
    apiKey?: string;
    senderEmail?: string;
    senderName?: string;
    smtpHost?: string;
    smtpPort?: number;
    smtpUser?: string;
    smtpPass?: string;
    smtpFrom?: string;
  }): EmailConfigPublicStatus {
    const provider = input.provider;
    if (provider !== 'brevo' && provider !== 'resend' && provider !== 'smtp') {
      throw new Error('Select a valid email provider (Brevo, Resend, or SMTP).');
    }

    if (provider === 'brevo') {
      const apiKey = cleanLine(input.apiKey, 240);
      const senderEmail = extractEmailAddress(cleanLine(input.senderEmail, 140));
      const senderName = cleanLine(input.senderName || 'HireMe', 80) || 'HireMe';
      if (apiKey.length < 10 || /\s/.test(apiKey)) {
        throw new Error('Please enter a valid Brevo API key (e.g. xkeysib-...).');
      }
      if (!isValidEmail(senderEmail)) {
        throw new Error('Please enter a valid verified Brevo sender email address.');
      }
      this.runtime = {
        provider: 'brevo',
        apiKey,
        senderEmail,
        senderName,
        updatedAt: new Date().toISOString(),
      };
    } else if (provider === 'resend') {
      const apiKey = cleanLine(input.apiKey, 240);
      const senderEmail = cleanLine(input.senderEmail || 'HireMe <onboarding@resend.dev>', 160);
      if (apiKey.length < 10 || /\s/.test(apiKey)) {
        throw new Error('Please enter a valid Resend API key (e.g. re_...).');
      }
      if (!isValidEmail(senderEmail)) {
        throw new Error('Please enter a valid sender email (e.g. hr@yourdomain.com).');
      }
      this.runtime = {
        provider: 'resend',
        apiKey,
        senderEmail,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const smtpUser = cleanLine(input.smtpUser, 140);
      const smtpPass = String(input.smtpPass || '').replace(/[\r\n\0]/g, '').trim().slice(0, 200);
      const portRaw = Number(input.smtpPort || 587);
      const { host, port } = detectSmtpHost(smtpUser, cleanLine(input.smtpHost, 140), portRaw);
      const smtpFrom = cleanLine(input.smtpFrom || smtpUser, 160);

      if (!host) {
        throw new Error('SMTP host is required (e.g. smtp.gmail.com).');
      }
      if (!smtpUser || !smtpPass) {
        throw new Error('SMTP username and password / app password are required.');
      }
      if (!isValidEmail(smtpFrom)) {
        throw new Error('Please provide a valid From email address.');
      }
      this.runtime = {
        provider: 'smtp',
        smtpHost: host,
        smtpPort: port,
        smtpUser,
        smtpPass,
        smtpFrom,
        updatedAt: new Date().toISOString(),
      };
    }

    this.persistToDisk();
    return this.getPublicStatus();
  }

  public clearRuntimeConfig(): EmailConfigPublicStatus {
    this.runtime = null;
    this.persistToDisk();
    return this.getPublicStatus();
  }

  /**
   * Builds effective env vars passed to python_agents/email_agent.py and Node SMTP fallback.
   * When an Admin runtime override is active, only that provider's credentials are exposed
   * so email_agent.py deterministically uses the Admin's chosen provider.
   */
  public getEffectiveEmailEnv(): Record<string, string> {
    if (!this.runtime) {
      return {
        BREVO_API_KEY: (process.env.BREVO_API_KEY || '').trim(),
        BREVO_SENDER_EMAIL: (process.env.BREVO_SENDER_EMAIL || '').trim(),
        RESEND_API_KEY: (process.env.RESEND_API_KEY || '').trim(),
        RESEND_FROM: (process.env.RESEND_FROM || '').trim(),
        SMTP_HOST: (process.env.SMTP_HOST || '').trim(),
        SMTP_PORT: (process.env.SMTP_PORT || '').trim(),
        SMTP_USER: (process.env.SMTP_USER || '').trim(),
        SMTP_PASS: (process.env.SMTP_PASS || '').trim(),
        SMTP_FROM: (process.env.SMTP_FROM || '').trim(),
      };
    }

    const cleared: Record<string, string> = {
      BREVO_API_KEY: '',
      BREVO_SENDER_EMAIL: '',
      RESEND_API_KEY: '',
      RESEND_FROM: '',
      SMTP_HOST: '',
      SMTP_PORT: '',
      SMTP_USER: '',
      SMTP_PASS: '',
      SMTP_FROM: '',
    };

    if (this.runtime.provider === 'brevo') {
      const sender = this.runtime.senderName
        ? `${this.runtime.senderName} <${this.runtime.senderEmail || ''}>`
        : this.runtime.senderEmail || '';
      return {
        ...cleared,
        BREVO_API_KEY: this.runtime.apiKey || '',
        BREVO_SENDER_EMAIL: sender,
      };
    }

    if (this.runtime.provider === 'resend') {
      return {
        ...cleared,
        RESEND_API_KEY: this.runtime.apiKey || '',
        RESEND_FROM: this.runtime.senderEmail || 'HireMe <onboarding@resend.dev>',
      };
    }

    return {
      ...cleared,
      SMTP_HOST: this.runtime.smtpHost || '',
      SMTP_PORT: String(this.runtime.smtpPort || 587),
      SMTP_USER: this.runtime.smtpUser || '',
      SMTP_PASS: this.runtime.smtpPass || '',
      SMTP_FROM: this.runtime.smtpFrom || this.runtime.smtpUser || '',
    };
  }

  public getPublicStatus(): EmailConfigPublicStatus {
    const hasEnvFallback = this.hasEnvEmailConfigured();

    if (this.runtime) {
      if (this.runtime.provider === 'brevo') {
        return {
          source: 'admin',
          configured: true,
          primaryProvider: 'brevo',
          providerLabel: 'Brevo Free API (300/day · Admin Panel)',
          senderEmail: this.runtime.senderEmail || '',
          senderName: this.runtime.senderName || 'HireMe',
          smtpHost: 'api.brevo.com',
          smtpPort: 443,
          smtpUser: '',
          keyHint: maskSecret(this.runtime.apiKey || ''),
          hasEnvFallback,
          updatedAt: this.runtime.updatedAt,
        };
      }
      if (this.runtime.provider === 'resend') {
        return {
          source: 'admin',
          configured: true,
          primaryProvider: 'resend',
          providerLabel: 'Resend Free API (100/day · Admin Panel)',
          senderEmail: this.runtime.senderEmail || 'HireMe <onboarding@resend.dev>',
          senderName: 'HireMe',
          smtpHost: 'api.resend.com',
          smtpPort: 443,
          smtpUser: '',
          keyHint: maskSecret(this.runtime.apiKey || ''),
          hasEnvFallback,
          updatedAt: this.runtime.updatedAt,
        };
      }
      return {
        source: 'admin',
        configured: true,
        primaryProvider: 'python_smtp',
        providerLabel: `SMTP (${this.runtime.smtpHost}:${this.runtime.smtpPort} · Admin Panel)`,
        senderEmail: this.runtime.smtpFrom || this.runtime.smtpUser || '',
        senderName: 'HireMe',
        smtpHost: this.runtime.smtpHost || '',
        smtpPort: this.runtime.smtpPort || 587,
        smtpUser: this.runtime.smtpUser || '',
        keyHint: maskSecret(this.runtime.smtpPass || ''),
        hasEnvFallback,
        updatedAt: this.runtime.updatedAt,
      };
    }

    const env = this.getEffectiveEmailEnv();
    if (env.BREVO_API_KEY && isValidEmail(env.BREVO_SENDER_EMAIL || env.SMTP_FROM || env.SMTP_USER)) {
      return {
        source: 'env',
        configured: true,
        primaryProvider: 'brevo',
        providerLabel: 'Brevo Free API (300/day · Env)',
        senderEmail: extractEmailAddress(env.BREVO_SENDER_EMAIL || env.SMTP_FROM || env.SMTP_USER),
        senderName: 'HireMe',
        smtpHost: 'api.brevo.com',
        smtpPort: 443,
        smtpUser: '',
        keyHint: maskSecret(env.BREVO_API_KEY),
        hasEnvFallback,
        updatedAt: null,
      };
    }
    if (env.RESEND_API_KEY) {
      return {
        source: 'env',
        configured: true,
        primaryProvider: 'resend',
        providerLabel: 'Resend Free API (100/day · Env)',
        senderEmail: env.RESEND_FROM || env.SMTP_FROM || 'HireMe <onboarding@resend.dev>',
        senderName: 'HireMe',
        smtpHost: 'api.resend.com',
        smtpPort: 443,
        smtpUser: '',
        keyHint: maskSecret(env.RESEND_API_KEY),
        hasEnvFallback,
        updatedAt: null,
      };
    }
    const { host, port } = detectSmtpHost(env.SMTP_USER, env.SMTP_HOST, Number(env.SMTP_PORT || 587));
    if (host && env.SMTP_USER && env.SMTP_PASS && isValidEmail(env.SMTP_FROM || env.SMTP_USER)) {
      return {
        source: 'env',
        configured: true,
        primaryProvider: 'python_smtp',
        providerLabel: `Python smtplib (${host}:${port} · Env)`,
        senderEmail: env.SMTP_FROM || env.SMTP_USER,
        senderName: 'HireMe',
        smtpHost: host,
        smtpPort: port,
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
      providerLabel: 'Free Browser Dispatch (Gmail Web / .eml)',
      senderEmail: '',
      senderName: 'HireMe',
      smtpHost: '',
      smtpPort: 587,
      smtpUser: '',
      keyHint: '',
      hasEnvFallback,
      updatedAt: null,
    };
  }
}

export const emailConfigManager = new EmailRuntimeManager();
