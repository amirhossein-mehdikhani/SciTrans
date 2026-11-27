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
import { getTargetLanguageInfo } from '../core/languages';
import type { PageDisplayState, PrefetchStatus, TargetLanguageCode } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface PersianReaderPaneProps {
  hasDocument: boolean;
  pageNumber: number;
  targetLanguage: TargetLanguageCode;
  displayState: PageDisplayState;
  prefetchStatus: PrefetchStatus;
  fontSizePx: number;
  hasActiveKeys: boolean;
  onConfirmTranslate: () => void;
  onRerun: () => void;
  onOpenSettings: () => void;
}

export const PersianReaderPane: React.FC<PersianReaderPaneProps> = ({
  hasDocument,
  pageNumber,
  targetLanguage,
  displayState,
  prefetchStatus,
  fontSizePx,
  hasActiveKeys,
  onConfirmTranslate,
  onRerun,
  onOpenSettings,
}) => {
  const langInfo = getTargetLanguageInfo(targetLanguage);
  const isTranslating = displayState.kind === 'translating';
  const revealedResult = displayState.kind === 'revealed' ? displayState.result : null;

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
          {revealedResult ? (
            <>
              <span
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium truncate"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>Translated by {revealedResult.modelUsed}</span>
              </span>
              {revealedResult.fromCache && (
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
          ) : isTranslating ? (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
              }}
            >
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>
                Translating Page {pageNumber}
                {displayState.activeModel ? ` with ${displayState.activeModel}` : ''}...
              </span>
            </span>
          ) : (
            <span className="font-medium">Translated Reader ({langInfo.label})</span>
          )}
        </div>

        {hasDocument && revealedResult && (
          <button
            type="button"
            onClick={onRerun}
            disabled={isTranslating}
            title="Force re-translation using highest available model"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45"
            style={{
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            <RefreshCw className="w-3 h-3" />
            <span>Re-run</span>
          </button>
        )}
      </div>

      {/* Independent Scrollable Reader Container */}
      <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-8 pb-16">
        {!hasDocument || displayState.kind === 'empty' ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center mb-4"
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold mb-2">Scientific PDF Translator & Reader</h2>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Open any academic PDF—including two-column IEEE/ACM papers—to translate pages into
              fluent academic prose with preserved LaTeX formulas, GFM tables, and code blocks.
            </p>
          </div>
        ) : displayState.kind === 'awaiting_confirmation' ? (
          <div
            className="max-w-md mx-auto mt-16 p-6 rounded-xl border text-center space-y-4 shadow-sm"
            style={{
              borderColor: 'var(--border-color)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold">
                Translate Page {displayState.pageNumber}?
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Target language: <span className="font-medium">{langInfo.label}</span>
              </p>
            </div>

            {displayState.isPrefetched && (
              <div>
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Pre-fetched & Ready</span>
                </span>
              </div>
            )}

            {!displayState.isPrefetched && displayState.isPrefetching && (
              <div>
                <span
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border"
                  style={{
                    borderColor: 'var(--border-color)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>Pre-fetching in background...</span>
                </span>
              </div>
            )}

            <div className="pt-1 flex items-center justify-center gap-2">
              {hasActiveKeys || displayState.isPrefetched ? (
                <button
                  type="button"
                  onClick={onConfirmTranslate}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Translate Page</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white transition-opacity hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Configure API Keys</span>
                </button>
              )}
            </div>
          </div>
        ) : displayState.kind === 'translating' ? (
          <div className="max-w-[72ch] mx-auto space-y-5 pt-4">
            <div className="flex items-center gap-2 text-sm" style={{ color: 'var(--accent)' }}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>
                Translating Page {displayState.pageNumber} into {langInfo.promptName}
                {displayState.activeModel ? ` (${displayState.activeModel})` : ''}...
              </span>
            </div>
            <div className="space-y-3 animate-pulse">
              <div className="h-6 rounded w-3/4" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-4 rounded w-full" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-4 rounded w-11/12" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-4 rounded w-5/6" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-16 rounded w-full my-4" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-4 rounded w-full" style={{ backgroundColor: 'var(--bg-elevated)' }} />
              <div className="h-4 rounded w-4/5" style={{ backgroundColor: 'var(--bg-elevated)' }} />
            </div>
          </div>
        ) : displayState.kind === 'error' ? (
          <div
            className="max-w-lg mx-auto mt-12 p-5 rounded-xl border text-center space-y-3"
            style={{
              borderColor: 'var(--border-color)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
            <h3 className="text-sm font-semibold">Translation Could Not Complete</h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {displayState.message || 'An unexpected error occurred while translating this page.'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              {!hasActiveKeys && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Manage API Keys</span>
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
                <span>Retry Page {displayState.pageNumber}</span>
              </button>
            </div>
          </div>
        ) : (
          <article
            dir={langInfo.dir}
            className={`translated-reader ${
              langInfo.dir === 'rtl' ? 'reader-rtl' : 'reader-ltr'
            } max-w-[72ch] mx-auto`}
            style={{ fontSize: `${fontSizePx}px` }}
          >
            <MarkdownRenderer
              markdown={displayState.result.translatedMarkdown}
              interactive
              scriptDirection={langInfo.dir}
            />
          </article>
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
                <span>Page {prefetchStatus.pageNumber} Pre-fetched ✓</span>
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
