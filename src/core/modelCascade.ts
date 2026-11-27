import { GoogleGenAI } from '@google/genai';
import type {
  ApiKeyEntry,
  ApiKeyStatusSummary,
  ModelConfig,
  ModelKeyRuntimeState,
  TargetLanguageCode,
} from '../types';
import { getTargetLanguageInfo } from './languages';
import { buildSystemPrompt } from './systemPrompt';

export const TRANSIENT_429_RETRY_DELAY_MS = 10_000;

/**
 * Priority cascade ordered from highest reasoning quality to high-capacity backup models.
 */
export const MODEL_CASCADE: readonly ModelConfig[] = [
  { id: 'gemini-4-hydrogen', inputType: 'pdf', rpm: 5, minDelayMs: 13_000 },
  { id: 'gemini-3.8-flash', inputType: 'pdf', rpm: 5, minDelayMs: 13_000 },
  { id: 'gemini-3.6-flash', inputType: 'pdf', rpm: 5, minDelayMs: 13_000 },
  { id: 'gemini-3-flash', inputType: 'pdf', rpm: 5, minDelayMs: 13_000 },
  { id: 'gemini-3.5-flash-lite', inputType: 'pdf', rpm: 15, minDelayMs: 4_500 },
  { id: 'gemini-3.1-flash-lite', inputType: 'pdf', rpm: 15, minDelayMs: 4_500 },
  { id: 'gemini-2.5-flash', inputType: 'pdf', rpm: 5, minDelayMs: 13_000 },
  { id: 'gemini-2.5-flash-lite', inputType: 'pdf', rpm: 10, minDelayMs: 6_500 },
  { id: 'gemma-4-31b-it', inputType: 'png', rpm: 30, minDelayMs: 8_000, tpmLimit: 16_000 },
  { id: 'gemma-4-26b-a4b-it', inputType: 'png', rpm: 30, minDelayMs: 8_000, tpmLimit: 16_000 },
] as const;

export interface PagePayloadProvider {
  getPdfBase64: () => Promise<string>;
  getPngBase64: () => Promise<string>;
}

export interface TranslatePageOptions {
  apiKeys: ApiKeyEntry[];
  targetLanguage: TargetLanguageCode;
  pageNumber: number;
  payloadProvider: PagePayloadProvider;
  signal?: AbortSignal;
  onModelAttempt?: (modelId: string, keyLabel: string, attempt: number) => void;
}

export interface ModelCallRequest {
  apiKey: string;
  keyId: string;
  model: ModelConfig;
  base64Data: string;
  mimeType: 'application/pdf' | 'image/png';
  pageNumber: number;
  targetLanguage: TargetLanguageCode;
  systemPrompt: string;
  signal?: AbortSignal;
}

export type ModelInvoker = (req: ModelCallRequest) => Promise<string>;

export class CascadeExhaustedError extends Error {
  public readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = 'CascadeExhaustedError';
    this.details = details;
  }
}

export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthenticationError';
  }
}

/**
 * Computes the epoch millisecond timestamp of the next midnight (00:00:00)
 * in Pacific Time (`America/Los_Angeles`), accurately handling PST/PDT transitions.
 */
export function getNextPacificMidnightMs(nowMs = Date.now()): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(new Date(nowMs));
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const hour = map.hour === 24 ? 0 : map.hour;
  const laNowAsUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  const offsetMs = laNowAsUtc - nowMs;

  const nextMidnightWallAsUtc = Date.UTC(map.year, map.month - 1, map.day + 1, 0, 0, 0);
  let candidateMs = nextMidnightWallAsUtc - offsetMs;

  const verifyParts = formatter.formatToParts(new Date(candidateMs));
  const vMap: Record<string, number> = {};
  for (const part of verifyParts) {
    if (part.type !== 'literal') {
      vMap[part.type] = Number(part.value);
    }
  }
  const vHour = vMap.hour === 24 ? 0 : vMap.hour;
  const verifyAsUtc = Date.UTC(vMap.year, vMap.month - 1, vMap.day, vHour, vMap.minute, vMap.second);
  const refinedOffsetMs = verifyAsUtc - candidateMs;
  candidateMs = nextMidnightWallAsUtc - refinedOffsetMs;

  return candidateMs;
}

export function isRateLimit429Error(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { status?: number; code?: number; message?: string; statusText?: string };
  if (err.status === 429 || err.code === 429) {
    return true;
  }
  const msg = `${err.message ?? ''} ${err.statusText ?? ''}`.toUpperCase();
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('TOO MANY REQUESTS');
}

