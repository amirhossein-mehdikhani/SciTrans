import { describe, expect, it, vi } from 'vitest';
import type { ApiKeyEntry } from '../../types';
import {
  CascadeExhaustedError,
  getNextPacificMidnightMs,
  MODEL_CASCADE,
  ModelCascadeManager,
  TRANSIENT_429_RETRY_DELAY_MS,
  type ModelCallRequest,
  type PagePayloadProvider,
} from '../modelCascade';

const KEYS: ApiKeyEntry[] = [
  { id: 'key-1', label: 'Project 1', key: 'AIza-key-one', active: true },
  { id: 'key-2', label: 'Project 2', key: 'AIza-key-two', active: true },
];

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
    const noonPstUtc = Date.UTC(2026, 0, 15, 20, 0, 0);
    expect(getNextPacificMidnightMs(noonPstUtc)).toBe(Date.UTC(2026, 0, 16, 8, 0, 0));

    const afternoonPdtUtc = Date.UTC(2026, 6, 15, 20, 0, 0);
    expect(getNextPacificMidnightMs(afternoonPdtUtc)).toBe(Date.UTC(2026, 6, 16, 7, 0, 0));
  });
});

describe('ModelCascadeManager with multi-key pool', () => {
  it('rotates Model #1 across all active keys before falling back to Model #2', async () => {
    let clock = Date.UTC(2026, 0, 15, 20, 0, 0);
    const attempts: Array<{ model: string; keyId: string }> = [];
    const sleepCalls: number[] = [];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
      invoker: async (req: ModelCallRequest) => {
        attempts.push({ model: req.model.id, keyId: req.keyId });
        if (req.model.id === 'gemini-4-hydrogen' && req.keyId === 'key-1') {
          const err = new Error('429 RESOURCE_EXHAUSTED');
          (err as unknown as { status: number }).status = 429;
          throw err;
        }
        return 'Translated';
      },
    });

    const result = await manager.translatePage({
      apiKeys: KEYS,
      targetLanguage: 'fa',
      pageNumber: 1,
      payloadProvider: createPayloadProvider([]),
    });

    // Tried key-1 on gemini-4-hydrogen -> 429 -> waited 10s -> retried key-1 -> 2nd 429 -> rotated to key-2 on SAME model!
    expect(result.modelUsed).toBe('gemini-4-hydrogen');
    expect(result.keyLabel).toBe('Project 2');
    expect(attempts).toEqual([
      { model: 'gemini-4-hydrogen', keyId: 'key-1' },
      { model: 'gemini-4-hydrogen', keyId: 'key-1' },
      { model: 'gemini-4-hydrogen', keyId: 'key-2' },
    ]);
    expect(sleepCalls).toContain(TRANSIENT_429_RETRY_DELAY_MS);
  });

  it('tracks RPM cooldown per (apiKeyId, modelId) and prioritizes ready keys', async () => {
    let clock = 100_000;
    const sleepCalls: number[] = [];
    const usedKeys: string[] = [];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
      invoker: async (req) => {
        usedKeys.push(req.keyId);
        return 'Translated';
      },
    });

    // First call uses key-1
    await manager.translatePage({
      apiKeys: KEYS,
      targetLanguage: 'en',
      pageNumber: 1,
      payloadProvider: createPayloadProvider([]),
    });
    expect(manager.getKeyStatusSummary(KEYS[0]).status).toBe('cooldown');
    expect(manager.getKeyStatusSummary(KEYS[1]).status).toBe('ready');

    // Second call 2s later picks key-2 immediately with 0ms wait instead of waiting 11s on key-1
    clock += 2_000;
    await manager.translatePage({
      apiKeys: KEYS,
      targetLanguage: 'en',
      pageNumber: 2,
      payloadProvider: createPayloadProvider([]),
    });

    expect(usedKeys).toEqual(['key-1', 'key-2']);
    expect(sleepCalls).toEqual([]);
  });

  it('skips inactive keys and switches to PNG when falling back to Gemma models', async () => {
    let clock = 500_000;
    const payloadCalls: string[] = [];
    const seenKeys: string[] = [];

    const mixedKeys: ApiKeyEntry[] = [
      { id: 'key-inactive', label: 'Disabled', key: 'AIza-disabled', active: false },
      { id: 'key-active', label: 'Active', key: 'AIza-active', active: true },
    ];

    const manager = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: async (req) => {
        seenKeys.push(req.keyId);
        if (!req.model.id.startsWith('gemma-')) {
          const err = new Error('429 RESOURCE_EXHAUSTED');
          (err as unknown as { status: number }).status = 429;
          throw err;
        }
        return 'Image translated';
      },
    });

    const result = await manager.translatePage({
      apiKeys: mixedKeys,
      targetLanguage: 'de',
      pageNumber: 3,
      payloadProvider: createPayloadProvider(payloadCalls),
    });

    expect(result.modelUsed).toBe('gemma-4-31b-it');
    expect(seenKeys.every((k) => k === 'key-active')).toBe(true);
    expect(payloadCalls).toEqual(['pdf', 'png']);
  });

  it('reports exhausted status when all models for a key are exhausted until PT midnight', async () => {
    let clock = Date.UTC(2026, 0, 15, 20, 0, 0);
    const singleKey: ApiKeyEntry[] = [{ id: 'k1', label: 'Only', key: 'AIza-only', active: true }];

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
        apiKeys: singleKey,
        targetLanguage: 'fa',
        pageNumber: 1,
        payloadProvider: createPayloadProvider([]),
      })
    ).rejects.toBeInstanceOf(CascadeExhaustedError);

    expect(manager.getKeyStatusSummary(singleKey[0]).status).toBe('exhausted');
  });
});
