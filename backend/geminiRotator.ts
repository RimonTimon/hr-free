import fs from 'fs';
import path from 'path';
import {
  GoogleGenAI,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

export type RotationStrategy = 'round_robin' | 'least_used' | 'failover';
export type AIProvider = 'gemini' | 'groq' | 'openai_compatible';

export interface ProviderMetadata {
  id: AIProvider;
  label: string;
  defaultModel: string;
  presetModels: string[];
  configuredKeys: number;
  envHint: string;
}

interface KeySlotInternal {
  slotId: string;
  provider: AIProvider;
  envVarName: string;
  apiKey: string;
  requestsHandled: number;
  errorCount: number;
  cooldownUntil: number;
  lastUsedAt: string | null;
  enabled: boolean;
}

export interface KeySlotPublicStatus {
  slotId: string;
  provider: AIProvider;
  envVarName: string;
  status: 'active' | 'cooldown' | 'disabled';
  requestsHandled: number;
  errorCount: number;
  cooldownRemainingSec: number;
  lastUsedAt: string | null;
}

const PROVIDER_ENV_KEYS: Record<AIProvider, string[]> = {
  gemini: [
    'GEMINI_API_KEY',
    'GEMINI_API_KEY_2',
    'GEMINI_API_KEY_3',
    'GEMINI_API_KEY_4',
    'GEMINI_API_KEY_5',
  ],
  groq: [
    'GROQ_API_KEY',
    'GROQ_API_KEY_2',
    'GROQ_API_KEY_3',
    'GROQ_API_KEY_4',
    'GROQ_API_KEY_5',
  ],
  openai_compatible: [
    'OPENAI_API_KEY',
    'OPENAI_API_KEY_2',
    'CUSTOM_AI_API_KEY',
  ],
};

export const PROVIDER_CATALOG: Record<
  AIProvider,
  { label: string; defaultModel: string; presetModels: string[]; envHint: string }
> = {
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    presetModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-flash-lite'],
    envHint: 'GEMINI_API_KEY .. GEMINI_API_KEY_5',
  },
  groq: {
    label: 'Groq Cloud (Fast LPU)',
    defaultModel: 'llama-3.3-70b-versatile',
    presetModels: [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'meta-llama/llama-4-scout-17b-16e-instruct',
      'qwen/qwen3-32b',
      'openai/gpt-oss-120b',
      'openai/gpt-oss-20b',
    ],
    envHint: 'GROQ_API_KEY .. GROQ_API_KEY_5',
  },
  openai_compatible: {
    label: 'OpenAI / OpenRouter / Custom',
    defaultModel: 'gpt-4o-mini',
    presetModels: ['gpt-4o-mini', 'gpt-4o', 'deepseek-chat'],
    envHint: 'OPENAI_API_KEY / CUSTOM_AI_API_KEY + OPENAI_BASE_URL',
  },
};

const RUNTIME_CONFIG_PATH = path.resolve('/tmp', 'hireme-ai-runtime.json');