export function isAuthenticationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as { status?: number; code?: number; message?: string };
  if (err.status === 401 || err.status === 403) {
    return true;
  }
  const msg = (err.message ?? '').toUpperCase();
  return msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('UNAUTHENTICATED');
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name: string }).name === 'AbortError')
  );
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Operation aborted', 'AbortError'));
  }

  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new DOMException('Operation aborted', 'AbortError'));
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Operation aborted', 'AbortError');
  }
}

export function cleanModelMarkdownOutput(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  if (match) {
    return match[1].trim();
  }
  return trimmed;
}

export async function defaultGoogleGenAiInvoker(req: ModelCallRequest): Promise<string> {
  throwIfAborted(req.signal);
  const ai = new GoogleGenAI({ apiKey: req.apiKey });
  const { promptName } = getTargetLanguageInfo(req.targetLanguage);

  const userPrompt = `Translate page ${req.pageNumber} of the attached scientific document into academic ${promptName} following all formatting and LaTeX rules.`;

  const isGemma = req.model.id.startsWith('gemma-');
  const contents = isGemma
    ? [
        {
          role: 'user',
          parts: [
            { text: `${req.systemPrompt}\n\n${userPrompt}` },
            { inlineData: { data: req.base64Data, mimeType: req.mimeType } },
          ],
        },
      ]
    : [
        {
          role: 'user',
          parts: [
            { inlineData: { data: req.base64Data, mimeType: req.mimeType } },
            { text: userPrompt },
          ],
        },
      ];

  const response = await ai.models.generateContent({
    model: req.model.id,
    contents,
    config: {
      ...(isGemma ? {} : { systemInstruction: req.systemPrompt }),
      temperature: 0.15,
      abortSignal: req.signal,
    },
  });

  throwIfAborted(req.signal);

  const text = response.text?.trim();
  if (!text) {
    throw new Error(`Model ${req.model.id} returned an empty response.`);
  }
  return cleanModelMarkdownOutput(text);
}

export interface ModelCascadeDependencies {
  invoker?: ModelInvoker;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  models?: readonly ModelConfig[];
}

/**
 * Manages model-first rotation across a pool of API keys:
 * tries Model #1 across all active keys before falling back to Model #2 across all active keys,
 * tracking RPM minDelayMs and Pacific-midnight RPD exhaustion per `(apiKeyId, modelId)` pair.
 */
export class ModelCascadeManager {
  private readonly models: readonly ModelConfig[];
  private readonly invoker: ModelInvoker;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly stateByPair = new Map<string, ModelKeyRuntimeState>();
  private readonly pairLocks = new Map<string, Promise<void>>();

  constructor(deps: ModelCascadeDependencies = {}) {
    this.models = deps.models ?? MODEL_CASCADE;
    this.invoker = deps.invoker ?? defaultGoogleGenAiInvoker;
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? sleepWithAbort;
  }

  private pairKey(keyId: string, modelId: string): string {
    return `${keyId}:${modelId}`;
  }

  private getOrCreatePairState(keyId: string, modelId: string): ModelKeyRuntimeState {
    const pk = this.pairKey(keyId, modelId);
    let state = this.stateByPair.get(pk);
    if (!state) {
      state = {
        keyId,
        modelId,
        lastRequestTimestamp: 0,
        exhaustedUntil: null,
        cooldownUntil: null,
        consecutive429Count: 0,
      };
      this.stateByPair.set(pk, state);
    }

    const currentNow = this.now();
    if (state.exhaustedUntil !== null && currentNow >= state.exhaustedUntil) {
      state.exhaustedUntil = null;
      state.consecutive429Count = 0;
    }
    if (state.cooldownUntil !== null && currentNow >= state.cooldownUntil) {
      state.cooldownUntil = null;
    }
    return state;
  }

  public getAllPairStates(): ModelKeyRuntimeState[] {
    const currentNow = this.now();
    return Array.from(this.stateByPair.values()).map((st) => ({
      ...st,
      exhaustedUntil:
        st.exhaustedUntil !== null && st.exhaustedUntil <= currentNow ? null : st.exhaustedUntil,
      cooldownUntil:
        st.cooldownUntil !== null && st.cooldownUntil <= currentNow ? null : st.cooldownUntil,
    }));
  }

