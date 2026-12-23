import { useState, useEffect, useMemo } from 'react';
import { ImageOff } from 'lucide-react';
import type { ContentBlock } from '../utils/examSchema';
import { getSafeImageUrl, sanitizeHtml } from '../utils/sanitize';
import {
  parseMathSegments,
  renderLatexSafe,
  renderMathInSanitizedHtml,
  unwrapMathExpression,
} from '../utils/mathRenderer';

interface ContentRendererProps {
  block: ContentBlock;
  className?: string;
  imageMaxHeight?: string;
}

export function ContentRenderer({
  block,
  className = '',
  imageMaxHeight = 'max-h-[420px]',
}: ContentRendererProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const safeImgUrl = block?.content_type === 'img_src' ? getSafeImageUrl(block.content) : '';
  const isMathBlock =
    block?.content_type === 'jmath' ||
    block?.content_type === 'latex' ||
    block?.content_type === 'math';

  const renderedHtml = useMemo(() => {
    if (!block?.content) return '';
    if (block.content_type === 'html') {
      const clean = sanitizeHtml(block.content);
      return renderMathInSanitizedHtml(clean);
    }
    if (isMathBlock) {
      const { expr, display } = unwrapMathExpression(block.content);
      return renderLatexSafe(expr, display);
    }
    return '';
  }, [block?.content_type, block?.content, isMathBlock]);

  const textSegments = useMemo(() => {
    if (!block?.content || block.content_type !== 'text') return [];
    return parseMathSegments(block.content);
  }, [block?.content_type, block?.content]);

  useEffect(() => {
    setImgFailed(false);
  }, [safeImgUrl]);

  if (!block || !block.content) {
    return null;
  }

  if (block.content_type === 'img_src') {
    if (!safeImgUrl || imgFailed) {
      return (
        <div
          className={`flex items-center gap-3 px-4 py-6 rounded-lg border border-slate-200 bg-slate-50 text-slate-600 text-sm ${className}`}
        >
          <ImageOff className="w-5 h-5 shrink-0 text-slate-400" aria-hidden="true" />
          <span>Diagram image could not be loaded. Check the image URL.</span>
        </div>
      );
    }
    return (
      <div className={`my-2 ${className}`}>
        <img
          src={safeImgUrl}
          alt="Question or option illustration"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${imageMaxHeight} max-w-full h-auto rounded-lg border border-slate-200 bg-white object-contain`}
        />
      </div>
    );
  }

  if (block.content_type === 'html') {
    return (
      <div
        className={`exam-rich-content leading-relaxed overflow-x-auto ${className}`}
        // Sanitized via DOMPurify before KaTeX (trust: false) hydrates math delimiters
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  if (isMathBlock) {
    return (
      <div
        className={`exam-math-block overflow-x-auto py-1 leading-relaxed ${className}`}
        // Rendered by KaTeX with trust: false and throwOnError: false
        dangerouslySetInnerHTML={{ __html: renderedHtml }}
      />
    );
  }

  // Plain text with automatic inline ($...$, \(...\)) and display ($$...$$, \[...\]) KaTeX/jMath support
  const hasMath = textSegments.some((seg) => seg.kind !== 'text');
  if (!hasMath) {
    return <div className={`whitespace-pre-wrap leading-relaxed ${className}`}>{block.content}</div>;
  }

  return (
    <div className={`whitespace-pre-wrap leading-relaxed overflow-x-auto ${className}`}>
      {textSegments.map((seg, idx) => {
        if (seg.kind === 'text') {
          return <span key={idx}>{seg.value}</span>;
        }
        const html = renderLatexSafe(seg.value, seg.kind === 'display');
        return (
          <span
            key={idx}
            className={seg.kind === 'display' ? 'block my-2 overflow-x-auto' : 'inline-block align-middle mx-0.5'}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </div>
  );
}
