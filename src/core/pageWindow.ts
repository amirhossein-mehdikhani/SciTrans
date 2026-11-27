import type { TranslationCacheStore } from './cacheDb';
import { isAbortError, ModelCascadeManager, type PagePayloadProvider } from './modelCascade';
import type { PrefetchStatus, TranslationResult } from '../types';

export interface PageWindowDocumentContext {
  fileHash: string;
  totalPages: number;
  getPayloadProvider: (pageNumber: number) => PagePayloadProvider;
}

export interface PageWindowCallbacks {
  onCurrentPageLoading?: (pageNumber: number) => void;
  onCurrentPageModelAttempt?: (pageNumber: number, modelId: string) => void;
  onCurrentPageReady?: (result: TranslationResult) => void;
  onCurrentPageError?: (pageNumber: number, error: Error) => void;
  onPrefetchStatusChange?: (status: PrefetchStatus) => void;
  onCachedPagesUpdated?: (cachedPages: number[]) => void;
}

interface InFlightEntry {
  promise: Promise<TranslationResult>;
  controller: AbortController;
  priority: 'foreground' | 'background';
}

/**
 * Coordinates 2-page sliding-window translation (`N` and `N+1`),
 * in-flight deduplication keyed by `${fileHash}:${pageNumber}`,
 * and instant cancellation of stale background pre-fetches on abrupt jumps.
 */
export class PageWindowCoordinator {
  private readonly cascade: ModelCascadeManager;
  private readonly cache: TranslationCacheStore;
  private readonly inFlight = new Map<string, InFlightEntry>();
  private activeDocument: PageWindowDocumentContext | null = null;
  private activePage = 1;
  private activeNavigationToken = 0;

  constructor(cascade: ModelCascadeManager, cache: TranslationCacheStore) {
    this.cascade = cascade;
    this.cache = cache;
  }

  private keyFor(fileHash: string, pageNumber: number): string {
    return `${fileHash}:${pageNumber}`;
  }

  public setDocument(doc: PageWindowDocumentContext | null): void {
    this.abortAllInFlight();
    this.activeDocument = doc;
    this.activePage = 1;
    this.activeNavigationToken += 1;
  }

  public abortAllInFlight(): void {
    for (const entry of this.inFlight.values()) {
      entry.controller.abort();
    }
    this.inFlight.clear();
  }

  /**
   * Aborts any background pre-fetch that is no longer relevant to `[pageNumber, pageNumber + 1]`
   * or belongs to a different document.
   */
  private abortStalePrefetches(fileHash: string, targetPage: number): void {
    const keepKeys = new Set([
      this.keyFor(fileHash, targetPage),
      this.keyFor(fileHash, targetPage + 1),
    ]);

    for (const [key, entry] of this.inFlight.entries()) {
      if (!keepKeys.has(key)) {
        entry.controller.abort();
        this.inFlight.delete(key);
      }
    }
  }

  /**
   * Checks the persistent cache for a page without making any API calls.
   */
  public async peekCachedPage(
    fileHash: string,
    pageNumber: number
  ): Promise<TranslationResult | null> {
    const cached = await this.cache.getPage(fileHash, pageNumber);
    if (!cached) {
      return null;
    }
    return {
      ...cached,
      fromCache: true,
    };
  }

  /**
   * Navigates to `pageNumber`:
   * 1. Checks persistent cache first (zero API calls if cached).
   * 2. Aborts stale pre-fetches from previous page windows.
   * 3. Joins an existing in-flight Promise if `pageNumber` is already translating (deduplication),
   *    or starts translation for `pageNumber` immediately with high priority.
   * 4. Automatically pre-fetches `pageNumber + 1` in the background if uncached and within bounds.
   */
  public async openPage(options: {
    pageNumber: number;
    apiKey: string;
    autoTranslate: boolean;
    forceRerun?: boolean;
    callbacks?: PageWindowCallbacks;
  }): Promise<TranslationResult | null> {
    const doc = this.activeDocument;
    if (!doc) {
      return null;
    }

    const { pageNumber, apiKey, autoTranslate, forceRerun = false, callbacks } = options;
    if (pageNumber < 1 || pageNumber > doc.totalPages) {
      return null;
    }

    this.activePage = pageNumber;
    const navToken = ++this.activeNavigationToken;
    this.abortStalePrefetches(doc.fileHash, pageNumber);

    // 1. Always check persistent cache first unless user explicitly clicked Re-run.
    if (!forceRerun) {
      const cached = await this.peekCachedPage(doc.fileHash, pageNumber);
      if (navToken !== this.activeNavigationToken) {
        return null;
      }
      if (cached) {
        callbacks?.onCurrentPageReady?.(cached);
        this.scheduleNextPagePrefetch(doc, pageNumber + 1, apiKey, autoTranslate, navToken, callbacks);
        return cached;
      }
    } else {
      // If re-running, abort any existing in-flight task for this page.
      const key = this.keyFor(doc.fileHash, pageNumber);
      const existing = this.inFlight.get(key);
      if (existing) {
        existing.controller.abort();
        this.inFlight.delete(key);
      }
    }

    if (!autoTranslate && !forceRerun) {
      callbacks?.onPrefetchStatusChange?.({ state: 'idle' });
      return null;
    }

    if (!apiKey.trim()) {
      callbacks?.onCurrentPageError?.(
        pageNumber,
        new Error('Google AI Studio API key is not configured. Open Settings to enter your key.')
      );
      return null;
    }

    // 2. Kick off foreground translation (or attach to existing in-flight Promise for this page).
    callbacks?.onCurrentPageLoading?.(pageNumber);
    const currentPromise = this.ensureTranslated(doc, pageNumber, apiKey, 'foreground', (modelId) => {
      if (navToken === this.activeNavigationToken) {
        callbacks?.onCurrentPageModelAttempt?.(pageNumber, modelId);
      }
    });

    // 3. Once page N is being processed, immediately queue background pre-fetch for N+1.
    this.scheduleNextPagePrefetch(doc, pageNumber + 1, apiKey, autoTranslate, navToken, callbacks);

    try {
      const result = await currentPromise;
      if (navToken === this.activeNavigationToken) {
        callbacks?.onCurrentPageReady?.(result);
        const cachedPages = await this.cache.getCachedPageNumbers(doc.fileHash);
        callbacks?.onCachedPagesUpdated?.(cachedPages);
      }
      return result;
    } catch (err) {
      if (isAbortError(err)) {
        return null;
      }
      if (navToken === this.activeNavigationToken) {
        const error = err instanceof Error ? err : new Error(String(err));
        callbacks?.onCurrentPageError?.(pageNumber, error);
      }
      return null;
    }
  }

