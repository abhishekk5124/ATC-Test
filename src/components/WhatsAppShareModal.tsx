import { useMemo, useState } from 'react';
import { Check, Copy, Download, MessageCircle, Share2, X } from 'lucide-react';
import {
  buildWhatsAppUrl,
  canSharePdfFiles,
  sharePdfNative,
  triggerBlobDownload,
} from '../utils/pdfExport';

interface WhatsAppShareModalProps {
  title: string;
  message: string;
  buildPdf: () => { blob: Blob; filename: string; file: File };
  onClose: () => void;
}

export function WhatsAppShareModal({
  title,
  message,
  buildPdf,
  onClose,
}: WhatsAppShareModalProps) {
  const [phone, setPhone] = useState('');
  const [copied, setCopied] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  const waUrl = useMemo(() => buildWhatsAppUrl(message, phone), [message, phone]);
  const [pdfPayload] = useState(() => buildPdf());
  const supportsFileShare = useMemo(() => canSharePdfFiles(pdfPayload.file), [pdfPayload.file]);

  const handleDownload = () => {
    triggerBlobDownload(pdfPayload.blob, pdfPayload.filename);
    setStatusNote(`Downloaded ${pdfPayload.filename}. Attach it directly in your WhatsApp chat.`);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setStatusNote('Score summary copied to clipboard.');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setStatusNote('Select and copy the message text below.');
    }
  };

  const handleNativeShare = async () => {
    const result = await sharePdfNative(pdfPayload.file, title, message);
    if (result === 'shared') {
      setStatusNote('PDF shared successfully.');
    } else if (result === 'unsupported') {
      triggerBlobDownload(pdfPayload.blob, pdfPayload.filename);
      setStatusNote('Direct PDF attachment is unavailable in this browser. The PDF has been downloaded so you can attach it in WhatsApp.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-share-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <MessageCircle className="w-5 h-5 text-[#15803D]" aria-hidden="true" />
            <h2 id="wa-share-title" className="font-display text-lg font-semibold text-slate-900">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label htmlFor="wa-phone-input" className="block text-xs font-medium text-slate-700 mb-1">
              Recipient WhatsApp Number <span className="text-slate-400 font-normal">(optional, with country code)</span>
            </label>
            <input
              id="wa-phone-input"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g., 919876543210"
              className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] outline-none"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-1">Message Preview</p>
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3.5 max-h-44 overflow-y-auto">
              {message}
            </pre>
          </div>

          {statusNote && (
            <p role="status" className="text-xs text-[#15803D] bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {statusNote}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {supportsFileShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors"
              >
                <Share2 className="w-4 h-4" aria-hidden="true" />
                Share PDF to WhatsApp
              </button>
            )}

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDownload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" aria-hidden="true" />
              Send via WhatsApp
            </a>

            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download PDF
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? 'Copied!' : 'Copy Summary Message'}
          </button>
        </div>
      </div>
    </div>
  );
}