  public getKeyStatusSummary(entry: ApiKeyEntry): ApiKeyStatusSummary {
    if (!entry.active) {
      return {
        keyId: entry.id,
        status: 'inactive',
        readyModelsCount: 0,
        exhaustedModelsCount: 0,
        cooldownRemainingMs: 0,
      };
    }

    const currentNow = this.now();
    let exhaustedModelsCount = 0;
    let readyModelsCount = 0;
    let firstAvailableCooldownMs = 0;
    let checkedFirstNonExhausted = false;

    for (const model of this.models) {
      const st = this.getOrCreatePairState(entry.id, model.id);
      if (st.exhaustedUntil !== null && st.exhaustedUntil > currentNow) {
        exhaustedModelsCount += 1;
        continue;
      }

      const rpmReadyAt =
        st.lastRequestTimestamp > 0 ? st.lastRequestTimestamp + model.minDelayMs : 0;
      const retryReadyAt = st.cooldownUntil ?? 0;
      const readyAt = Math.max(rpmReadyAt, retryReadyAt);
      const remaining = Math.max(0, readyAt - currentNow);

      if (!checkedFirstNonExhausted) {
        checkedFirstNonExhausted = true;
        firstAvailableCooldownMs = remaining;
      }

      if (remaining === 0) {
        readyModelsCount += 1;
      }
    }

    if (exhaustedModelsCount === this.models.length) {
      return {
        keyId: entry.id,
        status: 'exhausted',
        readyModelsCount: 0,
        exhaustedModelsCount,
        cooldownRemainingMs: 0,
      };
    }

    if (firstAvailableCooldownMs > 0) {
      return {
        keyId: entry.id,
        status: 'cooldown',
        readyModelsCount,
        exhaustedModelsCount,
        cooldownRemainingMs: firstAvailableCooldownMs,
      };
    }

    return {
      keyId: entry.id,
      status: 'ready',
      readyModelsCount,
      exhaustedModelsCount,
      cooldownRemainingMs: 0,
    };
  }

  public resetQuotaState(): void {
    for (const st of this.stateByPair.values()) {
      st.exhaustedUntil = null;
      st.cooldownUntil = null;
      st.consecutive429Count = 0;
    }
  }

  private getRemainingDelayMs(keyId: string, model: ModelConfig): number {
    const st = this.getOrCreatePairState(keyId, model.id);
    const currentNow = this.now();
    const rpmWait =
      st.lastRequestTimestamp > 0
        ? Math.max(0, st.lastRequestTimestamp + model.minDelayMs - currentNow)
        : 0;
    const retryWait = st.cooldownUntil !== null ? Math.max(0, st.cooldownUntil - currentNow) : 0;
    return Math.max(rpmWait, retryWait);
  }

  private isPairAvailable(keyId: string, modelId: string): boolean {
    const st = this.getOrCreatePairState(keyId, modelId);
    return st.exhaustedUntil === null;
  }

  private async runWithPairLock<T>(
    keyId: string,
    model: ModelConfig,
    signal: AbortSignal | undefined,
    fn: (state: ModelKeyRuntimeState) => Promise<T>
  ): Promise<T> {
    const pk = this.pairKey(keyId, model.id);
    const prev = this.pairLocks.get(pk) ?? Promise.resolve();
    let release!: () => void;
    const currentLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.pairLocks.set(pk, prev.then(() => currentLock, () => currentLock));

    try {
      await prev;
      throwIfAborted(signal);
      const state = this.getOrCreatePairState(keyId, model.id);
      const elapsed = this.now() - state.lastRequestTimestamp;
      if (state.lastRequestTimestamp > 0 && elapsed < model.minDelayMs) {
        const waitMs = model.minDelayMs - elapsed;
        state.cooldownUntil = this.now() + waitMs;
        await this.sleep(waitMs, signal);
        state.cooldownUntil = null;
      }
      throwIfAborted(signal);
      state.lastRequestTimestamp = this.now();
      return await fn(state);
    } finally {
      release();
    }
  }

