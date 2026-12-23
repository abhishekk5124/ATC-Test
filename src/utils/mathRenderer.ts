import katex from 'katex';

export type MathSegment =
  | { kind: 'text'; value: string }
  | { kind: 'inline'; value: string }
  | { kind: 'display'; value: string };

/**
 * Splits plain text into alternating plain text, inline math ($...$ or \(...\)),
 * and display math ($$...$$ or \[...\]) segments.
 */
export function parseMathSegments(input: string): MathSegment[] {
  if (!input) return [];
  const pattern = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\])+(?<!\s)\$)/g;
  const segments: MathSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', value: input.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('$$') && raw.endsWith('$$')) {
      segments.push({ kind: 'display', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\[') && raw.endsWith('\\]')) {
      segments.push({ kind: 'display', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('\\(') && raw.endsWith('\\)')) {
      segments.push({ kind: 'inline', value: raw.slice(2, -2).trim() });
    } else if (raw.startsWith('$') && raw.endsWith('$')) {
      segments.push({ kind: 'inline', value: raw.slice(1, -1).trim() });
    } else {
      segments.push({ kind: 'text', value: raw });
    }
    lastIndex = match.index + raw.length;
  }

  if (lastIndex < input.length) {
    segments.push({ kind: 'text', value: input.slice(lastIndex) });
  }
  return segments;
}

/**
 * Renders a LaTeX / jsMath / jMath expression safely to HTML via KaTeX.
 * Always keeps trust: false so raw links/styles/commands cannot execute scripts.
 */
export function renderLatexSafe(expr: string, displayMode = false): string {
  if (!expr || !expr.trim()) return '';
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      macros: {
        // Common academic aliases alongside native \jmath / \imath support
        '\\jhat': '\\hat{\\jmath}',
        '\\ihat': '\\hat{\\imath}',
        '\\jvec': '\\vec{\\jmath}',
        '\\ivec': '\\vec{\\imath}',
      },
    });
  } catch {
    return escapeHtmlText(expr);
  }
}

export function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Hydrates any sanitized HTML string containing math delimiters ($$...$$, $...$, \(...\), \[...\])
 * outside of <code> / <pre> blocks using DOM traversal (browser) so tags remain structurally intact.
 */
export function renderMathInSanitizedHtml(sanitizedHtml: string): string {
  if (!sanitizedHtml) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return sanitizedHtml;
  }

  // Fast path if no delimiters exist
  if (!/[$\\]/.test(sanitizedHtml)) {
    return sanitizedHtml;
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${sanitizedHtml}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return sanitizedHtml;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const parentTag = node.parentElement?.tagName.toLowerCase();
    if (parentTag !== 'code' && parentTag !== 'pre' && parentTag !== 'script' && parentTag !== 'style') {
      if (node.nodeValue && /[$\\]/.test(node.nodeValue)) {
        textNodes.push(node as Text);
      }
    }
    node = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const text = textNode.nodeValue || '';
    const segments = parseMathSegments(text);
    const hasMath = segments.some((s) => s.kind !== 'text');
    if (!hasMath) continue;

    const fragment = doc.createDocumentFragment();
    for (const seg of segments) {
      if (seg.kind === 'text') {
        fragment.appendChild(doc.createTextNode(seg.value));
      } else {
        const span = doc.createElement('span');
        span.innerHTML = renderLatexSafe(seg.value, seg.kind === 'display');
        fragment.appendChild(span);
      }
    }
    textNode.parentNode?.replaceChild(fragment, textNode);
  }

  return root.innerHTML;
}

/**
 * Strips outer delimiters if an author provides content_type: "jmath" | "latex" | "math"
 * wrapped in $$...$$ or $...$ or bare LaTeX.
 */
export function unwrapMathExpression(raw: string): { expr: string; display: boolean } {
  const trimmed = (raw || '').trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return { expr: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length >= 4) {
    return { expr: trimmed.slice(2, -2).trim(), display: true };
  }
  if (trimmed.startsWith('\\(') && trimmed.endsWith('\\)') && trimmed.length >= 4) {
    return { expr: trimmed.slice(2, -2).trim(), display: false };
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length >= 2) {
    return { expr: trimmed.slice(1, -1).trim(), display: false };
  }
  return { expr: trimmed, display: false };
}
