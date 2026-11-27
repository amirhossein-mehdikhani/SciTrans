import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileText,
  FolderOpen,
  Globe,
  Languages,
  Printer,
  Settings,
} from 'lucide-react';
import { TARGET_LANGUAGES } from '../core/languages';
import type { TargetLanguageCode, ViewMode } from '../types';

interface ToolbarProps {
  documentTitle: string | null;
  currentPage: number;
  totalPages: number;
  viewMode: ViewMode;
  targetLanguage: TargetLanguageCode;
  revealedCount: number;
  onOpenPdf: () => void;
  onPageChange: (page: number) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onTargetLanguageChange: (lang: TargetLanguageCode) => void;
  onExportHtml: () => void;
  onPrintPdf: () => void;
  onOpenSettings: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  documentTitle,
  currentPage,
  totalPages,
  viewMode,
  targetLanguage,
  revealedCount,
  onOpenPdf,
  onPageChange,
  onViewModeChange,
  onTargetLanguageChange,
  onExportHtml,
  onPrintPdf,
  onOpenSettings,
}) => {
  const [pageInput, setPageInput] = useState(String(currentPage));
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  const commitPageInput = () => {
    if (totalPages <= 0) return;
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed)) {
      const clamped = Math.max(1, Math.min(totalPages, parsed));
      setPageInput(String(clamped));
      if (clamped !== currentPage) {
        onPageChange(clamped);
      }
    } else {
      setPageInput(String(currentPage));
    }
  };

  return (
    <header
      className="h-12 px-3 border-b flex items-center justify-between gap-2.5 shrink-0 select-none"
      style={{
        backgroundColor: 'var(--bg-toolbar)',
        borderColor: 'var(--border-color)',
      }}
    >
      {/* Left: Open PDF + Active Document Title */}
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpenPdf}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-white shrink-0 transition-opacity hover:opacity-90"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Open PDF</span>
        </button>

        {documentTitle ? (
          <div className="flex items-center gap-1.5 min-w-0">
            <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <span
              className="text-xs font-medium truncate"
              title={documentTitle}
              style={{ color: 'var(--text-primary)' }}
            >
              {documentTitle}
            </span>
          </div>
        ) : (
          <span className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>
            No document loaded
          </span>
        )}
      </div>

      {/* Center: Page Navigation */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          disabled={totalPages === 0 || currentPage <= 1}
          title="Previous Page (ArrowLeft)"
          className="p-1.5 rounded-md border transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-1.5 text-xs">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Page number"
            disabled={totalPages === 0}
            value={totalPages === 0 ? '-' : pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={commitPageInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitPageInput();
                (e.target as HTMLInputElement).blur();
              }
            }}
            className="w-12 text-center py-1 px-1.5 rounded-md border text-xs font-mono focus:outline-none focus:ring-1"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          />
          <span className="font-mono text-xs" style={{ color: 'var(--text-muted)' }}>
            / {totalPages}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          disabled={totalPages === 0 || currentPage >= totalPages}
          title="Next Page (ArrowRight)"
          className="p-1.5 rounded-md border transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-35"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Target Language + View Mode + Export + Settings */}
      <div className="flex items-center justify-end gap-2 flex-1 shrink-0">
        {/* Target Language Dropdown */}
        <div className="relative flex items-center">
          <Globe
            className="w-3.5 h-3.5 absolute left-2 pointer-events-none"
            style={{ color: 'var(--text-muted)' }}
          />
          <select
            aria-label="Target Language"
            value={targetLanguage}
            onChange={(e) => onTargetLanguageChange(e.target.value as TargetLanguageCode)}
            className="pl-7 pr-2 py-1 rounded-md border text-xs font-medium focus:outline-none focus:ring-1 cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            {TARGET_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        {/* View Mode Segmented Toggle */}
        <div
          className="inline-flex items-center p-0.5 rounded-lg border text-[11px] font-medium"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-color)',
          }}
        >
          {(
            [
              { id: 'split', label: 'Split View', short: 'Split', Icon: Columns2 },
              { id: 'translated', label: 'Translated Only', short: 'Translated', Icon: Languages },
              { id: 'original', label: 'Original Only', short: 'Original', Icon: FileText },
            ] as const
          ).map(({ id, label, short, Icon }) => {
            const active = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onViewModeChange(id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                <Icon className="w-3 h-3" />
                <span className="hidden 2xl:inline">{label}</span>
                <span className="2xl:hidden">{short}</span>
              </button>
            );
          })}
        </div>

        {/* Export Dropdown */}
        <div className="relative">
          <button
            type="button"
            disabled={revealedCount === 0}
            onClick={() => setExportOpen((prev) => !prev)}
            title={
              revealedCount === 0
                ? 'Translate at least one page before exporting'
                : `Export ${revealedCount} translated page(s)`
            }
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
            style={{
              borderColor: 'var(--border-color)',
              color: 'var(--text-primary)',
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
            {revealedCount > 0 && (
              <span
                className="px-1.5 py-0.2 rounded-full text-[10px] font-mono"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                {revealedCount}
              </span>
            )}
          </button>

          {exportOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setExportOpen(false)} />
              <div
                className="absolute right-0 mt-1.5 w-56 rounded-lg border shadow-lg py-1 z-30 text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-color)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onExportHtml();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Download className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  <div>
                    <div className="font-medium">Export Print-Ready HTML</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      Embedded KaTeX & adaptive layout
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onPrintPdf();
                  }}
                  className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <Printer className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  <div>
                    <div className="font-medium">Print / Save as PDF</div>
                    <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      System print dialog ({revealedCount} pages)
                    </div>
                  </div>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Settings Button */}
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="p-1.5 rounded-md border transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          style={{
            borderColor: 'var(--border-color)',
            color: 'var(--text-secondary)',
          }}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
