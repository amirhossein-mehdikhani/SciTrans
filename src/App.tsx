import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { readFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { Toolbar } from './components/Toolbar';
import { PdfViewerPane } from './components/PdfViewerPane';
import { PersianReaderPane } from './components/PersianReaderPane';
import { SettingsModal } from './components/SettingsModal';
import { createCacheStore } from './core/cacheDb';
import { ModelCascadeManager, type PagePayloadProvider } from './core/modelCascade';
import { PageWindowCoordinator } from './core/pageWindow';
import {
  computeSha256,
  extractSinglePagePdf,
  loadPdfDocument,
  renderPageToPng,
  uint8ArrayToBase64,
} from './core/pdfUtils';
import { loadSettings, saveSettings } from './core/settingsStorage';
import { buildPrintableHtmlDocument } from './core/exportHtml';
import type {
  AppSettings,
  PageDisplayState,
  PrefetchStatus,
  TargetLanguageCode,
  ViewMode,
} from './types';

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function extractFileName(pathOrName: string): string {
  const parts = pathOrName.split(/[/\\]/);
  return parts[parts.length - 1] || pathOrName;
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [splitRatio, setSplitRatio] = useState(0.5);

  const [documentTitle, setDocumentTitle] = useState<string | null>(null);
  const [fileHash, setFileHash] = useState<string | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);

  const [displayState, setDisplayState] = useState<PageDisplayState>({ kind: 'empty' });
  const [prefetchStatus, setPrefetchStatus] = useState<PrefetchStatus>({ state: 'idle' });
  const [revealedPages, setRevealedPages] = useState<number[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  const cacheStore = useMemo(() => createCacheStore(), []);
  const cascadeManager = useMemo(() => new ModelCascadeManager(), []);
  const coordinator = useMemo(
    () => new PageWindowCoordinator(cascadeManager, cacheStore),
    [cascadeManager, cacheStore]
  );

  const hasActiveKeys = useMemo(
    () => settings.apiKeys.some((k) => k.active && k.key.trim().length > 0),
    [settings.apiKeys]
  );

  // Apply theme attribute to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    if (settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [settings.theme]);

  // Cleanup active coordinator requests on unmount
  useEffect(() => {
    return () => {
      coordinator.abortAllInFlight();
    };
  }, [coordinator]);

  /**
   * Inspects page `targetPage` for `targetLang` without starting any API call.
   * Revealed pages load immediately; unrevealed or uncached pages show the confirmation card.
   */
  const inspectAndDisplayPage = useCallback(
    async (targetPage: number, targetLang: TargetLanguageCode) => {
      if (!fileHash || targetPage < 1 || targetPage > totalPages) return;

      setCurrentPage(targetPage);
      setPrefetchStatus({ state: 'idle' });

      const inspection = await coordinator.inspectPage(targetPage, targetLang);
      if (!inspection) return;

      if (inspection.status === 'revealed') {
        setDisplayState({ kind: 'revealed', result: inspection.result });
      } else {
        setDisplayState({
          kind: 'awaiting_confirmation',
          pageNumber: inspection.pageNumber,
          isPrefetched: inspection.isPrefetched,
          isPrefetching: inspection.isPrefetching,
        });
      }
    },
    [coordinator, fileHash, totalPages]
  );

  const triggerTranslateCurrentPage = useCallback(
    async (pageNumber: number, forceRerun = false) => {
      if (!fileHash || pageNumber < 1 || pageNumber > totalPages) return;

      await coordinator.confirmAndTranslatePage({
        pageNumber,
        targetLanguage: settings.targetLanguage,
        apiKeys: settings.apiKeys,
        forceRerun,
        callbacks: {
          onLoading: (p) => {
            setDisplayState({ kind: 'translating', pageNumber: p, activeModel: null });
          },
          onModelAttempt: (p, modelId, keyLabel) => {
            setDisplayState({
              kind: 'translating',
              pageNumber: p,
              activeModel: `${modelId} · ${keyLabel}`,
            });
          },
          onReady: (result) => {
            setDisplayState({ kind: 'revealed', result });
          },
          onError: (p, err) => {
            setDisplayState({ kind: 'error', pageNumber: p, message: err.message });
          },
          onPrefetchStatusChange: (status) => {
            setPrefetchStatus(status);
          },
          onCurrentPagePrefetchReady: (p) => {
            setDisplayState((prev) =>
              prev.kind === 'awaiting_confirmation' && prev.pageNumber === p
                ? { ...prev, isPrefetched: true, isPrefetching: false }
                : prev
            );
          },
          onRevealedPagesUpdated: (pages) => {
            setRevealedPages(pages);
          },
        },
      });
    },
    [coordinator, fileHash, settings.apiKeys, settings.targetLanguage, totalPages]
  );

  const loadPdfFromBytes = useCallback(
    async (bytes: Uint8Array, title: string) => {
      coordinator.setDocument(null);
      setDisplayState({ kind: 'empty' });
      setPrefetchStatus({ state: 'idle' });

      const [hash, loadedDoc] = await Promise.all([
        computeSha256(bytes),
        loadPdfDocument(bytes),
      ]);

      const revealedPageList = await cacheStore.getRevealedPageNumbers(
        hash,
        settings.targetLanguage
      );

      setPdfBytes(bytes);
      setPdfDoc(loadedDoc);
      setFileHash(hash);
      setDocumentTitle(title);
      setTotalPages(loadedDoc.numPages);
      setCurrentPage(1);
      setRevealedPages(revealedPageList);

      const getPayloadProvider = (pageNum: number): PagePayloadProvider => ({
        getPdfBase64: async () => {
          const singlePdf = await extractSinglePagePdf(bytes, pageNum);
          return uint8ArrayToBase64(singlePdf);
        },
        getPngBase64: async () => {
          const pngBytes = await renderPageToPng(loadedDoc, pageNum, 150);
          return uint8ArrayToBase64(pngBytes);
        },
      });

      coordinator.setDocument({
        fileHash: hash,
        totalPages: loadedDoc.numPages,
        getPayloadProvider,
      });

      const inspection = await coordinator.inspectPage(1, settings.targetLanguage);
      if (inspection?.status === 'revealed') {
        setDisplayState({ kind: 'revealed', result: inspection.result });
      } else {
        setDisplayState({
          kind: 'awaiting_confirmation',
          pageNumber: 1,
          isPrefetched: inspection?.status === 'awaiting_confirmation' ? inspection.isPrefetched : false,
          isPrefetching: false,
        });
      }
    },
    [cacheStore, coordinator, settings.targetLanguage]
  );

  const handleOpenPdf = useCallback(async () => {
    if (isTauriRuntime()) {
      try {
        const selected = await openDialog({
          multiple: false,
          filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
        });
        if (!selected || Array.isArray(selected)) return;
        const bytes = await readFile(selected);
        await loadPdfFromBytes(bytes, extractFileName(selected));
      } catch (err) {
        setDisplayState({
          kind: 'error',
          pageNumber: currentPage,
          message: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    fileInputRef.current?.click();
  }, [currentPage, loadPdfFromBytes]);

  const handleBrowserFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buffer = await file.arrayBuffer();
    await loadPdfFromBytes(new Uint8Array(buffer), file.name);
  };

  // Keyboard navigation: ArrowLeft / ArrowRight when not typing in inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settingsOpen || totalPages === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      if (e.key === 'ArrowLeft' && currentPage > 1) {
        e.preventDefault();
        void inspectAndDisplayPage(currentPage - 1, settings.targetLanguage);
      } else if (e.key === 'ArrowRight' && currentPage < totalPages) {
        e.preventDefault();
        void inspectAndDisplayPage(currentPage + 1, settings.targetLanguage);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPage, inspectAndDisplayPage, settings.targetLanguage, settingsOpen, totalPages]);

  const handleLanguageChange = useCallback(
    async (newLang: TargetLanguageCode) => {
      const updated: AppSettings = { ...settings, targetLanguage: newLang };
      setSettings(updated);
      saveSettings(updated);

      if (fileHash) {
        const list = await cacheStore.getRevealedPageNumbers(fileHash, newLang);
        setRevealedPages(list);
        await inspectAndDisplayPage(currentPage, newLang);
      }
    },
    [cacheStore, currentPage, fileHash, inspectAndDisplayPage, settings]
  );

  const handleSaveSettings = useCallback(
    async (updated: AppSettings) => {
      const langChanged = updated.targetLanguage !== settings.targetLanguage;
      setSettings(updated);
      saveSettings(updated);

      if (langChanged && fileHash) {
        const list = await cacheStore.getRevealedPageNumbers(fileHash, updated.targetLanguage);
        setRevealedPages(list);
        await inspectAndDisplayPage(currentPage, updated.targetLanguage);
      }
    },
    [cacheStore, currentPage, fileHash, inspectAndDisplayPage, settings.targetLanguage]
  );

  // Resizable split divider handlers
  const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleDividerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !splitContainerRef.current) return;
    const rect = splitContainerRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (e.clientX - rect.left) / rect.width;
    setSplitRatio(Math.max(0.25, Math.min(0.75, ratio)));
  };

  const handleDividerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleExportHtml = useCallback(async () => {
    if (!fileHash || !documentTitle) return;
    const pages = await cacheStore.getRevealedPages(fileHash, settings.targetLanguage);
    if (pages.length === 0) return;

    const html = buildPrintableHtmlDocument(documentTitle, pages, settings.targetLanguage);
    const defaultFilename = `${documentTitle.replace(/\.pdf$/i, '')}-${settings.targetLanguage}.html`;

    if (isTauriRuntime()) {
      const savePath = await saveDialog({
        defaultPath: defaultFilename,
        filters: [{ name: 'HTML Document', extensions: ['html'] }],
      });
      if (!savePath) return;
      await writeTextFile(savePath, html);
      return;
    }

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = defaultFilename;
    link.click();
    URL.revokeObjectURL(url);
  }, [cacheStore, documentTitle, fileHash, settings.targetLanguage]);

  const handlePrintPdf = useCallback(async () => {
    if (!fileHash || !documentTitle) return;
    const pages = await cacheStore.getRevealedPages(fileHash, settings.targetLanguage);
    if (pages.length === 0) return;

    const html = buildPrintableHtmlDocument(documentTitle, pages, settings.targetLanguage);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (!frameDoc) {
      document.body.removeChild(iframe);
      return;
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }, 350);
  }, [cacheStore, documentTitle, fileHash, settings.targetLanguage]);

  void pdfBytes;

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf"
        className="hidden"
        onChange={handleBrowserFileSelected}
      />

      <Toolbar
        documentTitle={documentTitle}
        currentPage={currentPage}
        totalPages={totalPages}
        viewMode={viewMode}
        targetLanguage={settings.targetLanguage}
        revealedCount={revealedPages.length}
        onOpenPdf={() => void handleOpenPdf()}
        onPageChange={(p) => void inspectAndDisplayPage(p, settings.targetLanguage)}
        onViewModeChange={setViewMode}
        onTargetLanguageChange={(lang) => void handleLanguageChange(lang)}
        onExportHtml={() => void handleExportHtml()}
        onPrintPdf={() => void handlePrintPdf()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Resizable Split-Pane Workspace */}
      <main ref={splitContainerRef} className="flex-1 flex min-h-0 overflow-hidden">
        {viewMode !== 'translated' && (
          <section
            className="h-full min-w-0 overflow-hidden"
            style={{
              width: viewMode === 'original' ? '100%' : `${splitRatio * 100}%`,
            }}
          >
            <PdfViewerPane pdfDoc={pdfDoc} pageNumber={currentPage} />
          </section>
        )}

        {viewMode === 'split' && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panes"
            onPointerDown={handleDividerPointerDown}
            onPointerMove={handleDividerPointerMove}
            onPointerUp={handleDividerPointerUp}
            className="w-1.5 h-full cursor-col-resize shrink-0 transition-colors hover:bg-sky-500/40 flex items-center justify-center"
            style={{
              backgroundColor: 'var(--border-color)',
            }}
          >
            <div className="w-0.5 h-8 rounded-full bg-current opacity-25" />
          </div>
        )}

        {viewMode !== 'original' && (
          <section
            className="h-full min-w-0 overflow-hidden"
            style={{
              width: viewMode === 'translated' ? '100%' : `${(1 - splitRatio) * 100}%`,
            }}
          >
            <PersianReaderPane
              hasDocument={Boolean(pdfDoc)}
              pageNumber={currentPage}
              targetLanguage={settings.targetLanguage}
              displayState={displayState}
              prefetchStatus={prefetchStatus}
              fontSizePx={settings.fontSizePx}
              hasActiveKeys={hasActiveKeys}
              onConfirmTranslate={() => void triggerTranslateCurrentPage(currentPage, false)}
              onRerun={() => void triggerTranslateCurrentPage(currentPage, true)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </section>
        )}
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        getKeyStatusSummary={(entry) => cascadeManager.getKeyStatusSummary(entry)}
        onClose={() => setSettingsOpen(false)}
        onSave={(updated) => void handleSaveSettings(updated)}
        onResetQuotas={() => cascadeManager.resetQuotaState()}
      />
    </div>
  );
};

export default App;
