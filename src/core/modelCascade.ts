import { GoogleGenAI } from '@google/genai';
import type { ModelConfig, ModelRuntimeState } from '../types';
import { SCIENTIFIC_TRANSLATION_SYSTEM_PROMPT } from './systemPrompt';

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
  apiKey: string;
  pageNumber: number;
  payloadProvider: PagePayloadProvider;
  signal?: AbortSignal;
  onModelAttempt?: (modelId: string, attempt: number) => void;
}

export interface ModelCallRequest {
  apiKey: string;
  model: ModelConfig;
  base64Data: string;
  mimeType: 'application/pdf' | 'image/png';
  pageNumber: number;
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

  // Approximate the current wall-clock time in LA as a UTC timestamp, then find next day's 00:00:00.
  const hour = map.hour === 24 ? 0 : map.hour;
  const laNowAsUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute, map.second);
  const offsetMs = laNowAsUtc - nowMs;

  // Target 00:00:00 of the next calendar day in LA.
  const nextMidnightWallAsUtc = Date.UTC(map.year, map.month - 1, map.day + 1, 0, 0, 0);
  let candidateMs = nextMidnightWallAsUtc - offsetMs;

  // Refine once for DST boundary days where offset at midnight differs from offset at nowMs.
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

/**
 * Checks whether an error thrown by @google/genai represents an HTTP 429 rate-limit/quota error.
 */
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

/**
 * Checks whether an error represents an invalid/unauthorized API key (401/403).
 */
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
    error instanceof DOMException && error.name === 'AbortError'
  ) || (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: string }).name === 'AbortError'
  );
}

/**
 * Abortable sleep utility.
 */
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

/**
 * Default invoker using the official @google/genai SDK.
 */
