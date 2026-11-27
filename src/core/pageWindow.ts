import type { TranslationCacheStore } from './cacheDb';
import { isAbortError, ModelCascadeManager, type PagePayloadProvider } from './modelCascade';
import type {
  ApiKeyEntry,
  PrefetchStatus,
  TargetLanguageCode,
  TranslationResult,
} from '../types';

export interface PageWindowDocumentContext {
  fileHash: string;
  totalPages: number;
  getPayloadProvider: (pageNumber: number) => PagePayloadProvider;
}

export type InspectPageResult =
  | { status: 'revealed'; result: TranslationResult }
  | { status: 'awaiting_confirmation'; pageNumber: number; isPrefetched: boolean; isPrefetching: boolean };

export interface ConfirmTranslateCallbacks {
  onLoading?: (pageNumber: number) => void;
  onModelAttempt?: (pageNumber: number, modelId: string, keyLabel: string) => void;
  onReady?: (result: TranslationResult) => void;
  onError?: (pageNumber: number, error: Error) => void;
  onPrefetchStatusChange?: (status: PrefetchStatus) => void;
  onCurrentPagePrefetchReady?: (pageNumber: number) => void;
  onRevealedPagesUpdated?: (revealedPages: number[]) => void;
}

interface InFlightEntry {
  promise: Promise<TranslationResult>;
  controller: AbortController;
  priority: 'foreground' | 'background';
}

/**
 * Coordinates the Explicit Confirmation Workflow + Hidden Background Pre-fetch:
 * - Inspecting/navigating to page N checks SQLite without starting any API calls.
 * - Unrevealed pages (`isRevealed === false`) stay hidden behind a confirmation prompt
 *   even when pre-fetched in the background.
 * - Clicking "Translate Page" on page N reveals/translates N (`isRevealed = true`)
 *   and silently pre-fetches N+1 in the background with `isRevealed = false`.
 */
export class PageWindowCoordinator {
  private readonly cascade: ModelCascadeManager;
  private readonly cache: TranslationCacheStore;
  private readonly inFlight = new Map<string, InFlightEntry>();
  private activeDocument: PageWindowDocumentContext | null = null;
  private activePage = 1;
  private activeLanguage: TargetLanguageCode = 'fa';
  private activeNavigationToken = 0;

  constructor(cascade: ModelCascadeManager, cache: TranslationCacheStore) {
    this.cascade = cascade;
    this.cache = cache;
  }