function redactSecrets(msg: string): string {
  return msg
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/gsk_[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
}

function summarizeSchema(schema: unknown): string {
  if (!schema || typeof schema !== 'object') return '';
  try {
    return JSON.stringify(schema);
  } catch {
    return '';
  }
}

class MultiProviderAIRouter {
  private slots: KeySlotInternal[] = [];
  private strategy: RotationStrategy = 'round_robin';
  private provider: AIProvider = 'gemini';
  private model: string = PROVIDER_CATALOG.gemini.defaultModel;
  private customBaseUrl: string = '';
  private rrCursor = 0;

  constructor() {
    this.reloadFromEnv();
    this.initDefaults();
  }

  private initDefaults(): void {
    const envProvider = (process.env.AI_PROVIDER || '').trim().toLowerCase();
    if (envProvider === 'gemini' || envProvider === 'groq' || envProvider === 'openai_compatible') {
      this.provider = envProvider;
    } else {
      const geminiCount = this.slots.filter((s) => s.provider === 'gemini').length;
      const groqCount = this.slots.filter((s) => s.provider === 'groq').length;
      const openaiCount = this.slots.filter((s) => s.provider === 'openai_compatible').length;
      if (geminiCount > 0) {
        this.provider = 'gemini';
      } else if (groqCount > 0) {
        this.provider = 'groq';
      } else if (openaiCount > 0) {
        this.provider = 'openai_compatible';
      } else {
        this.provider = 'gemini';
      }
    }

    this.customBaseUrl = (
      process.env.OPENAI_BASE_URL ||
      process.env.CUSTOM_AI_BASE_URL ||
      'https://api.openai.com/v1'
    ).trim();

    const envModel = (
      process.env.AI_MODEL ||
      (this.provider === 'groq' ? process.env.GROQ_MODEL : process.env.GEMINI_MODEL) ||
      ''
    ).trim();
    this.model = envModel || PROVIDER_CATALOG[this.provider].defaultModel;

    // Load persisted runtime override if saved from Super Admin Panel
    try {
      if (fs.existsSync(RUNTIME_CONFIG_PATH)) {
        const saved = JSON.parse(fs.readFileSync(RUNTIME_CONFIG_PATH, 'utf8')) as {
          provider?: AIProvider;
          model?: string;
          customBaseUrl?: string;
          strategy?: RotationStrategy;
        };
        if (
          saved.provider &&
          (saved.provider === 'gemini' ||
            saved.provider === 'groq' ||
            saved.provider === 'openai_compatible')
        ) {
          this.provider = saved.provider;
        }
        if (saved.model && typeof saved.model === 'string' && saved.model.trim()) {
          this.model = saved.model.trim().slice(0, 120);
        }
        if (saved.customBaseUrl && typeof saved.customBaseUrl === 'string') {
          this.customBaseUrl = saved.customBaseUrl.trim().slice(0, 240);
        }
        if (
          saved.strategy &&
          (saved.strategy === 'round_robin' ||
            saved.strategy === 'least_used' ||
            saved.strategy === 'failover')
        ) {
          this.strategy = saved.strategy;
        }
      }
    } catch {
      // Ignore corrupt tmp config
    }
  }

  private persistRuntimeConfig(): void {
    try {
      fs.writeFileSync(
        RUNTIME_CONFIG_PATH,
        JSON.stringify({
          provider: this.provider,
          model: this.model,
          customBaseUrl: this.customBaseUrl,
          strategy: this.strategy,
        }),
        'utf8'
      );
    } catch {
      // Non-fatal on read-only FS
    }
  }

  public reloadFromEnv(): void {
    const existingStats = new Map(this.slots.map((s) => [`${s.provider}:${s.envVarName}`, s]));
    const loaded: KeySlotInternal[] = [];

    (Object.keys(PROVIDER_ENV_KEYS) as AIProvider[]).forEach((provider) => {
      PROVIDER_ENV_KEYS[provider].forEach((envVarName, idx) => {
        const val = (process.env[envVarName] || '').trim();
        if (!val || val === 'MY_GEMINI_API_KEY') return;
        const prev = existingStats.get(`${provider}:${envVarName}`);
        loaded.push({
          slotId: `${provider}-${idx + 1}`,
          provider,
          envVarName,
          apiKey: val,
          requestsHandled: prev?.requestsHandled ?? 0,
          errorCount: prev?.errorCount ?? 0,
          cooldownUntil: prev?.cooldownUntil ?? 0,
          lastUsedAt: prev?.lastUsedAt ?? null,
          enabled: prev?.enabled ?? true,
        });
      });
    });

    this.slots = loaded;
  }

  public getProvider(): AIProvider {
    return this.provider;
  }

  public getActiveModel(): string {
    return this.model || PROVIDER_CATALOG[this.provider].defaultModel;
  }

  public getCustomBaseUrl(): string {
    return this.customBaseUrl || 'https://api.openai.com/v1';
  }

  public setProviderConfig(opts: {
    provider?: AIProvider;
    model?: string;
    customBaseUrl?: string;
  }): void {
    if (
      opts.provider &&
      (opts.provider === 'gemini' || opts.provider === 'groq' || opts.provider === 'openai_compatible')
    ) {
      const changedProvider = opts.provider !== this.provider;
      this.provider = opts.provider;
      if (changedProvider && (!opts.model || !opts.model.trim())) {
        this.model = PROVIDER_CATALOG[opts.provider].defaultModel;
      }
    }
    if (typeof opts.model === 'string' && opts.model.trim()) {
      this.model = opts.model.trim().slice(0, 120);
    }
    if (typeof opts.customBaseUrl === 'string' && opts.customBaseUrl.trim()) {
      const clean = opts.customBaseUrl.trim().slice(0, 240).replace(/\/+$/, '');
      if (/^https?:\/\//i.test(clean)) {
        this.customBaseUrl = clean;
      }
    }
    this.persistRuntimeConfig();
  }

  public getStrategy(): RotationStrategy {
    return this.strategy;
  }

  public setStrategy(strategy: RotationStrategy): void {
    if (strategy === 'round_robin' || strategy === 'least_used' || strategy === 'failover') {
      this.strategy = strategy;
      this.persistRuntimeConfig();
    }
  }

  public toggleSlot(slotId: string, enabled: boolean): boolean {
    const slot = this.slots.find((s) => s.slotId === slotId);
    if (!slot) return false;
    const otherEnabled = this.slots.filter(
      (s) => s.provider === slot.provider && s.slotId !== slotId && s.enabled
    );
    if (!enabled && otherEnabled.length === 0) return false;
    slot.enabled = enabled;
    return true;
  }

  public resetCooldowns(): void {
    this.slots.forEach((s) => {
      s.cooldownUntil = 0;
    });
  }

  public hasConfiguredKeysFor(provider: AIProvider): boolean {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }
    return this.slots.some((s) => s.provider === provider && s.enabled);
  }

  public getPublicStatus(): {
    provider: AIProvider;
    model: string;
    customBaseUrl: string;
    providers: ProviderMetadata[];
    strategy: RotationStrategy;
    totalConfiguredSlots: number;
    activeSlots: number;
    totalRequests: number;
    slots: KeySlotPublicStatus[];
  } {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }
    const now = Date.now();
    const providerSlots = this.slots.filter((s) => s.provider === this.provider);

    const slots: KeySlotPublicStatus[] = providerSlots.map((s) => {
      const remaining = Math.max(0, Math.ceil((s.cooldownUntil - now) / 1000));
      const status: KeySlotPublicStatus['status'] = !s.enabled
        ? 'disabled'
        : remaining > 0
          ? 'cooldown'
          : 'active';
      return {
        slotId: s.slotId,
        provider: s.provider,
        envVarName: s.envVarName,
        status,
        requestsHandled: s.requestsHandled,
        errorCount: s.errorCount,
        cooldownRemainingSec: remaining,
        lastUsedAt: s.lastUsedAt,
      };
    });

    const providers: ProviderMetadata[] = (Object.keys(PROVIDER_CATALOG) as AIProvider[]).map((id) => ({
      id,
      label: PROVIDER_CATALOG[id].label,
      defaultModel: PROVIDER_CATALOG[id].defaultModel,
      presetModels: PROVIDER_CATALOG[id].presetModels,
      configuredKeys: this.slots.filter((s) => s.provider === id).length,
      envHint: PROVIDER_CATALOG[id].envHint,
    }));

    return {
      provider: this.provider,
      model: this.getActiveModel(),
      customBaseUrl: this.getCustomBaseUrl(),
      providers,
      strategy: this.strategy,
      totalConfiguredSlots: slots.length,
      activeSlots: slots.filter((s) => s.status === 'active').length,
      totalRequests: slots.reduce((sum, s) => sum + s.requestsHandled, 0),
      slots,
    };
  }

  private pickSlot(provider: AIProvider, excludedSlotIds: Set<string>): KeySlotInternal | null {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }
    const now = Date.now();
    const candidates = this.slots.filter(
      (s) =>
        s.provider === provider &&
        s.enabled &&
        !excludedSlotIds.has(s.slotId) &&
        s.cooldownUntil <= now
    );

    if (candidates.length === 0) {
      const enabledRemaining = this.slots.filter(
        (s) => s.provider === provider && s.enabled && !excludedSlotIds.has(s.slotId)
      );
      if (enabledRemaining.length === 0) return null;
      enabledRemaining.sort((a, b) => a.cooldownUntil - b.cooldownUntil);
      return enabledRemaining[0];
    }

    if (this.strategy === 'least_used') {
      const sorted = [...candidates].sort((a, b) => a.requestsHandled - b.requestsHandled);
      return sorted[0];
    }

    if (this.strategy === 'failover') {
      return candidates[0];
    }

    const picked = candidates[this.rrCursor % candidates.length];
    this.rrCursor = (this.rrCursor + 1) % Math.max(candidates.length, 1);
    return picked;
  }

  private extractTextPrompt(contents: GenerateContentParameters['contents']): string {
    if (typeof contents === 'string') return contents;
    if (contents && typeof contents === 'object' && 'parts' in contents && Array.isArray(contents.parts)) {
      return contents.parts
        .map((p) => (p && typeof p === 'object' && 'text' in p ? String(p.text || '') : ''))
        .filter(Boolean)
        .join('\n\n');
    }
    return String(contents ?? '');
  }

  private async callOpenAICompatible(
    provider: AIProvider,
    apiKey: string,
    model: string,
    params: GenerateContentParameters
  ): Promise<GenerateContentResponse> {
    const endpoint =
      provider === 'groq'
        ? 'https://api.groq.com/openai/v1/chat/completions'
        : `${this.getCustomBaseUrl().replace(/\/+$/, '')}/chat/completions`;

    const sysText =
      typeof params.config?.systemInstruction === 'string'
        ? params.config.systemInstruction
        : '';
    const wantsJson = params.config?.responseMimeType === 'application/json';
    const schemaObj = params.config?.responseSchema as { type?: unknown } | undefined;
    const expectsArray = schemaObj?.type === Type.ARRAY;
    const schemaSummary = summarizeSchema(schemaObj);

    const systemParts = [sysText];
    if (wantsJson) {
      if (expectsArray) {
        systemParts.push(
          `Return ONLY valid JSON as an object with a single key "items" containing the array matching this schema: ${schemaSummary}. Example: {"items": [...]}.`
        );
      } else {
        systemParts.push(
          `Return ONLY valid JSON object matching this schema: ${schemaSummary}.`
        );
      }
    }

    const userText = this.extractTextPrompt(params.contents);
    const bodyPayload: Record<string, unknown> = {
      model,
      messages: [
        ...(systemParts.filter(Boolean).length > 0
          ? [{ role: 'system', content: systemParts.filter(Boolean).join('\n\n') }]
          : []),
        { role: 'user', content: userText },
      ],
      temperature: 0.2,
    };

    if (wantsJson) {
      bodyPayload.response_format = { type: 'json_object' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`HTTP ${resp.status} from ${provider}: ${errBody.slice(0, 300)}`);
    }

    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    let text = json.choices?.[0]?.message?.content || '';

    if (wantsJson && expectsArray && text.trim()) {
      try {
        const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        const parsed = JSON.parse(cleaned) as Record<string, unknown> | unknown[];
        if (Array.isArray(parsed)) {
          text = JSON.stringify(parsed);
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.items)) {
            text = JSON.stringify(parsed.items);
          } else {
            const firstArr = Object.values(parsed).find((v) => Array.isArray(v));
            text = JSON.stringify(firstArr || []);
          }
        }
      } catch {
        // Leave text as-is for downstream parser
      }
    }

    return { text } as GenerateContentResponse;
  }

  public async generateContent(
    params: GenerateContentParameters & { forceProvider?: AIProvider }
  ): Promise<{
    response: GenerateContentResponse;
    usedSlotId: string;
    usedEnvVar: string;
    usedProvider: AIProvider;
    usedModel: string;
  }> {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }

    const activeProvider = params.forceProvider || this.provider;
    const activeModel =
      params.forceProvider && params.forceProvider !== this.provider
        ? PROVIDER_CATALOG[params.forceProvider].defaultModel
        : this.getActiveModel();

    const providerSlots = this.slots.filter((s) => s.provider === activeProvider);
    if (providerSlots.length === 0) {
      throw new Error(
        `No API key configured for ${PROVIDER_CATALOG[activeProvider].label}. Set ${PROVIDER_CATALOG[activeProvider].envHint} in environment variables.`
      );
    }

    const attempted = new Set<string>();
    let lastError: unknown = null;
    const maxAttempts = Math.min(Math.max(providerSlots.length, 1), 5);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const slot = this.pickSlot(activeProvider, attempted);
      if (!slot) break;
      attempted.add(slot.slotId);

      try {
        let response: GenerateContentResponse;
        if (activeProvider === 'gemini') {
          const ai = new GoogleGenAI({
            apiKey: slot.apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });
          response = await ai.models.generateContent({
            ...params,
            model: activeModel,
          });
        } else {
          response = await this.callOpenAICompatible(activeProvider, slot.apiKey, activeModel, params);
        }

        slot.requestsHandled += 1;
        slot.lastUsedAt = new Date().toISOString();
        return {
          response,
          usedSlotId: slot.slotId,
          usedEnvVar: slot.envVarName,
          usedProvider: activeProvider,
          usedModel: activeModel,
        };
      } catch (err) {
        lastError = err;
        slot.errorCount += 1;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.toLowerCase().includes('rate') || msg.toLowerCase().includes('quota')) {
          slot.cooldownUntil = Date.now() + 60_000;
          continue;
        }
        if (msg.includes('500') || msg.includes('502') || msg.includes('503') || msg.includes('UNAVAILABLE')) {
          slot.cooldownUntil = Date.now() + 15_000;
          continue;
        }
        throw new Error(redactSecrets(msg));
      }
    }

    const rawMsg =
      lastError instanceof Error
        ? lastError.message
        : `All rotated API key slots for ${PROVIDER_CATALOG[activeProvider].label} failed or are temporarily rate-limited.`;
    throw new Error(redactSecrets(rawMsg));
  }
}

export const geminiRotator = new MultiProviderAIRouter();
