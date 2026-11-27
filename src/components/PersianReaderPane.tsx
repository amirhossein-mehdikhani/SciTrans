import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { PageTranslationStatus, PrefetchStatus, TranslationResult } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface PersianReaderPaneProps {
  hasDocument: boolean;
  pageNumber: number;
  status: PageTranslationStatus;
  activeAttemptModel: string | null;
  result: TranslationResult | null;
  errorMessage: string | null;
  prefetchStatus: PrefetchStatus;
  fontSizePx: number;
  hasApiKey: boolean;
  onRerun: () => void;
  onTranslateNow: () => void;
  onOpenSettings: () => void;
}

export const PersianReaderPane: React.FC<PersianReaderPaneProps> = ({
  hasDocument,
  pageNumber,
  status,
  activeAttemptModel,
  result,
  errorMessage,
  prefetchStatus,
  fontSizePx,
  hasApiKey,
  onRerun,
  onTranslateNow,
  onOpenSettings,
}) => {
  return (
    <div
      className="flex flex-col h-full min-w-0 relative"
      style={{ backgroundColor: 'var(--bg-surface)' }}
    >
      {/* Top Status Header */}
      <div
        className="flex items-center justify-between px-4 py-1.5 border-b text-xs shrink-0"
        style={{
          backgroundColor: 'var(--bg-toolbar)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-secondary)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {result ? (
            <>
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium truncate"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>Translated by {result.modelUsed}</span>
              </span>
              {result.fromCache && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border"
                  style={{
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Database className="w-3 h-3" />
                  <span>Cached</span>
                </span>
              )}
            </>
          ) : status === 'translating' ? (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>
                Translating page {pageNumber}
                {activeAttemptModel ? ` with ${activeAttemptModel}` : ''}...
              </span>
            </span>
          ) : (
            <span className="font-medium">Persian Academic Reader</span>
          )}
        </div>

        {hasDocument && (
          <button
            type="button"
            onClick={onRerun}
            disabled={status === 'translating'}
            title="Force re-translation using highest available model"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45"
            style={{
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className={`w-3 h-3 ${status === 'translating' ? 'animate-spin' : ''}`} />
            <span>Re-run</span>
          </button>
        )}
      </div>

      {/* Independent Scrollable Persian Reader Container */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-8 pb-16">
        {!hasDocument ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold mb-2">Scientific Persian PDF Reader</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Open any academic PDF—including two-column IEEE/ACM papers—to translate pages into
              fluent Persian with preserved LaTeX formulas, GFM tables, and code blocks.
            </p>
          </div>
        ) : status === 'translating' && !result ? (
          <div className="max-w-[72ch] mx-auto space-y-5 pt-4" dir="rtl">
            <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--accent)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                در حال ترجمه علمی صفحه {pageNumber}
                {activeAttemptModel ? ` (${activeAttemptModel})` : ''}...
              </span>
            </div>
            <div className="space-y-3 animate-pulse">
              <div
                className="h-6 rounded w-3/4"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-4 rounded w-full"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-4 rounded w-11/12"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-4 rounded w-5/6"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-16 rounded w-full my-4"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-4 rounded w-full"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
              <div
                className="h-4 rounded w-4/5"
                style={{ backgroundColor: 'var(--bg-elevated)' }}
              />
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="max-w-lg mx-auto mt-12 p-5 rounded-xl border text-center space-y-3"
            style={{
              borderColor: 'var(--border-color)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
            <h3 className="text-sm font-semibold">Translation Could Not Complete</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {errorMessage || 'An unexpected error occurred while translating this page.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              {!hasApiKey && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Configure API Key</span>
                </button>
              )}
              <button
                type="button"
                onClick={onRerun}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border"
                style={{
                  borderColor: 'var(--border-color)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Page {pageNumber}</span>
              </button>
            </div>
          </div>
        ) : result ? (
          <article
            dir="rtl"
            className="persian-reader max-w-[72ch] mx-auto"
            style={{ fontSize: `${fontSizePx}px` }}
          >
            <MarkdownRenderer markdown={result.translatedMarkdown} interactive />
          </article>
        ) : (
          <div
            className="max-w-md mx-auto mt-16 p-6 rounded-xl border text-center space-y-3"
            style={{
              borderColor: 'var(--border-color)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <p className="text-sm font-medium">Page {pageNumber} is not yet translated</p>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {hasApiKey
                ? 'Auto-translate is paused. Translate this page on demand without processing other pages.'
                : 'Add your Google AI Studio API key in Settings to begin translating pages.'}
            </p>
            <div className="pt-1 flex justify-center gap-2">
              {!hasApiKey ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Open Settings</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onTranslateNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Translate Page {pageNumber}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Pre-fetch Indicator Pill */}
      {hasDocument && prefetchStatus.state !== 'idle' && (
        <div className="pointer-events-none absolute bottom-3 inset-x-0 flex justify-center">
          <div
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border shadow-sm backdrop-blur-sm"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-toolbar) 90%, transparent)',
              borderColor: 'var(--border-color)',
              color:
                prefetchStatus.state === 'ready'
                  ? 'var(--accent)'
                  : prefetchStatus.state === 'error'
                  ? '#ef4444'
                  : 'var(--text-secondary)',
            }}
          >
            {prefetchStatus.state === 'prefetching' && (
              <>
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Pre-fetching Page {prefetchStatus.pageNumber}...</span>
              </>
            )}
            {prefetchStatus.state === 'ready' && (
              <>
                <CheckCircle2 className="w-3 h-3" />
                <span>Page {prefetchStatus.pageNumber} Ready ✓</span>
              </>
            )}
            {prefetchStatus.state === 'error' && (
              <>
                <AlertCircle className="w-3 h-3" />
                <span title={prefetchStatus.message}>
                  Pre-fetch Page {prefetchStatus.pageNumber} paused
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
