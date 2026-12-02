import React from 'react';
import { AlertCircle, CheckCircle2, Inbox, X } from 'lucide-react';

interface FeedbackBannerProps {
  variant: 'success' | 'error' | 'warning';
  message: string;
  onClose?: () => void;
  actionLabel?: string;
  onAction?: () => void;
}

export const FeedbackBanner: React.FC<FeedbackBannerProps> = ({
  variant,
  message,
  onClose,
  actionLabel,
  onAction,
}) => {
  const isError = variant === 'error';
  const isWarning = variant === 'warning';

  const containerStyle = isError
    ? 'border-red-200 bg-red-50 text-red-900'
    : isWarning
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : 'border-emerald-200 bg-emerald-50 text-emerald-900';

  const closeBtnStyle = isError
    ? 'text-red-700 hover:bg-red-100'
    : isWarning
      ? 'text-amber-700 hover:bg-amber-100'
      : 'text-emerald-700 hover:bg-emerald-100';

  return (
    <div
      role={isError || isWarning ? 'alert' : 'status'}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${containerStyle}`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {isError ? (
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
        ) : isWarning ? (
          <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
        ) : (
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
        )}
        <span className="sm:whitespace-normal">{message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex min-h-[30px] items-center rounded-lg border border-current/25 bg-white/80 px-2.5 py-1 text-[11px] font-semibold hover:bg-white cursor-pointer"
          >
            {actionLabel}
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemberitahuan"
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg cursor-pointer ${closeBtnStyle}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
        {icon || <Inbox className="h-5 w-5" />}
      </div>
      <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex min-h-[38px] items-center rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
};

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => {
  return (
    <div className="space-y-3 p-5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 w-full animate-pulse rounded-lg bg-slate-100"
        />
      ))}
    </div>
  );
};
