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
  PageTranslationStatus,
  PrefetchStatus,
  TranslationResult,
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

  const [pageStatus, setPageStatus] = useState<PageTranslationStatus>('idle');
  const [activeAttemptModel, setActiveAttemptModel] = useState<string | null>(null);
  const [currentResult, setCurrentResult] = useState<TranslationResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [prefetchStatus, setPrefetchStatus] = useState<PrefetchStatus>({ state: 'idle' });
  const [cachedPages, setCachedPages] = useState<number[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  const cacheStore = useMemo(() => createCacheStore(), []);
  const cascadeManager = useMemo(() => new ModelCascadeManager(), []);
  const coordinator = useMemo(
    () => new PageWindowCoordinator(cascadeManager, cacheStore),
    [cascadeManager, cacheStore]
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

  const navigateToPage = useCallback(
    async (
      targetPage: number,
      opts: { forceRerun?: boolean; overrideAutoTranslate?: boolean } = {}
    ) => {
      if (!fileHash || targetPage < 1 || targetPage > totalPages) return;

      setCurrentPage(targetPage);
      setErrorMessage(null);
      setActiveAttemptModel(null);

      const autoTranslate =
        opts.overrideAutoTranslate !== undefined
          ? opts.overrideAutoTranslate
          : settings.autoTranslate;

      if (!opts.forceRerun) {
        const peek = await coordinator.peekCachedPage(fileHash, targetPage);
        if (peek) {
          setCurrentResult(peek);
          setPageStatus('ready');
        } else {
          setCurrentResult(null);
          setPageStatus(autoTranslate && settings.apiKey.trim() ? 'translating' : 'idle');
        }
      } else {
        setPageStatus('translating');
      }

      await coordinator.openPage({
        pageNumber: targetPage,
        apiKey: settings.apiKey,
        autoTranslate,
        forceRerun: opts.forceRerun,
        callbacks: {
          onCurrentPageLoading: () => {
            setPageStatus('translating');
            setErrorMessage(null);
          },
          onCurrentPageModelAttempt: (_page, modelId) => {
            setActiveAttemptModel(modelId);
          },
          onCurrentPageReady: (result) => {
            setCurrentResult(result);
            setPageStatus('ready');
            setErrorMessage(null);
            setActiveAttemptModel(null);
          },
          onCurrentPageError: (_page, err) => {
            setPageStatus('error');
            setErrorMessage(err.message);
            setActiveAttemptModel(null);
          },
          onPrefetchStatusChange: (status) => {
            setPrefetchStatus(status);
          },
          onCachedPagesUpdated: (pages) => {
            setCachedPages(pages);
          },
        },
      });
    },
    [coordinator, fileHash, settings.apiKey, settings.autoTranslate, totalPages]
  );

  const loadPdfFromBytes = useCallback(
    async (bytes: Uint8Array, title: string) => {
      coordinator.setDocument(null);
      setPageStatus('checking_cache');
      setCurrentResult(null);
      setErrorMessage(null);
      setPrefetchStatus({ state: 'idle' });
      setActiveAttemptModel(null);

      const [hash, loadedDoc] = await Promise.all([
        computeSha256(bytes),
        loadPdfDocument(bytes),
      ]);

      const cachedPageList = await cacheStore.getCachedPageNumbers(hash);

      setPdfBytes(bytes);
      setPdfDoc(loadedDoc);
      setFileHash(hash);
      setDocumentTitle(title);
      setTotalPages(loadedDoc.numPages);
      setCurrentPage(1);
      setCachedPages(cachedPageList);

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

      // Zero-cost open: check SQLite cache for page 1 without triggering API calls on file open.
      const cachedPage1 = await coordinator.peekCachedPage(hash, 1);
      if (cachedPage1) {
        setCurrentResult(cachedPage1);
        setPageStatus('ready');
      } else {
        setCurrentResult(null);
        setPageStatus('idle');
      }
    },
    [cacheStore, coordinator]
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
        setErrorMessage(err instanceof Error ? err.message : String(err));
        setPageStatus('error');
      }
      return;
    }

    fileInputRef.current?.click();
  }, [loadPdfFromBytes]);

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
        void navigateToPage(currentPage - 1);
      } else if (e.key === 'ArrowRight' && currentPage < totalPages) {
        e.preventDefault();
        void navigateToPage(currentPage + 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentPage, navigateToPage, settingsOpen, totalPages]);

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

  const handleSaveSettings = (updated: AppSettings) => {
    setSettings(updated);
    saveSettings(updated);
  };

  const handleExportHtml = useCallback(async () => {
    if (!fileHash || !documentTitle) return;
    const pages = await cacheStore.getAllPages(fileHash);
    if (pages.length === 0) return;

    const html = buildPrintableHtmlDocument(documentTitle, pages);
    const defaultFilename = `${documentTitle.replace(/\.pdf$/i, '')}-persian.html`;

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
  }, [cacheStore, documentTitle, fileHash]);

  const handlePrintPdf = useCallback(async () => {
    if (!fileHash || !documentTitle) return;
    const pages = await cacheStore.getAllPages(fileHash);
    if (pages.length === 0) return;

    const html = buildPrintableHtmlDocument(documentTitle, pages);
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
  }, [cacheStore, documentTitle, fileHash]);

  // Suppress unused variable warning for pdfBytes kept in state for lifecycle retention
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
        cachedCount={cachedPages.length}
        onOpenPdf={() => void handleOpenPdf()}
        onPageChange={(p) => void navigateToPage(p)}
        onViewModeChange={setViewMode}
        onExportHtml={() => void handleExportHtml()}
        onPrintPdf={() => void handlePrintPdf()}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Resizable Split-Pane Workspace */}
      <main ref={splitContainerRef} className="flex-1 flex min-h-0 overflow-hidden">
        {viewMode !== 'persian' && (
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
              width: viewMode === 'persian' ? '100%' : `${(1 - splitRatio) * 100}%`,
            }}
          >
            <PersianReaderPane
              hasDocument={Boolean(pdfDoc)}
              pageNumber={currentPage}
              status={pageStatus}
              activeAttemptModel={activeAttemptModel}
              result={currentResult}
              errorMessage={errorMessage}
              prefetchStatus={prefetchStatus}
              fontSizePx={settings.fontSizePx}
              hasApiKey={Boolean(settings.apiKey.trim())}
              onRerun={() =>
                void navigateToPage(currentPage, {
                  forceRerun: true,
                  overrideAutoTranslate: true,
                })
              }
              onTranslateNow={() =>
                void navigateToPage(currentPage, {
                  overrideAutoTranslate: true,
                })
              }
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </section>
        )}
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        modelStates={cascadeManager.getModelStates()}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
        onResetQuotas={() => {
          cascadeManager.resetQuotaState();
          setSettingsOpen(false);
        }}
      />
    </div>
  );
};

export default App;