  private keyFor(
    fileHash: string,
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): string {
    return `${fileHash}:${pageNumber}:${targetLanguage}`;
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

  private abortStalePrefetches(
    fileHash: string,
    targetPage: number,
    targetLanguage: TargetLanguageCode
  ): void {
    const keepKeys = new Set([
      this.keyFor(fileHash, targetPage, targetLanguage),
      this.keyFor(fileHash, targetPage + 1, targetLanguage),
    ]);

    for (const [key, entry] of this.inFlight.entries()) {
      if (!keepKeys.has(key)) {
        entry.controller.abort();
        this.inFlight.delete(key);
      }
    }
  }

  /**
   * Checks cache state for page `N` without starting any API calls.
   * Returns `'revealed'` only when `isRevealed === true`.
   * Pre-fetched pages with `isRevealed === false` stay hidden behind confirmation.
   */
  public async inspectPage(
    pageNumber: number,
    targetLanguage: TargetLanguageCode
  ): Promise<InspectPageResult | null> {
    const doc = this.activeDocument;
    if (!doc || pageNumber < 1 || pageNumber > doc.totalPages) {
      return null;
    }

    this.activePage = pageNumber;
    this.activeLanguage = targetLanguage;
    this.activeNavigationToken += 1;
    this.abortStalePrefetches(doc.fileHash, pageNumber, targetLanguage);

    const cached = await this.cache.getPage(doc.fileHash, pageNumber, targetLanguage);
    if (cached && cached.isRevealed) {
      return {
        status: 'revealed',
        result: { ...cached, fromCache: true },
      };
    }

    const inFlightKey = this.keyFor(doc.fileHash, pageNumber, targetLanguage);
    return {
      status: 'awaiting_confirmation',
      pageNumber,
      isPrefetched: Boolean(cached),
      isPrefetching: this.inFlight.has(inFlightKey),
    };
  }

  /**
   * Triggered when the user explicitly clicks "Translate Page" (or "Re-run") on page `N`:
   * 1. Reveals cached page `N` instantaneously if pre-fetched, attaches to in-flight promise, or fetches with high priority.
   * 2. Immediately starts silent background pre-fetch for `N + 1` (`isRevealed = false`).
   */
  public async confirmAndTranslatePage(options: {
    pageNumber: number;
    targetLanguage: TargetLanguageCode;
    apiKeys: ApiKeyEntry[];
    forceRerun?: boolean;
    callbacks?: ConfirmTranslateCallbacks;
  }): Promise<TranslationResult | null> {
    const doc = this.activeDocument;
    if (!doc) return null;

    const { pageNumber, targetLanguage, apiKeys, forceRerun = false, callbacks } = options;
    if (pageNumber < 1 || pageNumber > doc.totalPages) return null;

    this.activePage = pageNumber;
    this.activeLanguage = targetLanguage;
    const navToken = ++this.activeNavigationToken;
    this.abortStalePrefetches(doc.fileHash, pageNumber, targetLanguage);

    // 1. Check cache unless user clicked Re-run
    if (!forceRerun) {
      const cached = await this.cache.getPage(doc.fileHash, pageNumber, targetLanguage);
      if (navToken !== this.activeNavigationToken) return null;

      if (cached) {
        if (!cached.isRevealed) {
          await this.cache.markRevealed(doc.fileHash, pageNumber, targetLanguage);
        }
        const revealedResult: TranslationResult = {
          ...cached,
          isRevealed: true,
          fromCache: true,
        };
        callbacks?.onReady?.(revealedResult);
        const revealedPages = await this.cache.getRevealedPageNumbers(doc.fileHash, targetLanguage);
        callbacks?.onRevealedPagesUpdated?.(revealedPages);

        // Immediately start silent background pre-fetch for N + 1
        this.scheduleBackgroundPrefetch(doc, pageNumber + 1, targetLanguage, apiKeys, navToken, callbacks);
        return revealedResult;
      }
    } else {
      const key = this.keyFor(doc.fileHash, pageNumber, targetLanguage);
      const existing = this.inFlight.get(key);
      if (existing) {
        existing.controller.abort();
        this.inFlight.delete(key);
      }
    }

    const activeKeys = apiKeys.filter((k) => k.active && k.key.trim().length > 0);
    if (activeKeys.length === 0) {
      callbacks?.onError?.(
        pageNumber,
        new Error('No active Google AI Studio API keys configured. Open Settings to add or enable an API key.')
      );
      return null;
    }

    // 2. Start high-priority foreground translation (or attach to existing in-flight pre-fetch promise)
    callbacks?.onLoading?.(pageNumber);
    const currentPromise = this.ensureTranslated(
      doc,
      pageNumber,
      targetLanguage,
      apiKeys,
      'foreground',
      true,
      (modelId, keyLabel) => {
        if (navToken === this.activeNavigationToken) {
          callbacks?.onModelAttempt?.(pageNumber, modelId, keyLabel);
        }
      }
    );

    // 3. Immediately schedule silent background pre-fetch for N + 1 (saved with isRevealed = false)
    this.scheduleBackgroundPrefetch(doc, pageNumber + 1, targetLanguage, apiKeys, navToken, callbacks);

    try {
      const result = await currentPromise;
      if (!result.isRevealed) {
        await this.cache.markRevealed(doc.fileHash, pageNumber, targetLanguage);
        result.isRevealed = true;
      }
      if (navToken === this.activeNavigationToken) {
        callbacks?.onReady?.(result);
        const revealedPages = await this.cache.getRevealedPageNumbers(doc.fileHash, targetLanguage);
        callbacks?.onRevealedPagesUpdated?.(revealedPages);
      }
      return result;
    } catch (err) {
      if (isAbortError(err)) {
        return null;
      }
      if (navToken === this.activeNavigationToken) {
        const error = err instanceof Error ? err : new Error(String(err));
        callbacks?.onError?.(pageNumber, error);
      }
      return null;
    }
  }

  private scheduleBackgroundPrefetch(
    doc: PageWindowDocumentContext,
    nextPage: number,
    targetLanguage: TargetLanguageCode,
    apiKeys: ApiKeyEntry[],
    navToken: number,
    callbacks?: ConfirmTranslateCallbacks
  ): void {
    const activeKeys = apiKeys.filter((k) => k.active && k.key.trim().length > 0);
    if (activeKeys.length === 0 || nextPage > doc.totalPages) {
      callbacks?.onPrefetchStatusChange?.({ state: 'idle' });
      return;
    }

    void (async () => {
      const cachedNext = await this.cache.getPage(doc.fileHash, nextPage, targetLanguage);
      if (
        this.activeDocument?.fileHash !== doc.fileHash ||
        this.activeLanguage !== targetLanguage
      ) {
        return;
      }
      if (cachedNext) {
        if (navToken === this.activeNavigationToken) {
          callbacks?.onPrefetchStatusChange?.({ state: 'ready', pageNumber: nextPage });
        }
        return;
      }

      if (navToken === this.activeNavigationToken) {
        callbacks?.onPrefetchStatusChange?.({ state: 'prefetching', pageNumber: nextPage });
      }

      try {
        await this.ensureTranslated(
          doc,
          nextPage,
          targetLanguage,
          apiKeys,
          'background',
          false
        );

        if (
          this.activeDocument?.fileHash !== doc.fileHash ||
          this.activeLanguage !== targetLanguage
        ) {
          return;
        }

        if (this.activePage === nextPage) {
          callbacks?.onCurrentPagePrefetchReady?.(nextPage);
        }
        if (navToken === this.activeNavigationToken) {
          callbacks?.onPrefetchStatusChange?.({ state: 'ready', pageNumber: nextPage });
        }
      } catch (err) {
        if (isAbortError(err)) {
          return;
        }
        if (navToken === this.activeNavigationToken) {
          const message = err instanceof Error ? err.message : String(err);
          callbacks?.onPrefetchStatusChange?.({ state: 'error', pageNumber: nextPage, message });
        }
      }
    })();
  }

  public ensureTranslated(
    doc: PageWindowDocumentContext,
    pageNumber: number,
    targetLanguage: TargetLanguageCode,
    apiKeys: ApiKeyEntry[],
    priority: 'foreground' | 'background',
    revealOnSave: boolean,
    onModelAttempt?: (modelId: string, keyLabel: string) => void
  ): Promise<TranslationResult> {
    const key = this.keyFor(doc.fileHash, pageNumber, targetLanguage);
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
          apiKeys,
          targetLanguage,
          pageNumber,
          payloadProvider: doc.getPayloadProvider(pageNumber),
          signal: controller.signal,
          onModelAttempt,
        });

        const record: TranslationResult = {
          fileHash: doc.fileHash,
          pageNumber,
          targetLanguage,
          translatedMarkdown: markdown,
          modelUsed,
          isRevealed: revealOnSave,
          createdAt: new Date().toISOString(),
          fromCache: false,
        };

        await this.cache.savePage({
          fileHash: record.fileHash,
          pageNumber: record.pageNumber,
          targetLanguage: record.targetLanguage,
          translatedMarkdown: record.translatedMarkdown,
          modelUsed: record.modelUsed,
          isRevealed: record.isRevealed,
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
