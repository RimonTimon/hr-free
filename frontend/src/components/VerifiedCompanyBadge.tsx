import React from 'react';
import { BadgeCheck } from 'lucide-react';

interface VerifiedCompanyBadgeProps {
  size?: 'sm' | 'md';
  showLabel?: boolean;
  className?: string;
}

export const VerifiedCompanyBadge: React.FC<VerifiedCompanyBadgeProps> = ({
  size = 'sm',
  showLabel = true,
  className = '',
}) => {
  const iconCls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const textCls = size === 'md' ? 'text-xs' : 'text-xs';

  if (!showLabel) {
    return (
      <span
        className={`inline-flex items-center justify-center text-emerald-700 ${className}`}
        title="Verified Company — reviewed and approved by HireMe"
        aria-label="Verified Company"
      >
        <BadgeCheck className={iconCls} strokeWidth={2.25} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 whitespace-nowrap ${textCls} ${className}`}
      title="Verified Company — reviewed and approved by HireMe"
      aria-label="Verified Company"
    >
      <BadgeCheck className={`${iconCls} shrink-0 text-emerald-700`} strokeWidth={2.25} />
      <span>Verified</span>
    </span>
  );
};
