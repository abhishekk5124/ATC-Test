import { useState, useEffect } from 'react';
import { GraduationCap } from 'lucide-react';
import { getSafeImageUrl } from '../utils/sanitize';

interface InstituteLogoProps {
  logoUrl?: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function InstituteLogo({ logoUrl, name = 'Institute', size = 'md' }: InstituteLogoProps) {
  const safeUrl = getSafeImageUrl(logoUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeUrl]);

  const sizeClass =
    size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-16 h-16' : 'w-10 h-10';
  const iconClass =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-8 h-8' : 'w-5 h-5';

  if (safeUrl && !failed) {
    return (
      <img
        src={safeUrl}
        alt={`${name} logo`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-lg object-contain bg-white border border-slate-200 p-0.5 shrink-0`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-lg bg-[#1E3A5F] text-white flex items-center justify-center shrink-0`}
    >
      <GraduationCap className={iconClass} />
    </div>
  );
}
