import DOMPurify from 'dompurify';

const ALLOWED_HTML_TAGS = [
  'p', 'br', 'b', 'i', 'u', 's', 'em', 'strong', 'sub', 'sup',
  'span', 'div', 'ul', 'ol', 'li', 'code', 'pre', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'img', 'h3', 'h4', 'hr',
];

const ALLOWED_HTML_ATTR = [
  'href', 'src', 'alt', 'title', 'class', 'colspan', 'rowspan', 'width', 'height',
];

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getSafeImageUrl(raw: string | null | undefined): string {
  if (!isSafeHttpUrl(raw)) return '';
  return (raw as string).trim();
}

export function sanitizeHtml(dirty: string): string {
  if (typeof dirty !== 'string') return '';
  if (typeof window === 'undefined') {
    return dirty;
  }
  const clean = DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS: ALLOWED_HTML_TAGS,
    ALLOWED_ATTR: ALLOWED_HTML_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'svg', 'math'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'style'],
  });
  return clean;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel/Sheets)
 * and applies RFC-4180 quoting.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
