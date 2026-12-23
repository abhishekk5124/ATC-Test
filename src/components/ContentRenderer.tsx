import { useState, useEffect, useMemo } from 'react';
import { ImageOff } from 'lucide-react';
import type { ContentBlock } from '../utils/examSchema';
import { getSafeImageUrl, sanitizeHtml } from '../utils/sanitize';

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
  const sanitized = useMemo(() => {
    if (block?.content_type === 'html') {
      return sanitizeHtml(block.content || '');
    }
    return '';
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
        className={`exam-rich-content leading-relaxed ${className}`}
        // Sanitized through DOMPurify with strict tag/attribute allowlist
        dangerouslySetInnerHTML={{ __html: sanitized }}
      />
    );
  }

  return <div className={`whitespace-pre-wrap leading-relaxed ${className}`}>{block.content}</div>;
}
