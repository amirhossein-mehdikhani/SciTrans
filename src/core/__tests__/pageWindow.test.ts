import { describe, expect, it } from 'vitest';
import { MemoryTranslationCache } from '../cacheDb';
import { ModelCascadeManager, sleepWithAbort } from '../modelCascade';
import { PageWindowCoordinator, type PageWindowDocumentContext } from '../pageWindow';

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

describe('PageWindowCoordinator', () => {
  it('translates page N and pre-fetches N+1, while backward navigation uses zero API calls', async () => {
    const apiCalls: number[] = [];
    let clock = 1_000_000;

    const cascade = new ModelCascadeManager({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
      invoker: async (req) => {
        apiCalls.push(req.pageNumber);
        return `صفحه ${req.pageNumber}`;
      },
    });
    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-abc', 10));

    // Land on page 1 -> translates 1 and prefetches 2
    const page1 = await coordinator.openPage({
      pageNumber: 1,
      apiKey: 'key-123',
      autoTranslate: true,
    });
    expect(page1?.translatedMarkdown).toBe('صفحه 1');
    expect(page1?.fromCache).toBe(false);

    // Wait briefly for background prefetch of page 2 to finish
    await new Promise((r) => setTimeout(r, 20));
    expect(apiCalls).toEqual([1, 2]);

    // Advance to page 2 -> instant cache hit, triggers prefetch of page 3
    const page2 = await coordinator.openPage({
      pageNumber: 2,
      apiKey: 'key-123',
      autoTranslate: true,
    });
    expect(page2?.fromCache).toBe(true);
    expect(page2?.translatedMarkdown).toBe('صفحه 2');

    await new Promise((r) => setTimeout(r, 20));
    expect(apiCalls).toEqual([1, 2, 3]);

    // Go backward to page 1 -> zero new API calls
    const backTo1 = await coordinator.openPage({
      pageNumber: 1,
      apiKey: 'key-123',
      autoTranslate: true,
    });
    expect(backTo1?.fromCache).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(apiCalls).toEqual([1, 2, 3]);
  });

  it('deduplicates in-flight requests when user advances to N+1 before background prefetch completes', async () => {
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
        return Promise.resolve(`صفحه ${req.pageNumber}`);
      },
    });

    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-dedup', 10));

    await coordinator.openPage({ pageNumber: 1, apiKey: 'key-123', autoTranslate: true });
    // Yield microtask so background prefetch for page 2 enters inFlight map
    await new Promise((r) => setTimeout(r, 10));
    expect(coordinator.getInFlightKeys()).toContain('hash-dedup:2');

    // User advances to page 2 while page 2 is still in-flight
    const page2Promise = coordinator.openPage({
      pageNumber: 2,
      apiKey: 'key-123',
      autoTranslate: true,
    });

    resolvePage2('صفحه ۲ یکتا');
    const page2Result = await page2Promise;

    expect(page2Result?.translatedMarkdown).toBe('صفحه ۲ یکتا');
    // Page 2 was only requested once despite foreground navigation joining background prefetch
    expect(apiCalls.filter((p) => p === 2)).toHaveLength(1);
  });

  it('aborts stale background pre-fetches when user jumps abruptly (e.g. 2 -> 85)', async () => {
    const startedPages: number[] = [];
    const abortedPages: number[] = [];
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
          // Simulate slow in-flight background prefetch for page 3
          await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, 5_000);
            req.signal?.addEventListener('abort', () => {
              clearTimeout(t);
              abortedPages.push(req.pageNumber);
              reject(new DOMException('Aborted', 'AbortError'));
            });
          });
        }
        return `صفحه ${req.pageNumber}`;
      },
    });

    const cache = new MemoryTranslationCache();
    const coordinator = new PageWindowCoordinator(cascade, cache);
    coordinator.setDocument(createDocContext('hash-jump', 100));

    await coordinator.openPage({ pageNumber: 2, apiKey: 'key-123', autoTranslate: true });
    await new Promise((r) => setTimeout(r, 40));

    // Jump abruptly to page 85 -> page 3 background prefetch must be aborted
    const p85 = await coordinator.openPage({
      pageNumber: 85,
      apiKey: 'key-123',
      autoTranslate: true,
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(abortedPages).toContain(3);
    expect(p85?.translatedMarkdown).toBe('صفحه 85');
    expect(startedPages).toContain(85);
    expect(startedPages).toContain(86);
  });
});
