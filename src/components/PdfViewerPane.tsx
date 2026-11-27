import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { Contrast, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

interface PdfViewerPaneProps {
  pdfDoc: PDFDocumentProxy | null;
  pageNumber: number;
}

export const PdfViewerPane: React.FC<PdfViewerPaneProps> = ({ pdfDoc, pageNumber }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [customScale, setCustomScale] = useState(1.0);
  const [effectivePercent, setEffectivePercent] = useState(100);
  const [invertDark, setInvertDark] = useState(false);
  const [containerWidth, setContainerWidth] = useState(600);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      // Leave horizontal padding (32px) inside stage
      const available = Math.max(240, el.clientWidth - 40);
      setContainerWidth(available);
    };
    updateSize();

    const observer = new ResizeObserver(() => {
      updateSize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;

    let cancelled = false;
    let activeRenderTask: RenderTask | null = null;

    const render = async () => {
      try {
        setRenderError(null);
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const scale =
          zoomMode === 'fit'
            ? Math.max(0.4, Math.min(3.0, containerWidth / baseViewport.width))
            : customScale;

        setEffectivePercent(Math.round(scale * 100));

        const outputScale = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const context = canvas.getContext('2d');
        if (!context) return;

        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        context.setTransform(outputScale, 0, 0, outputScale, 0, 0);
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, viewport.width, viewport.height);

        activeRenderTask = page.render({
          canvasContext: context,
          viewport,
        });

        await activeRenderTask.promise;
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes('cancel')) {
          setRenderError(msg);
        }
      }
    };

    void render();

    return () => {
      cancelled = true;
      activeRenderTask?.cancel();
    };
  }, [pdfDoc, pageNumber, zoomMode, customScale, containerWidth]);

  const handleZoomOut = () => {
    const base = zoomMode === 'fit' ? effectivePercent / 100 : customScale;
    setZoomMode('custom');
    setCustomScale(Math.max(0.5, Number((base - 0.15).toFixed(2))));
  };

  const handleZoomIn = () => {
    const base = zoomMode === 'fit' ? effectivePercent / 100 : customScale;
    setZoomMode('custom');
    setCustomScale(Math.min(3.0, Number((base + 0.15).toFixed(2))));
  };

  const handleReset100 = () => {
    setZoomMode('custom');
    setCustomScale(1.0);
  };

  const handleFitWidth = () => {
    setZoomMode('fit');
  };

  return (
    <div className="flex flex-col h-full min-w-0">
      {/* Sub-toolbar */}
      <div
        className="flex items-center justify-between px-3 py-1.5 border-b text-xs shrink-0"
        style={{
          backgroundColor: 'var(--bg-toolbar)',
          borderColor: 'var(--border-color)',
          color: 'var(--text-secondary)',
        }}
      >
        <span className="font-medium tracking-tight">Original PDF</span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            disabled={!pdfDoc}
            title="Zoom Out"
            className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleReset100}
            disabled={!pdfDoc}
            title="Reset to 100%"
            className="px-2 py-0.5 rounded font-mono text-[11px] hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
          >
            {effectivePercent}%
          </button>

          <button
            type="button"
            onClick={handleZoomIn}
            disabled={!pdfDoc}
            title="Zoom In"
            className="p-1.5 rounded hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleFitWidth}
            disabled={!pdfDoc}
            title="Fit Width"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors disabled:opacity-40"
            style={{
              backgroundColor: zoomMode === 'fit' ? 'var(--accent-soft)' : 'transparent',
              color: zoomMode === 'fit' ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Maximize2 className="w-3 h-3" />
            <span>Fit Width</span>
          </button>

          <div
            className="w-px h-4 mx-1"
            style={{ backgroundColor: 'var(--border-color)' }}
          />

          <button
            type="button"
            onClick={() => setInvertDark((prev) => !prev)}
            title="Invert PDF colors for night reading"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors"
            style={{
              backgroundColor: invertDark ? 'var(--accent-soft)' : 'transparent',
              color: invertDark ? 'var(--accent)' : 'var(--text-secondary)',
            }}
          >
            <Contrast className="w-3.5 h-3.5" />
            <span>Invert</span>
          </button>
        </div>
      </div>

      {/* Independent scroll container */}
      <div
        ref={containerRef}
        className="flex-1 overflow-auto custom-scrollbar p-5 flex justify-center items-start"
        style={{ backgroundColor: 'var(--bg-pdf-stage)' }}
      >
        {!pdfDoc ? (
          <div
            className="self-center text-center max-w-xs text-sm"
            style={{ color: 'var(--text-muted)' }}
          >
            Open a scientific PDF to view pages here.
          </div>
        ) : renderError ? (
          <div className="self-center text-sm text-rose-500">
            Failed to render PDF page: {renderError}
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className="shadow-md rounded-sm transition-[filter] duration-150"
            style={{
              filter: invertDark ? 'invert(0.9) hue-rotate(180deg)' : 'none',
            }}
          />
        )}
      </div>
    </div>
  );
};
