import { describe, expect, it, vi } from 'vitest';
import {
  CascadeExhaustedError,
  getNextPacificMidnightMs,
  MODEL_CASCADE,
  ModelCascadeManager,
  TRANSIENT_429_RETRY_DELAY_MS,
  type ModelCallRequest,
  type PagePayloadProvider,
} from '../modelCascade';

function createPayloadProvider(calls: string[]): PagePayloadProvider {
  return {
    getPdfBase64: async () => {
      calls.push('pdf');
      return 'JVBERi0xLjQK';
    },
    getPngBase64: async () => {
      calls.push('png');
      return 'iVBORw0KGgo=';
    },
  };
}

describe('MODEL_CASCADE specification', () => {
  it('defines the exact 10-model priority cascade and input formats', () => {
    expect(MODEL_CASCADE.map((m) => m.id)).toEqual([
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.6-flash',
      'gemini-3-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.1-flash-lite',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemma-4-31b-it',
      'gemma-4-26b-a4b-it',
    ]);

    for (let i = 0; i < 8; i++) {
      expect(MODEL_CASCADE[i].inputType).toBe('pdf');
    }
    expect(MODEL_CASCADE[8].inputType).toBe('png');
    expect(MODEL_CASCADE[9].inputType).toBe('png');
  });
});

describe('getNextPacificMidnightMs', () => {
  it('computes next midnight in America/Los_Angeles (PST/PDT)', () => {
    // 2026-01-15T20:00:00Z is 2026-01-15 12:00:00 PST (-08:00)
    const noonPstUtc = Date.UTC(2026, 0, 15, 20, 0, 0);
    const midnightMs = getNextPacificMidnightMs(noonPstUtc);
    // Next midnight PST is 2026-01-16 00:00:00-08:00 = 2026-01-16T08:00:00Z
    expect(midnightMs).toBe(Date.UTC(2026, 0, 16, 8, 0, 0));

    // 2026-07-15T20:00:00Z is 2026-07-15 13:00:00 PDT (-07:00)
    const afternoonPdtUtc = Date.UTC(2026, 6, 15, 20, 0, 0);
    const midnightPdtMs = getNextPacificMidnightMs(afternoonPdtUtc);
    // Next midnight PDT is 2026-07-16 00:00:00-07:00 = 2026-07-16T07:00:00Z
    expect(midnightPdtMs).toBe(Date.UTC(2026, 6, 16, 7, 0, 0));
  });
});

describe('ModelCascadeManager', () => {
  it('enforces per-model minDelayMs between consecutive requests', async () => {
    let clock = 100_000;
    const sleepCalls: number[] = [];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
      invoker: async (req) => `ترجمه با ${req.model.id}`,
    });

    const payloadCalls: string[] = [];
    const provider = createPayloadProvider(payloadCalls);

    await manager.translatePage({ apiKey: 'test-key', pageNumber: 1, payloadProvider: provider });
    clock += 3_000; // Only 3s elapsed since first request; gemini-4-hydrogen requires 13000ms
    await manager.translatePage({ apiKey: 'test-key', pageNumber: 2, payloadProvider: provider });

    expect(sleepCalls).toEqual([10_000]);
  });

  it('retries once after 10s on first 429, then marks exhausted until PT midnight on second 429 and falls back', async () => {
    let clock = Date.UTC(2026, 0, 15, 20, 0, 0);
    const sleepCalls: number[] = [];
    const attemptedModels: string[] = [];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
      invoker: async (req: ModelCallRequest) => {
        attemptedModels.push(req.model.id);
        if (req.model.id === 'gemini-4-hydrogen') {
          const err = new Error('429 RESOURCE_EXHAUSTED');
          (err as unknown as { status: number }).status = 429;
          throw err;
        }
        return 'متن ترجمه شده';
      },
    });

    const payloadCalls: string[] = [];
    const result = await manager.translatePage({
      apiKey: 'test-key',
      pageNumber: 1,
      payloadProvider: createPayloadProvider(payloadCalls),
    });

    expect(result.modelUsed).toBe('gemini-3.8-flash');
    // First 429 on gemini-4-hydrogen -> waited 10s -> retried gemini-4-hydrogen -> 2nd 429 -> fell back to gemini-3.8-flash
    expect(attemptedModels).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
    ]);
    expect(sleepCalls).toContain(TRANSIENT_429_RETRY_DELAY_MS);

    const states = manager.getModelStates();
    const hState = states.find((s) => s.id === 'gemini-4-hydrogen')!;
    expect(hState.exhaustedUntil).toBe(Date.UTC(2026, 0, 16, 8, 0, 0));
  });

  it('switches payload format from PDF to 150 DPI PNG when falling back to Gemma models', async () => {
    let clock = 500_000;
    const seenMimeTypes: Array<{ model: string; mimeType: string }> = [];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: async (req) => {
        seenMimeTypes.push({ model: req.model.id, mimeType: req.mimeType });
        if (!req.model.id.startsWith('gemma-')) {
          const err = new Error('429 RESOURCE_EXHAUSTED');
          (err as unknown as { status: number }).status = 429;
          throw err;
        }
        return 'ترجمه از تصویر';
      },
    });

    const payloadCalls: string[] = [];
    const result = await manager.translatePage({
      apiKey: 'test-key',
      pageNumber: 3,
      payloadProvider: createPayloadProvider(payloadCalls),
    });

    expect(result.modelUsed).toBe('gemma-4-31b-it');
    expect(payloadCalls).toEqual(['pdf', 'png']);
    expect(seenMimeTypes.some((s) => s.model === 'gemini-4-hydrogen' && s.mimeType === 'application/pdf')).toBe(true);
    expect(seenMimeTypes.some((s) => s.model === 'gemma-4-31b-it' && s.mimeType === 'image/png')).toBe(true);
  });

  it('throws CascadeExhaustedError when all models fail', async () => {
    let clock = 500_000;
    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: vi.fn(async () => {
        const err = new Error('429 RESOURCE_EXHAUSTED');
        (err as unknown as { status: number }).status = 429;
        throw err;
      }),
    });

    await expect(
      manager.translatePage({
        apiKey: 'test-key',
        pageNumber: 1,
        payloadProvider: createPayloadProvider([]),
      })
    ).rejects.toBeInstanceOf(CascadeExhaustedError);
  });
});
