import { describe, expect, it } from 'vitest';
import type { ApiKeyEntry } from '../../types';
import { MemoryTranslationCache } from '../cacheDb';
import { ModelCascadeManager, sleepWithAbort } from '../modelCascade';
import { PageWindowCoordinator, type PageWindowDocumentContext } from '../pageWindow';

const TEST_KEYS: ApiKeyEntry[] = [
  { id: 'k1', label: 'Key 1', key: 'AIza-test-1', active: true },
];

function createDocContext(fileHash: string, totalPages: number): PageWindowDocumentContext {
  return {
    fileHash,
    totalPages,
    getPayloadProvider: () => ({
      getPdfBase64: async () => 'JVBERi0xLjQK',
      getPngBase64: async () => 'iVBORw0KGgo=',
    }),
  };
}

describe('PageWindowCoordinator confirmation & hidden pre-fetch workflow', () => {
  it('requires explicit confirmation before translating, then silently pre-fetches N+1 with isRevealed=false', async () => {
    const apiCalls: Array<{ page: number; lang: string }> = [];
    let clock = 1_000_000;

    const cascade = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: async (req) => {
        apiCalls.push({ page: req.pageNumber, lang: req.targetLanguage });
        return `Page ${req.pageNumber} (${req.targetLanguage})`;
      },
    });
    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-confirm', 10));

    // 1. Inspect page 1 -> zero API calls, awaiting confirmation
    const initInspect = await coordinator.inspectPage(1, 'fa');
    expect(initInspect).toEqual({
      status: 'awaiting_confirmation',
      pageNumber: 1,
      isPrefetched: false,
      isPrefetching: false,
    });
    expect(apiCalls).toEqual([]);

    // 2. User clicks "Translate Page" on page 1 -> translates 1 (isRevealed=true) & prefetches 2 (isRevealed=false)
    const page1 = await coordinator.confirmAndTranslatePage({
      pageNumber: 1,
      targetLanguage: 'fa',
      apiKeys: TEST_KEYS,
    });
    expect(page1?.translatedMarkdown).toBe('Page 1 (fa)');
    expect(page1?.isRevealed).toBe(true);

    await new Promise((r) => setTimeout(r, 25));
    expect(apiCalls).toEqual([
      { page: 1, lang: 'fa' },
      { page: 2, lang: 'fa' },
    ]);

    // Verify page 2 is stored in cache with isRevealed = false
    const rawPage2 = await cache.getPage('hash-confirm', 2, 'fa');
    expect(rawPage2?.isRevealed).toBe(false);

    // 3. Navigating to page 2 STILL shows confirmation with isPrefetched=true (does NOT auto-reveal)
    const inspect2 = await coordinator.inspectPage(2, 'fa');
    expect(inspect2).toEqual({
      status: 'awaiting_confirmation',
      pageNumber: 2,
      isPrefetched: true,
      isPrefetching: false,
    });

    // 4. User clicks "Translate Page" on page 2 -> instant reveal (0 API calls for page 2) + prefetches page 3
    const page2 = await coordinator.confirmAndTranslatePage({
      pageNumber: 2,
      targetLanguage: 'fa',
      apiKeys: TEST_KEYS,
    });
    expect(page2?.fromCache).toBe(true);
    expect(page2?.isRevealed).toBe(true);

    await new Promise((r) => setTimeout(r, 25));
    expect(apiCalls).toEqual([
      { page: 1, lang: 'fa' },
      { page: 2, lang: 'fa' },
      { page: 3, lang: 'fa' },
    ]);

    // 5. Revisiting revealed page 1 displays immediately without confirmation or API calls
    const revisit1 = await coordinator.inspectPage(1, 'fa');
    expect(revisit1?.status).toBe('revealed');
    expect(apiCalls).toHaveLength(3);
  });

  it('deduplicates in-flight pre-fetch when user clicks Translate Page before background pre-fetch finishes', async () => {
    const apiCalls: number[] = [];
    let resolvePage2!: (value: string) => void;

    const cascade = new ModelCascadeManager({
      now: () => 1_000_000,
      sleep: async () => {},
      invoker: (req) => {
        apiCalls.push(req.pageNumber);
        if (req.pageNumber === 2) {
          return new Promise<string>((resolve) => {
            resolvePage2 = resolve;
          });
        }
        return Promise.resolve(`Page ${req.pageNumber}`);
      },
    });

    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-dedup', 10));

    await coordinator.confirmAndTranslatePage({
      pageNumber: 1,
      targetLanguage: 'en',
      apiKeys: TEST_KEYS,
    });
    await new Promise((r) => setTimeout(r, 15));

    // User moves to page 2 while page 2 is still in-flight
    const inspect2 = await coordinator.inspectPage(2, 'en');
    expect(inspect2).toEqual({
      status: 'awaiting_confirmation',
      pageNumber: 2,
      isPrefetched: false,
      isPrefetching: true,
    });

    // User clicks Translate Page on page 2 -> joins existing in-flight promise
    const confirm2Promise = coordinator.confirmAndTranslatePage({
      pageNumber: 2,
      targetLanguage: 'en',
      apiKeys: TEST_KEYS,
    });

    resolvePage2('Page 2 deduplicated');
    const result2 = await confirm2Promise;

    expect(result2?.translatedMarkdown).toBe('Page 2 deduplicated');
    expect(result2?.isRevealed).toBe(true);
    expect(apiCalls.filter((p) => p === 2)).toHaveLength(1);
  });

  it('aborts stale background pre-fetches when user jumps abruptly (e.g. 2 -> 50) without triggering API calls on skipped destination', async () => {
    const abortedPages: number[] = [];
    const startedPages: number[] = [];
    let clock = 1_000_000;

    const cascade = new ModelCascadeManager({
      now: () => clock,
      sleep: (ms, signal) => {
        clock += ms;
        return sleepWithAbort(Math.min(ms, 20), signal);
      },
      invoker: async (req) => {
        startedPages.push(req.pageNumber);
        if (req.pageNumber === 3) {
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 5_000);
            req.signal?.addEventListener('abort', () => {
              clearTimeout(t);
              abortedPages.push(req.pageNumber);
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }
        return `Page ${req.pageNumber}`;
      },
    });

    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-jump', 100));

    await coordinator.confirmAndTranslatePage({
      pageNumber: 2,
      targetLanguage: 'fr',
      apiKeys: TEST_KEYS,
    });
    await new Promise((r) => setTimeout(r, 40));

    // Jump abruptly to page 50 -> aborts page 3, and page 50 waits for confirmation (0 API calls)
    const inspect50 = await coordinator.inspectPage(50, 'fr');
    expect(inspect50).toEqual({
      status: 'awaiting_confirmation',
      pageNumber: 50,
      isPrefetched: false,
      isPrefetching: false,
    });
    expect(abortedPages).toContain(3);
    expect(startedPages).not.toContain(50);
  });

  it('separates cached translations cleanly per target_language', async () => {
    let clock = 1_000_000;
    const cascade = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: async (req) => `Translated [${req.targetLanguage}] page ${req.pageNumber}`,
    });

    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-lang', 5));

    await coordinator.confirmAndTranslatePage({
      pageNumber: 1,
      targetLanguage: 'fa',
      apiKeys: TEST_KEYS,
    });

    // Switching to German on page 1 must ask for confirmation rather than returning Persian
    const deInspect = await coordinator.inspectPage(1, 'de');
    expect(deInspect?.status).toBe('awaiting_confirmation');

    const deResult = await coordinator.confirmAndTranslatePage({
      pageNumber: 1,
      targetLanguage: 'de',
      apiKeys: TEST_KEYS,
    });
    expect(deResult?.translatedMarkdown).toBe('Translated [de] page 1');

    const faRevisit = await coordinator.inspectPage(1, 'fa');
    expect(faRevisit?.status).toBe('revealed');
    if (faRevisit?.status === 'revealed') {
      expect(faRevisit.result.translatedMarkdown).toBe('Translated [fa] page 1');
    }
  });
});