export async function defaultGoogleGenAiInvoker(req: ModelCallRequest): Promise<string> {
  throwIfAborted(req.signal);
  const ai = new GoogleGenAI({ apiKey: req.apiKey });

  const userPrompt = `Translate page ${req.pageNumber} of the attached scientific document into academic Persian following all formatting rules.`;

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

/**
 * Strips accidental outer markdown fences if a model wraps the entire output in ```markdown ... ```.
 */
export function cleanModelMarkdownOutput(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  if (match) {
    return match[1].trim();
  }
  return trimmed;
}

export interface ModelCascadeDependencies {
  invoker?: ModelInvoker;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  models?: readonly ModelConfig[];
}

/**
 * Manages multi-model sequential fallback, per-model minimum request delays,
 * 429 transient retries, and daily Pacific-midnight quota exhaustion tracking.
 */
export class ModelCascadeManager {
  private readonly models: readonly ModelConfig[];
  private readonly invoker: ModelInvoker;
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly stateByModel = new Map<string, ModelRuntimeState>();
  private readonly modelLocks = new Map<string, Promise<void>>();

  constructor(deps: ModelCascadeDependencies = {}) {
    this.models = deps.models ?? MODEL_CASCADE;
    this.invoker = deps.invoker ?? defaultGoogleGenAiInvoker;
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? sleepWithAbort;

    for (const model of this.models) {
      this.stateByModel.set(model.id, {
        id: model.id,
        lastRequestTimestamp: 0,
        exhaustedUntil: null,
        consecutive429Count: 0,
      });
    }
  }

  public getModelStates(): ModelRuntimeState[] {
    const currentNow = this.now();
    return this.models.map((m) => {
      const st = this.stateByModel.get(m.id)!;
      const exhaustedUntil =
        st.exhaustedUntil !== null && st.exhaustedUntil <= currentNow ? null : st.exhaustedUntil;
      return { ...st, exhaustedUntil };
    });
  }

  public resetQuotaState(): void {
    for (const st of this.stateByModel.values()) {
      st.exhaustedUntil = null;
      st.consecutive429Count = 0;
    }
  }

  private isModelAvailable(modelId: string): boolean {
    const st = this.stateByModel.get(modelId);
    if (!st) return false;
    if (st.exhaustedUntil === null) return true;
    if (this.now() >= st.exhaustedUntil) {
      st.exhaustedUntil = null;
      st.consecutive429Count = 0;
      return true;
    }
    return false;
  }

  /**
   * Serializes access per model so concurrent foreground/background calls
   * strictly respect `minDelayMs` without racing on `lastRequestTimestamp`.
   */
  private async runWithModelLock<T>(
    model: ModelConfig,
    signal: AbortSignal | undefined,
    fn: (state: ModelRuntimeState) => Promise<T>
  ): Promise<T> {
    const prev = this.modelLocks.get(model.id) ?? Promise.resolve();
    let release!: () => void;
    const currentLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.modelLocks.set(model.id, prev.then(() => currentLock, () => currentLock));

    try {
      await prev;
      throwIfAborted(signal);
      const state = this.stateByModel.get(model.id)!;
      const elapsed = this.now() - state.lastRequestTimestamp;
      if (state.lastRequestTimestamp > 0 && elapsed < model.minDelayMs) {
        const waitMs = model.minDelayMs - elapsed;
        await this.sleep(waitMs, signal);
      }
      throwIfAborted(signal);
      state.lastRequestTimestamp = this.now();
      return await fn(state);
    } finally {
      release();
    }
  }

  /**
   * Translates a single page using the highest-priority available model in the cascade.
   */
  public async translatePage(
    options: TranslatePageOptions
  ): Promise<{ markdown: string; modelUsed: string }> {
    const { apiKey, pageNumber, payloadProvider, signal, onModelAttempt } = options;
    if (!apiKey.trim()) {
      throw new AuthenticationError('Google AI Studio API key is missing. Add your key in Settings.');
    }

    throwIfAborted(signal);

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

    for (const model of this.models) {
      throwIfAborted(signal);
      if (!this.isModelAvailable(model.id)) {
        failureDetails.push(`${model.id}: skipped (daily quota exhausted until PT midnight)`);
        continue;
      }

      const payload = await getPayloadForModel(model);
      throwIfAborted(signal);

      // Up to 2 attempts on the same model if a single transient 429 occurs.
      let attempt = 0;
      let completedOrFallthrough = false;

      while (!completedOrFallthrough && attempt < 2) {
        attempt += 1;
        throwIfAborted(signal);
        onModelAttempt?.(model.id, attempt);

        try {
          const markdown = await this.runWithModelLock(model, signal, async (state) => {
            // Re-check exhaustion after waiting in lock queue.
            if (state.exhaustedUntil !== null && this.now() < state.exhaustedUntil) {
              throw new Error('MODEL_EXHAUSTED_WHILE_WAITING');
            }
            const result = await this.invoker({
              apiKey,
              model,
              base64Data: payload.base64Data,
              mimeType: payload.mimeType,
              pageNumber,
              systemPrompt: SCIENTIFIC_TRANSLATION_SYSTEM_PROMPT,
              signal,
            });
            state.consecutive429Count = 0;
            return result;
          });

          return { markdown, modelUsed: model.id };
        } catch (error) {
          if (isAbortError(error)) {
            throw error;
          }
          if (isAuthenticationError(error)) {
            throw new AuthenticationError(
              'Google AI Studio API key is invalid or lacks permission. Please verify your key in Settings.'
            );
          }

          if (error instanceof Error && error.message === 'MODEL_EXHAUSTED_WHILE_WAITING') {
            completedOrFallthrough = true;
            failureDetails.push(`${model.id}: exhausted while queued`);
            break;
          }

          if (isRateLimit429Error(error)) {
            const state = this.stateByModel.get(model.id)!;
            state.consecutive429Count += 1;

            if (state.consecutive429Count === 1 && attempt === 1) {
              // First 429: transient RPM/TPM spike -> wait 10s and retry same model once.
              await this.sleep(TRANSIENT_429_RETRY_DELAY_MS, signal);
              continue;
            }

            // Second consecutive 429: daily RPD exhausted -> mark until next PT midnight and fall back.
            state.exhaustedUntil = getNextPacificMidnightMs(this.now());
            failureDetails.push(`${model.id}: 429 repeated (marked exhausted until PT midnight)`);
            completedOrFallthrough = true;
            break;
          }

          // Non-429 model error (e.g., 404 model unavailable, 503 overloaded): log and fall back to next model.
          const msg = error instanceof Error ? error.message : String(error);
          failureDetails.push(`${model.id}: ${msg}`);
          completedOrFallthrough = true;
        }
      }
    }

    throw new CascadeExhaustedError(
      'All models in the translation cascade are currently exhausted or unavailable.',
      failureDetails
    );
  }
}
