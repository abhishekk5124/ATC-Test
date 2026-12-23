import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { InstituteLogo } from './InstituteLogo';
import { isSafeHttpUrl } from '../utils/sanitize';
import type { InstituteProfile } from '../utils/examSchema';

interface AdminOnboardingProps {
  initialProfile?: InstituteProfile | null;
  adminEmail?: string;
  onSave: (name: string, logoUrl: string) => Promise<void>;
  onCancel?: () => void;
  title?: string;
  submitLabel?: string;
}

export function AdminOnboarding({
  initialProfile,
  adminEmail,
  onSave,
  onCancel,
  title = 'Set up your institute',
  submitLabel = 'Save & Open Dashboard',
}: AdminOnboardingProps) {
  const [name, setName] = useState(initialProfile?.name || '');
  const [logoUrl, setLogoUrl] = useState(initialProfile?.logoUrl || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanLogo = logoUrl.trim();
    if (cleanName.length < 2) {
      setError('Please enter your institute name (at least 2 characters).');
      return;
    }
    if (cleanLogo && !isSafeHttpUrl(cleanLogo)) {
      setError('Logo address must be a valid http:// or https:// PNG/image URL.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(cleanName, cleanLogo);
    } catch {
      setError('Could not save institute details. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FB] flex items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-7 sm:p-10">
        <div className="flex items-center gap-4 mb-6">
          <InstituteLogo logoUrl={logoUrl} name={name || 'Institute'} size="lg" />
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-slate-900">{title}</h1>
            {adminEmail && <p className="text-xs text-slate-500 truncate mt-0.5">{adminEmail}</p>}
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed mb-6">
          Your institute name and logo appear on the student portal, waiting room, active exam
          header, and printed scorecards.
        </p>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="institute-name" className="block text-sm font-medium text-slate-800 mb-1.5">
              Institute Name <span className="text-[#B91C1C]">*</span>
            </label>
            <input
              id="institute-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Horizon Science Academy"
              autoFocus
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
            />
          </div>

          <div>
            <label htmlFor="institute-logo-url" className="block text-sm font-medium text-slate-800 mb-1.5">
              Logo PNG Address <span className="text-slate-400 font-normal">(optional URL)</span>
            </label>
            <input
              id="institute-logo-url"
              type="url"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://example.com/logo.png"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#1E3A5F] focus:ring-2 focus:ring-[#1E3A5F]/15 outline-none"
            />
            <p className="text-xs text-slate-500 mt-1.5">
              Paste a direct HTTPS link to your PNG logo. A crisp academic crest is used if left empty.
            </p>
          </div>

          {error && (
            <p role="alert" className="text-sm text-[#B91C1C]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving…' : submitLabel}
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