  private scheduleNextPagePrefetch(
    doc: PageWindowDocumentContext,
    nextPage: number,
    apiKey: string,
    autoTranslate: boolean,
    navToken: number,
    callbacks?: PageWindowCallbacks
  ): void {
    if (!autoTranslate || !apiKey.trim() || nextPage > doc.totalPages) {
      callbacks?.onPrefetchStatusChange?.({ state: 'idle' });
      return;
    }

    void (async () => {
      const cachedNext = await this.cache.getPage(doc.fileHash, nextPage);
      if (navToken !== this.activeNavigationToken || this.activeDocument?.fileHash !== doc.fileHash) {
        return;
      }
      if (cachedNext) {
        callbacks?.onPrefetchStatusChange?.({ state: 'ready', pageNumber: nextPage });
        return;
      }

      callbacks?.onPrefetchStatusChange?.({ state: 'prefetching', pageNumber: nextPage });
      try {
        await this.ensureTranslated(doc, nextPage, apiKey, 'background');
        if (navToken === this.activeNavigationToken && this.activeDocument?.fileHash === doc.fileHash) {
          callbacks?.onPrefetchStatusChange?.({ state: 'ready', pageNumber: nextPage });
          const cachedPages = await this.cache.getCachedPageNumbers(doc.fileHash);
          callbacks?.onCachedPagesUpdated?.(cachedPages);
        }
      } catch (err) {
        if (isAbortError(err)) {
          return;
        }
        if (navToken === this.activeNavigationToken && this.activeDocument?.fileHash === doc.fileHash) {
          const message = err instanceof Error ? err.message : String(err);
          callbacks?.onPrefetchStatusChange?.({ state: 'error', pageNumber: nextPage, message });
        }
      }
    })();
  }

  /**
   * Deduplicates concurrent translation calls for the same `(fileHash, pageNumber)`
   * and persists completed results into SQLite cache.
   */
  public ensureTranslated(
    doc: PageWindowDocumentContext,
    pageNumber: number,
    apiKey: string,
    priority: 'foreground' | 'background',
    onModelAttempt?: (modelId: string) => void
  ): Promise<TranslationResult> {
    const key = this.keyFor(doc.fileHash, pageNumber);
    const existing = this.inFlight.get(key);
    if (existing) {
      if (priority === 'foreground') {
        existing.priority = 'foreground';
      }
      return existing.promise;
    }

    const controller = new AbortController();
    const promise = (async (): Promise<TranslationResult> => {
      try {
        const { markdown, modelUsed } = await this.cascade.translatePage({
          apiKey,
          pageNumber,
          payloadProvider: doc.getPayloadProvider(pageNumber),
          signal: controller.signal,
          onModelAttempt,
        });

        const record: TranslationResult = {
          fileHash: doc.fileHash,
          pageNumber,
          translatedMarkdown: markdown,
          modelUsed,
          createdAt: new Date().toISOString(),
          fromCache: false,
        };

        await this.cache.savePage({
          fileHash: record.fileHash,
          pageNumber: record.pageNumber,
          translatedMarkdown: record.translatedMarkdown,
          modelUsed: record.modelUsed,
          createdAt: record.createdAt,
        });

        return record;
      } finally {
        const currentEntry = this.inFlight.get(key);
        if (currentEntry?.controller === controller) {
          this.inFlight.delete(key);
        }
      }
    })();

    this.inFlight.set(key, { promise, controller, priority });
    return promise;
  }

  public getActivePage(): number {
    return this.activePage;
  }

  public getInFlightKeys(): string[] {
    return Array.from(this.inFlight.keys());
  }
}
