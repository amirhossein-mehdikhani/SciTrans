import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { normalizeDigitsToAscii, preprocessMathMarkdown } from '../mathPreprocessor';

describe('normalizeDigitsToAscii', () => {
  it('converts Persian and Arabic-Indic digits to standard Latin digits', () => {
    expect(normalizeDigitsToAscii('۲.۶۵ و ٠١٢٣٤٥٦٧٨٩')).toBe('2.65 و 0123456789');
  });
});

describe('preprocessMathMarkdown', () => {
  it('wraps bare standalone LaTeX lines and converts Persian digits inside \\tag{...}', () => {
    const raw =
      'یک ترکیب خطی به صورت زیر است:\n' +
      '\\mathbf{v} = \\lambda_1 \\mathbf{x}_1 + \\dots + \\lambda_k \\mathbf{x}_k = \\sum_{i=1}^k \\lambda_i \\mathbf{x}_i \\in V \\tag{۲.۶۵}\n' +
      'که در آن $x_{۱}$ یک بردار است.';

    const processed = preprocessMathMarkdown(raw);
    expect(processed).toContain('$$\n\\mathbf{v} = \\lambda_1');
    expect(processed).toContain('\\tag{2.65}\n$$');
    expect(processed).toContain('$x_{1}$');

    const html = renderToStaticMarkup(
      React.createElement(MarkdownRenderer, { markdown: raw, interactive: false })
    );
    expect(html).toContain('class="katex-display"');
    expect(html).toContain('(2.65)');
    expect(html).not.toContain('katex-error');
  });

  it('normalizes \\[ ... \\] and \\( ... \\) delimiters', () => {
    const raw = 'Inline \\( E = mc^{۲} \\) and block:\n\\[\n\\frac{۱}{۲} + \\alpha\n\\]';
    const processed = preprocessMathMarkdown(raw);
    expect(processed).toContain('$E = mc^{2}$');
    expect(processed).toContain('$$\n\\frac{1}{2} + \\alpha\n$$');
  });

  it('does not alter digits or backslashes inside fenced code blocks or inline code', () => {
    const raw = '```python\nval = "۲.۶۵" # \\mathbf{x}\n```\nInline code `\\tag{۲}` and math $\\tag{۲}$.';
    const processed = preprocessMathMarkdown(raw);
    expect(processed).toContain('val = "۲.۶۵" # \\mathbf{x}');
    expect(processed).toContain('`\\tag{۲}`');
    expect(processed).toContain('$\\tag{2}$');
  });
});
