import { GoogleGenAI, type GenerateContentParameters, type GenerateContentResponse } from '@google/genai';

export type RotationStrategy = 'round_robin' | 'least_used' | 'failover';

interface KeySlotInternal {
  slotId: string;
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
  envVarName: string;
  status: 'active' | 'cooldown' | 'disabled';
  requestsHandled: number;
  errorCount: number;
  cooldownRemainingSec: number;
  lastUsedAt: string | null;
}

const ENV_KEY_CANDIDATES = [
  'GEMINI_API_KEY',
  'GEMINI_API_KEY_2',
  'GEMINI_API_KEY_3',
  'GEMINI_API_KEY_4',
  'GEMINI_API_KEY_5',
];

class FreeApiKeyRotator {
  private slots: KeySlotInternal[] = [];
  private strategy: RotationStrategy = 'round_robin';
  private rrCursor = 0;

  constructor() {
    this.reloadFromEnv();
  }

  public reloadFromEnv(): void {
    const existingStats = new Map(this.slots.map((s) => [s.envVarName, s]));
    const loaded: KeySlotInternal[] = [];

    ENV_KEY_CANDIDATES.forEach((envVarName, idx) => {
      const val = (process.env[envVarName] || '').trim();
      if (!val || val === 'MY_GEMINI_API_KEY') return;
      const prev = existingStats.get(envVarName);
      loaded.push({
        slotId: `slot-${idx + 1}`,
        envVarName,
        apiKey: val,
        requestsHandled: prev?.requestsHandled ?? 0,
        errorCount: prev?.errorCount ?? 0,
        cooldownUntil: prev?.cooldownUntil ?? 0,
        lastUsedAt: prev?.lastUsedAt ?? null,
        enabled: prev?.enabled ?? true,
      });
    });

    this.slots = loaded;
  }

  public getStrategy(): RotationStrategy {
    return this.strategy;
  }

  public setStrategy(strategy: RotationStrategy): void {
    if (strategy === 'round_robin' || strategy === 'least_used' || strategy === 'failover') {
      this.strategy = strategy;
    }
  }

  public toggleSlot(slotId: string, enabled: boolean): boolean {
    const slot = this.slots.find((s) => s.slotId === slotId);
    if (!slot) return false;
    // Prevent disabling the last remaining active slot
    const otherEnabled = this.slots.filter((s) => s.slotId !== slotId && s.enabled);
    if (!enabled && otherEnabled.length === 0) return false;
    slot.enabled = enabled;
    return true;
  }

  public resetCooldowns(): void {
    this.slots.forEach((s) => {
      s.cooldownUntil = 0;
    });
  }

  public getPublicStatus(): {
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
    const slots: KeySlotPublicStatus[] = this.slots.map((s) => {
      const remaining = Math.max(0, Math.ceil((s.cooldownUntil - now) / 1000));
      const status: KeySlotPublicStatus['status'] = !s.enabled
        ? 'disabled'
        : remaining > 0
          ? 'cooldown'
          : 'active';
      return {
        slotId: s.slotId,
        envVarName: s.envVarName,
        status,
        requestsHandled: s.requestsHandled,
        errorCount: s.errorCount,
        cooldownRemainingSec: remaining,
        lastUsedAt: s.lastUsedAt,
      };
    });

    return {
      strategy: this.strategy,
      totalConfiguredSlots: slots.length,
      activeSlots: slots.filter((s) => s.status === 'active').length,
      totalRequests: slots.reduce((sum, s) => sum + s.requestsHandled, 0),
      slots,
    };
  }

  private pickSlot(excludedSlotIds: Set<string>): KeySlotInternal | null {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }
    const now = Date.now();
    const candidates = this.slots.filter(
      (s) => s.enabled && !excludedSlotIds.has(s.slotId) && s.cooldownUntil <= now
    );

    if (candidates.length === 0) {
      // Fallback: if all slots are in cooldown, try the one whose cooldown expires earliest
      const enabledRemaining = this.slots.filter((s) => s.enabled && !excludedSlotIds.has(s.slotId));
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

    // Round-robin
    const picked = candidates[this.rrCursor % candidates.length];
    this.rrCursor = (this.rrCursor + 1) % Math.max(candidates.length, 1);
    return picked;
  }

  public async generateContent(
    params: GenerateContentParameters
  ): Promise<{ response: GenerateContentResponse; usedSlotId: string; usedEnvVar: string }> {
    if (this.slots.length === 0) {
      this.reloadFromEnv();
    }
    if (this.slots.length === 0) {
      throw new Error(
        'No server-side Gemini API key found. Please ensure GEMINI_API_KEY is configured in Settings > Secrets.'
      );
    }

    const attempted = new Set<string>();
    let lastError: unknown = null;
    const maxAttempts = Math.min(Math.max(this.slots.length, 1), 5);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const slot = this.pickSlot(attempted);
      if (!slot) break;
      attempted.add(slot.slotId);

      const ai = new GoogleGenAI({
        apiKey: slot.apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      try {
        const response = await ai.models.generateContent(params);
        slot.requestsHandled += 1;
        slot.lastUsedAt = new Date().toISOString();
        return {
          response,
          usedSlotId: slot.slotId,
          usedEnvVar: slot.envVarName,
        };
      } catch (err) {
        lastError = err;
        slot.errorCount += 1;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
          slot.cooldownUntil = Date.now() + 60_000;
          continue;
        }
        // For transient 5xx errors, try next slot
        if (msg.includes('500') || msg.includes('503') || msg.includes('UNAVAILABLE')) {
          slot.cooldownUntil = Date.now() + 15_000;
          continue;
        }
        throw new Error(msg.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]').replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]'));
      }
    }

    const rawMsg = lastError instanceof Error ? lastError.message : 'All rotated Gemini API key slots failed or are temporarily rate-limited.';
    throw new Error(
      rawMsg.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]').replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]')
    );
  }
}

export const geminiRotator = new FreeApiKeyRotator();