  /**
   * Translates a page using model-first rotation across all active API keys.
   */
  public async translatePage(
    options: TranslatePageOptions
  ): Promise<{ markdown: string; modelUsed: string; keyLabel: string }> {
    const { apiKeys, targetLanguage, pageNumber, payloadProvider, signal, onModelAttempt } = options;
    const activeKeys = apiKeys.filter((k) => k.active && k.key.trim().length > 0);
    if (activeKeys.length === 0) {
      throw new AuthenticationError(
        'No active Google AI Studio API keys configured. Open Settings to add or enable an API key.'
      );
    }

    throwIfAborted(signal);
    const systemPrompt = buildSystemPrompt(targetLanguage);

    let cachedPdfBase64: string | null = null;
    let cachedPngBase64: string | null = null;

    const getPayloadForModel = async (
      model: ModelConfig
    ): Promise<{ base64Data: string; mimeType: 'application/pdf' | 'image/png' }> => {
      if (model.inputType === 'pdf') {
        if (!cachedPdfBase64) {
          cachedPdfBase64 = await payloadProvider.getPdfBase64();
        }
        return { base64Data: cachedPdfBase64, mimeType: 'application/pdf' };
      }
      if (!cachedPngBase64) {
        cachedPngBase64 = await payloadProvider.getPngBase64();
      }
      return { base64Data: cachedPngBase64, mimeType: 'image/png' };
    };

    const failureDetails: string[] = [];
    const invalidAuthKeyIds = new Set<string>();

    // Model-first across all active API keys
    for (const model of this.models) {
      throwIfAborted(signal);

      const candidateKeys = activeKeys
        .filter((k) => !invalidAuthKeyIds.has(k.id) && this.isPairAvailable(k.id, model.id))
        .map((k, index) => ({
          entry: k,
          index,
          waitMs: this.getRemainingDelayMs(k.id, model),
        }))
        .sort((a, b) => a.waitMs - b.waitMs || a.index - b.index)
        .map((item) => item.entry);

      if (candidateKeys.length === 0) {
        failureDetails.push(`${model.id}: no available API keys (exhausted or unauthorized)`);
        continue;
      }

      const payload = await getPayloadForModel(model);
      throwIfAborted(signal);

      for (const keyEntry of candidateKeys) {
        throwIfAborted(signal);

        let attempt = 0;
        let moveToNextKey = false;

        while (!moveToNextKey && attempt < 2) {
          attempt += 1;
          throwIfAborted(signal);
          onModelAttempt?.(model.id, keyEntry.label, attempt);

          try {
            const markdown = await this.runWithPairLock(keyEntry.id, model, signal, async (state) => {
              if (state.exhaustedUntil !== null && this.now() < state.exhaustedUntil) {
                throw new Error('PAIR_EXHAUSTED_WHILE_WAITING');
              }
              const result = await this.invoker({
                apiKey: keyEntry.key,
                keyId: keyEntry.id,
                model,
                base64Data: payload.base64Data,
                mimeType: payload.mimeType,
                pageNumber,
                targetLanguage,
                systemPrompt,
                signal,
              });
              state.consecutive429Count = 0;
              state.cooldownUntil = null;
              return result;
            });

            return { markdown, modelUsed: model.id, keyLabel: keyEntry.label };
          } catch (error) {
            if (isAbortError(error)) {
              throw error;
            }

            if (isAuthenticationError(error)) {
              invalidAuthKeyIds.add(keyEntry.id);
              failureDetails.push(`${model.id} [${keyEntry.label}]: invalid API key`);
              moveToNextKey = true;
              break;
            }

            if (error instanceof Error && error.message === 'PAIR_EXHAUSTED_WHILE_WAITING') {
              failureDetails.push(`${model.id} [${keyEntry.label}]: exhausted while queued`);
              moveToNextKey = true;
              break;
            }

            if (isRateLimit429Error(error)) {
              const state = this.getOrCreatePairState(keyEntry.id, model.id);
              state.consecutive429Count += 1;

              if (state.consecutive429Count === 1 && attempt === 1) {
                state.cooldownUntil = this.now() + TRANSIENT_429_RETRY_DELAY_MS;
                await this.sleep(TRANSIENT_429_RETRY_DELAY_MS, signal);
                state.cooldownUntil = null;
                continue;
              }

              // Second consecutive 429 on (apiKeyId, modelId): mark exhausted until PT midnight and try next key.
              state.exhaustedUntil = getNextPacificMidnightMs(this.now());
              state.cooldownUntil = null;
              failureDetails.push(
                `${model.id} [${keyEntry.label}]: 429 repeated (exhausted until PT midnight)`
              );
              moveToNextKey = true;
              break;
            }

            const msg = error instanceof Error ? error.message : String(error);
            failureDetails.push(`${model.id} [${keyEntry.label}]: ${msg}`);
            moveToNextKey = true;
          }
        }
      }

      if (invalidAuthKeyIds.size === activeKeys.length) {
        throw new AuthenticationError(
          'All active Google AI Studio API keys failed authentication. Please verify your keys in Settings.'
        );
      }
    }

    throw new CascadeExhaustedError(
      'All models across all active API keys are currently exhausted or unavailable.',
      failureDetails
    );
  }
}
