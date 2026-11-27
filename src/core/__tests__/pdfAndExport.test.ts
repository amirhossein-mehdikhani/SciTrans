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
  it('renders RTL HTML with preprocessed KaTeX math for Persian', () => {
    const html = buildPrintableHtmlDocument(
      'Attention_Is_All_You_Need.pdf',
      [
        {
          fileHash: 'abc',
          pageNumber: 1,
          targetLanguage: 'fa',
          translatedMarkdown:
            '# عنوان مقاله\n\n\\mathbf{v} = \\sum_{i=1}^k \\lambda_i \\mathbf{x}_i \\tag{۲.۶۵}',
          modelUsed: 'gemini-4-hydrogen',
          isRevealed: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      'fa'
    );

    expect(html).toContain('lang="fa" dir="rtl"');
    expect(html).toContain('reader-rtl');
    expect(html).toContain('Translated by gemini-4-hydrogen');
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('(2.65)');
  });

  it('adapts to LTR layout for LTR target languages like German', () => {
    const html = buildPrintableHtmlDocument(
      'Paper.pdf',
      [
        {
          fileHash: 'abc',
          pageNumber: 1,
          targetLanguage: 'de',
          translatedMarkdown: '> **Abbildung 1:** $E = mc^2$',
          modelUsed: 'gemini-4-hydrogen',
          isRevealed: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      'de'
    );

    expect(html).toContain('lang="de" dir="ltr"');
    expect(html).toContain('reader-ltr');
    expect(html).toContain('Language: German');
  });
});
