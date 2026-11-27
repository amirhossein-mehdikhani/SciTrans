import React, { useCallback, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import { preprocessMathMarkdown } from '../core/mathPreprocessor';

interface MarkdownRendererProps {
  markdown: string;
  interactive?: boolean;
  scriptDirection?: 'rtl' | 'ltr';
}

const RTL_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0590-\u05FF]/;

function extractNodeText(children: React.ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') {
    return String(children);
  }
  if (Array.isArray(children)) {
    return children.map(extractNodeText).join('');
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(children)) {
    return extractNodeText(children.props.children);
  }
  return '';
}

function isLtrNumericOrSymbolicCell(children: React.ReactNode): boolean {
  const text = extractNodeText(children).trim();
  if (!text) return false;
  return !RTL_CHAR_REGEX.test(text);
}

const MathDisplayBlock: React.FC<{
  className?: string;
  children?: React.ReactNode;
  interactive?: boolean;
}> = ({ className, children, interactive = true }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  const handleCopyLatex = useCallback(async () => {
    const annotation = containerRef.current?.querySelector(
      'annotation[encoding="application/x-tex"]'
    );
    const tex = annotation?.textContent?.trim();
    if (!tex) return;

    try {
      await navigator.clipboard.writeText(tex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = tex;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  }, []);

  return (
    <div ref={containerRef} className="math-display-container group">
      {interactive && (
        <button
          type="button"
          onClick={handleCopyLatex}
          title="Copy LaTeX"
          className="math-copy-btn inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-sans font-medium border shadow-sm transition-colors"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-color)',
            color: copied ? 'var(--accent)' : 'var(--text-secondary)',
          }}
        >
          {copied ? (
            <>
              <Check className="w-3 h-3" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy LaTeX</span>
            </>
          )}
        </button>
      )}
      <span className={className} dir="ltr">
        {children}
      </span>
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = React.memo(
  ({ markdown, interactive = true, scriptDirection = 'rtl' }) => {
    const processedMarkdown = useMemo(() => preprocessMathMarkdown(markdown), [markdown]);

    return (
      <ReactMarkdown
        remarkPlugins={[remarkMath, remarkGfm]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          span({ className, children, ...props }) {
            if (className && className.split(/\s+/).includes('katex-display')) {
              return (
                <MathDisplayBlock className={className} interactive={interactive}>
                  {children}
                </MathDisplayBlock>
              );
            }
            return (
              <span className={className} {...props}>
                {children}
              </span>
            );
          },
          table({ children, ...props }) {
            return (
              <div className="table-scroll-wrapper custom-scrollbar">
                <table {...props}>{children}</table>
              </div>
            );
          },
          td({ children, style, ...props }) {
            const forceLtr = scriptDirection === 'rtl' && isLtrNumericOrSymbolicCell(children);
            return (
              <td
                dir={forceLtr ? 'ltr' : 'auto'}
                style={{
                  ...style,
                  textAlign: forceLtr ? 'left' : undefined,
                  unicodeBidi: forceLtr ? 'isolate' : undefined,
                }}
                {...props}
              >
                {children}
              </td>
            );
          },
          th({ children, style, ...props }) {
            const forceLtr = scriptDirection === 'rtl' && isLtrNumericOrSymbolicCell(children);
            return (
              <th
                dir={forceLtr ? 'ltr' : 'auto'}
                style={{
                  ...style,
                  textAlign: forceLtr ? 'left' : undefined,
                }}
                {...props}
              >
                {children}
              </th>
            );
          },
          pre({ children, ...props }) {
            return (
              <pre dir="ltr" {...props}>
                {children}
              </pre>
            );
          },
          a({ href, children, ...props }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-dotted underline-offset-4"
                style={{ color: 'var(--accent)' }}
                {...props}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {processedMarkdown}
      </ReactMarkdown>
    );
  }
);

MarkdownRenderer.displayName = 'MarkdownRenderer';
