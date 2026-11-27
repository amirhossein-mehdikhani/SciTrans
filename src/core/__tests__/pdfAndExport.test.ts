import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPrintableHtmlDocument } from '../exportHtml';
import { extractSinglePagePdf } from '../pdfUtils';

describe('extractSinglePagePdf', () => {
  it('extracts a standalone 1-page PDF for the requested page number', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 600]);
    doc.addPage([500, 700]);
    doc.addPage([600, 800]);
    const bytes = await doc.save();

    const singlePageBytes = await extractSinglePagePdf(bytes, 2);
    const extractedDoc = await PDFDocument.load(singlePageBytes);

    expect(extractedDoc.getPageCount()).toBe(1);
    const size = extractedDoc.getPage(0).getSize();
    expect(size.width).toBe(500);
    expect(size.height).toBe(700);
  });
});

describe('buildPrintableHtmlDocument', () => {
  it('renders RTL HTML with embedded KaTeX markup and all cached pages', () => {
    const html = buildPrintableHtmlDocument('Attention_Is_All_You_Need.pdf', [
      {
        fileHash: 'abc',
        pageNumber: 1,
        translatedMarkdown: '# عنوان مقاله\n\nفرمول $\\alpha + \\beta = \\gamma$ است.',
        modelUsed: 'gemini-4-hydrogen',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        fileHash: 'abc',
        pageNumber: 2,
        translatedMarkdown: '$$E = mc^2$$',
        modelUsed: 'gemini-3.8-flash',
        createdAt: '2026-01-01T00:01:00.000Z',
      },
    ]);

    expect(html).toContain('dir="rtl"');
    expect(html).toContain('Attention_Is_All_You_Need');
    expect(html).toContain('Translated by gemini-4-hydrogen');
    expect(html).toContain('Translated by gemini-3.8-flash');
    expect(html).toContain('class="katex"');
    expect(html).toContain('Translated pages included: 2');
  });
});
