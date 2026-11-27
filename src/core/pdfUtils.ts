import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let workerConfigured = false;

/**
 * Configures PDF.js worker URL once for Vite / Tauri offline execution.
 */
export function configurePdfJsWorker(): void {
  if (workerConfigured) {
    return;
  }
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
  workerConfigured = true;
}

/**
 * Loads a PDF document from raw bytes using PDF.js.
 */
export async function loadPdfDocument(pdfBytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  configurePdfJsWorker();
  // Clone bytes because PDF.js transfers the underlying ArrayBuffer to its worker.
  const copy = new Uint8Array(pdfBytes);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return await loadingTask.promise;
}

/**
 * Computes lowercase hex SHA-256 digest of a PDF byte buffer.
 */
export async function computeSha256(bytes: Uint8Array): Promise<string> {
  const bufferCopy = new Uint8Array(bytes.byteLength);
  bufferCopy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bufferCopy.buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Extracts a single 1-indexed page as a standalone PDF buffer using pdf-lib.
 */
export async function extractSinglePagePdf(
  pdfBytes: Uint8Array,
  pageNumber: number
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  if (pageNumber < 1 || pageNumber > totalPages) {
    throw new RangeError(`Page number ${pageNumber} out of bounds (1..${totalPages})`);
  }
  const singlePageDoc = await PDFDocument.create();
  const [copiedPage] = await singlePageDoc.copyPages(srcDoc, [pageNumber - 1]);
  singlePageDoc.addPage(copiedPage);
  return await singlePageDoc.save();
}

/**
 * Renders a 1-indexed PDF page to a PNG buffer at the requested DPI (default 150 DPI).
 */
export async function renderPageToPng(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  dpi = 150
): Promise<Uint8Array> {
  const page = await pdfDoc.getPage(pageNumber);
  const scale = dpi / 72;
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));

  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Failed to create 2D canvas context for PNG rendering.');
  }

  // Fill white background so transparent PDFs render crisply for vision models.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport,
  }).promise;

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) {
        resolve(result);
      } else {
        reject(new Error('Canvas toBlob failed while encoding page PNG.'));
      }
    }, 'image/png');
  });

  const arrayBuffer = await blob.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

/**
 * Converts a Uint8Array to a base64 string without exceeding call-stack limits.
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}
