import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md';
  showCompanySubtitle?: boolean;
  centered?: boolean;
  appName?: string;
  companyName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showCompanySubtitle = false,
  centered = false,
  appName = 'KaryaNusa HRM',
  companyName = 'PT KaryaNusa Teknologi',
}) => {
  const iconBox = size === 'sm' ? 'h-9 w-9 rounded-xl' : 'h-11 w-11 rounded-2xl';
  const svgSize = size === 'sm' ? 'h-6 w-6' : 'h-7 w-7';

  const renderEmblem = () => (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      className={svgSize}
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Architectural vertical structural pillar */}
      <rect x="8" y="8" width="5.5" height="24" rx="2.75" fill="#FFFFFF" />
      {/* Forward ascending corporate chevron */}
      <path
        d="M17.5 20L27.5 9.5C28.6 8.35 30.5 9.15 30.5 10.75V11.2C30.5 11.75 30.28 12.28 29.88 12.66L22.2 20L29.95 27.38C30.33 27.75 30.55 28.26 30.55 28.8V29.25C30.55 30.85 28.65 31.65 27.55 30.5L17.5 20Z"
        fill="#DBEAFE"
      />
      {/* Precision executive accent node */}
      <rect x="26.5" y="17.25" width="5.5" height="5.5" rx="1.75" fill="#38BDF8" />
    </svg>
  );

  if (centered) {
    return (
      <div className="flex flex-col items-center text-center">
        <div
          className={`${iconBox} relative flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-800 to-blue-600 text-white shadow-md shadow-blue-900/20 ring-1 ring-white/15`}
          aria-hidden="true"
        >
          {renderEmblem()}
        </div>
        <span className="mt-2.5 block font-display text-lg font-bold tracking-tight text-slate-900">
          {appName}
        </span>
        {showCompanySubtitle && (
          <span className="mt-0.5 block text-xs font-medium text-slate-500">
            {companyName}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div
        className={`${iconBox} relative flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-800 to-blue-600 text-white shadow-sm shadow-blue-900/15 ring-1 ring-slate-900/10 shrink-0`}
        aria-hidden="true"
      >
        {renderEmblem()}
      </div>
      <div className="min-w-0">
        <span className="block font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          {appName}
        </span>
        {showCompanySubtitle && (
          <span className="block text-[11px] font-medium text-slate-500 whitespace-nowrap">
            {companyName}
          </span>
        )}
      </div>
    </div>
  );
};
