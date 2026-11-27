import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import katexCss from 'katex/dist/katex.min.css?inline';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import type { CachedTranslationRecord, TargetLanguageCode } from '../types';
import { getTargetLanguageInfo } from './languages';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone, print-ready HTML document with embedded KaTeX CSS
 * and adaptive RTL/LTR layout for all revealed translated pages.
 */
export function buildPrintableHtmlDocument(
  documentTitle: string,
  pages: CachedTranslationRecord[],
  targetLanguage: TargetLanguageCode = 'fa'
): string {
  const langInfo = getTargetLanguageInfo(targetLanguage);
  const isRtl = langInfo.dir === 'rtl';

  const renderedPagesHtml = pages
    .map((page) => {
      const bodyMarkup = renderToStaticMarkup(
        React.createElement(MarkdownRenderer, {
          markdown: page.translatedMarkdown,
          interactive: false,
          scriptDirection: langInfo.dir,
        })
      );
      return `
      <section class="page-section" dir="${langInfo.dir}">
        <header class="page-meta" dir="ltr">
          <span>Page ${page.pageNumber} (${escapeHtml(langInfo.promptName)})</span>
          <span>Translated by ${escapeHtml(page.modelUsed)}</span>
        </header>
        <article class="translated-reader ${isRtl ? 'reader-rtl' : 'reader-ltr'}">
          ${bodyMarkup}
        </article>
      </section>`;
    })
    .join('\n');

  const safeTitle = escapeHtml(documentTitle.replace(/\.pdf$/i, ''));

  return `<!doctype html>
<html lang="${escapeHtml(langInfo.code)}" dir="${langInfo.dir}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — ${escapeHtml(langInfo.promptName)} Translation</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Vazirmatn:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    ${katexCss}

    :root {
      color-scheme: light;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 2rem 1.25rem;
      background: #f8fafc;
      color: #0f172a;
      font-family: ${isRtl ? "'Vazirmatn', Tahoma, Arial, sans-serif" : "'Inter', system-ui, -apple-system, sans-serif"};
    }

    .doc-container {
      max-width: 74ch;
      margin: 0 auto;
    }

    .doc-header {
      text-align: center;
      padding-bottom: 1.5rem;
      margin-bottom: 2rem;
      border-bottom: 2px solid #cbd5e1;
    }

    .doc-header h1 {
      margin: 0 0 0.4rem 0;
      font-size: 1.4rem;
    }

    .doc-header p {
      margin: 0;
      font-size: 0.85rem;
      color: #475569;
    }

    .page-section {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 2rem 2.25rem;
      margin-bottom: 1.75rem;
    }

    .page-meta {
      display: flex;
      justify-content: space-between;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 0.75rem;
      color: #64748b;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 0.5rem;
      margin-bottom: 1.25rem;
    }

    .translated-reader {
      font-size: 16.5px;
      line-height: ${isRtl ? '1.9' : '1.75'};
    }

    .translated-reader.reader-rtl {
      font-family: 'Vazirmatn', Tahoma, Arial, sans-serif;
      direction: rtl;
      text-align: justify;
    }

    .translated-reader.reader-ltr {
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      direction: ltr;
      text-align: left;
    }

    .translated-reader h1,
    .translated-reader h2,
    .translated-reader h3 {
      text-align: start;
      line-height: 1.5;
    }

    .translated-reader .katex,
    .translated-reader .katex-display {
      direction: ltr !important;
      unicode-bidi: isolate !important;
    }

    .translated-reader .katex-display {
      overflow-x: auto;
      padding: 0.6rem 0;
      margin: 1rem 0;
    }

    .translated-reader blockquote {
      margin: 1.15rem 0;
      padding: 0.75rem 1rem;
      background: #f8fafc;
      border-radius: 4px;
    }

    .translated-reader.reader-rtl blockquote {
      border-right: 4px solid #0284c7;
      border-left: none;
    }

    .translated-reader.reader-ltr blockquote {
      border-left: 4px solid #0284c7;
      border-right: none;
    }

    .translated-reader pre {
      direction: ltr;
      unicode-bidi: isolate;
      text-align: left;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 0.85rem 1rem;
      overflow-x: auto;
      font-size: 0.85em;
    }

    .table-scroll-wrapper {
      overflow-x: auto;
      margin: 1.2rem 0;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
    }

    .translated-reader table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9em;
    }

    .translated-reader th,
    .translated-reader td {
      padding: 0.5rem 0.75rem;
      border: 1px solid #e2e8f0;
    }

    .translated-reader thead th {
      background: #f1f5f9;
      text-align: start;
    }

    @media print {
      body {
        background: #ffffff;
        padding: 0;
      }
      .page-section {
        border: none;
        border-radius: 0;
        padding: 0;
        margin-bottom: 2rem;
        break-after: page;
      }
      .page-section:last-child {
        break-after: auto;
      }
    }
  </style>
</head>
<body>
  <main class="doc-container">
    <div class="doc-header" dir="auto">
      <h1>${safeTitle}</h1>
      <p dir="ltr">Language: ${escapeHtml(langInfo.promptName)} · Translated pages included: ${pages.length}</p>
    </div>
    ${renderedPagesHtml}
  </main>
</body>
</html>`;
}
