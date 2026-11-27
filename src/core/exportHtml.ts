import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import katexCss from 'katex/dist/katex.min.css?inline';
import type { CachedTranslationRecord } from '../types';
import { MarkdownRenderer } from '../components/MarkdownRenderer';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone, print-ready RTL HTML document with embedded KaTeX CSS
 * containing all translated pages for the active PDF.
 */
export function buildPrintableHtmlDocument(
  documentTitle: string,
  pages: CachedTranslationRecord[]
): string {
  const renderedPagesHtml = pages
    .map((page) => {
      const bodyMarkup = renderToStaticMarkup(
        React.createElement(MarkdownRenderer, {
          markdown: page.translatedMarkdown,
          interactive: false,
        })
      );
      return `
      <section class="page-section" dir="rtl">
        <header class="page-meta" dir="ltr">
          <span>Page ${page.pageNumber}</span>
          <span>Translated by ${escapeHtml(page.modelUsed)}</span>
        </header>
        <article class="persian-reader">
          ${bodyMarkup}
        </article>
      </section>`;
    })
    .join('\n');

  const safeTitle = escapeHtml(documentTitle.replace(/\.pdf$/i, ''));

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Persian Translation</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700&display=swap" rel="stylesheet" />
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
      font-family: 'Vazirmatn', Tahoma, Arial, sans-serif;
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

    .persian-reader {
      font-family: 'Vazirmatn', Tahoma, Arial, sans-serif;
      font-size: 16.5px;
      line-height: 1.9;
      text-align: justify;
    }

    .persian-reader h1,
    .persian-reader h2,
    .persian-reader h3 {
      text-align: right;
      line-height: 1.5;
    }

    .persian-reader .katex,
    .persian-reader .katex-display {
      direction: ltr !important;
      unicode-bidi: isolate !important;
    }

    .persian-reader .katex-display {
      overflow-x: auto;
      padding: 0.6rem 0;
      margin: 1rem 0;
    }

    .persian-reader blockquote {
      margin: 1.15rem 0;
      padding: 0.75rem 1rem;
      border-inline-start: 3px solid #0284c7;
      background: #f8fafc;
      border-radius: 4px;
    }

    .persian-reader pre {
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

    .persian-reader table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9em;
    }

    .persian-reader th,
    .persian-reader td {
      padding: 0.5rem 0.75rem;
      border: 1px solid #e2e8f0;
    }

    .persian-reader thead th {
      background: #f1f5f9;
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
      <p dir="ltr">Translated pages included: ${pages.length}</p>
    </div>
    ${renderedPagesHtml}
  </main>
</body>
</html>`;
}
