const PERSIAN_ARABIC_DIGITS_MAP: Record<string, string> = {
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

const STANDALONE_LATEX_COMMAND_REGEX =
  /\\(?:mathbf|mathit|mathrm|mathbb|mathcal|boldsymbol|sum|int|iint|iiint|oint|prod|lim|frac|dfrac|tfrac|begin|end|tag|sqrt|left|right|overline|underline|hat|vec|bar|tilde|dot|ddot|text|operatorname)\b/;

/**
 * Converts Persian (`۰-۹`) and Arabic-Indic (`٠-٩`) digits to standard ASCII Latin digits (`0-9`).
 */
export function normalizeDigitsToAscii(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_ARABIC_DIGITS_MAP[ch] ?? ch);
}

/**
 * Normalizes `\[ ... \]` -> `\n$$\n...\n$$\n` and `\( ... \)` -> `$...$` outside code.
 */
function normalizeBracketMathDelimiters(text: string): string {
  // Display math \[ ... \] (possibly multiline)
  let out = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner: string) => {
    const trimmed = inner.trim();
    return `\n$$\n${trimmed}\n$$\n`;
  });

  // Inline math \( ... \)
  out = out.replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner: string) => {
    const trimmed = inner.trim();
    return `$${trimmed}$`;
  });

  return out;
}

/**
 * Wraps bare `\begin{...}...\end{...}` blocks and unwrapped standalone LaTeX lines
 * in `\n$$\n...\n$$\n`, and ensures single-line `$$ ... $$` blocks sit on separate lines.
 */
function wrapStandaloneLatexLines(text: string): string {
  // First normalize single-line `$$ ... $$` into multi-line `\n$$\n...\n$$\n`
  // without touching multi-line `$$` fences.
  const lines = text.split(/\r?\n/);
  const result: string[] = [];
  let inDisplayBlock = false;
  let inBareBeginEnv: string | null = null;
  let bareBeginBuffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inBareBeginEnv !== null) {
      bareBeginBuffer.push(line);
      if (trimmed.includes(`\\end{${inBareBeginEnv}}`)) {
        result.push('', '$$', ...bareBeginBuffer, '$$', '');
        inBareBeginEnv = null;
        bareBeginBuffer = [];
      }
      continue;
    }

    if (trimmed === '$$') {
      inDisplayBlock = !inDisplayBlock;
      result.push(trimmed);
      continue;
    }

    if (inDisplayBlock) {
      result.push(line);
      continue;
    }

    // Single-line `$$ ... $$`
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      const inner = trimmed.slice(2, -2).trim();
      result.push('', '$$', inner, '$$', '');
      continue;
    }

    // Bare `\begin{env}` not inside `$`
    const beginMatch = !line.includes('$') ? trimmed.match(/^\\begin\{([a-zA-Z*]+)\}/) : null;
    if (beginMatch) {
      const envName = beginMatch[1];
      if (trimmed.includes(`\\end{${envName}}`)) {
        result.push('', '$$', trimmed, '$$', '');
      } else {
        inBareBeginEnv = envName;
        bareBeginBuffer = [trimmed];
      }
      continue;
    }

    // Unwrapped standalone LaTeX line:
    // Must not already contain `$`, must not be a markdown structural line (heading/list/table/quote),
    // and must contain a recognizable LaTeX math command.
    const isMarkdownStructure = /^(?:#{1,6}\s|>|\s*[-*+]\s|\s*\d+\.\s|\|)/.test(trimmed);
    if (
      trimmed.length > 0 &&
      !line.includes('$') &&
      !isMarkdownStructure &&
      STANDALONE_LATEX_COMMAND_REGEX.test(trimmed)
    ) {
      result.push('', '$$', trimmed, '$$', '');
      continue;
    }

    result.push(line);
  }

  if (bareBeginBuffer.length > 0) {
    result.push('', '$$', ...bareBeginBuffer, '$$', '');
  }

  // Collapse excessive blank lines around `$$`
  return result.join('\n').replace(/\n{3,}/g, '\n\n');
}

/**
 * Converts Persian/Arabic digits inside all `$...$` and `$$...$$` segments to ASCII digits.
 */
function normalizeDigitsInsideMathDelimiters(text: string): string {
  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    // Escaped dollar `\$`
    if (text[i] === '\\' && text[i + 1] === '$') {
      out += '\\$';
      i += 2;
      continue;
    }

    // Display math `$$ ... $$`
    if (text[i] === '$' && text[i + 1] === '$') {
      const closeIdx = findClosingDoubleDollar(text, i + 2);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 2, closeIdx);
        out += `$$${normalizeDigitsToAscii(inner)}$$`;
        i = closeIdx + 2;
        continue;
      }
    }

    // Inline math `$ ... $`
    if (text[i] === '$') {
      const closeIdx = findClosingSingleDollar(text, i + 1);
      if (closeIdx !== -1) {
        const inner = text.slice(i + 1, closeIdx);
        out += `$${normalizeDigitsToAscii(inner)}$`;
        i = closeIdx + 1;
        continue;
      }
    }

    out += text[i];
    i += 1;
  }

  return out;
}

function findClosingDoubleDollar(text: string, start: number): number {
  let i = start;
  while (i < text.length - 1) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '$' && text[i + 1] === '$') {
      return i;
    }
    i += 1;
  }
  return -1;
}

function findClosingSingleDollar(text: string, start: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === '\n') {
      // Inline $...$ should not span blank/multiple lines indiscriminately
      return -1;
    }
    if (text[i] === '$' && text[i + 1] !== '$') {
      return i;
    }
    i += 1;
  }
  return -1;
}

function preprocessNonCodeSegment(segment: string): string {
  let processed = normalizeBracketMathDelimiters(segment);
  processed = wrapStandaloneLatexLines(processed);
  processed = normalizeDigitsInsideMathDelimiters(processed);
  return processed;
}

/**
 * Pre-processes translated Markdown before passing it to `react-markdown`:
 * - Leaves fenced code blocks and inline code spans untouched.
 * - Normalizes `\[ ... \]` and `\( ... \)` to `$$ ... $$` and `$ ... $`.
 * - Wraps unwrapped standalone LaTeX lines in `\n$$\n...\n$$\n`.
 * - Converts Persian/Arabic digits (`۰-۹`, `٠-٩`) to ASCII (`0-9`) inside all math blocks.
 */
export function preprocessMathMarkdown(markdown: string): string {
  if (!markdown) return '';

  // Match fenced code blocks (``` or ~~~) or inline code spans (`...`)
  const codePattern = /(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g;
  const parts: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = codePattern.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      parts.push(preprocessNonCodeSegment(markdown.slice(lastIndex, match.index)));
    }
    parts.push(match[0]);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < markdown.length) {
    parts.push(preprocessNonCodeSegment(markdown.slice(lastIndex)));
  }

  return parts.join('');
}
