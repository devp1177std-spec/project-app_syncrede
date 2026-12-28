'use client';

import React from 'react';
import { Check, Loader2 } from 'lucide-react';
import { UsernameCheckUiStatus } from '@/hooks/use-username-check';
import { UsernameCheckReason } from '@social/types';

interface DisplayNameFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  disabled?: boolean;
}

export function DisplayNameField({
  value,
  onChange,
  onBlur,
  error,
  disabled,
}: DisplayNameFieldProps) {
  return (
    <div className="w-full space-y-1.5">
      <label
        htmlFor="onboarding-display-name"
        className="block text-xs font-semibold text-[#475569]"
      >
        Display name
      </label>
      <input
        id="onboarding-display-name"
        name="name"
        type="text"
        maxLength={50}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={disabled}
        placeholder="Olivia Martinez"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? 'onboarding-display-name-error' : undefined}
        className={`w-full min-h-[44px] px-[14px] py-2.5 text-[13px] font-medium text-[#0F172A] rounded-[12px] border transition-colors placeholder:text-[#8A94A6] focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/15 ${
          error
            ? 'bg-white border-[#DC2626] focus:border-[#DC2626]'
            : 'bg-[#F1F3F7] border-[#E2E8F0] focus:border-[#2563EB]'
        } disabled:opacity-50`}
      />
      {error && (
        <p id="onboarding-display-name-error" className="text-xs font-medium text-[#DC2626]">
          {error}
        </p>
      )}
    </div>
  );
}

interface UsernameFieldProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  status: UsernameCheckUiStatus;
  reason?: UsernameCheckReason;
  suggestions: string[];
  normalizedUsername: string;
  error?: string;
  disabled?: boolean;
  onApplySuggestion: (suggestion: string) => void;
}

export function UsernameField({
  value,
  onChange,
  onBlur,
  status,
  reason,
  suggestions,
  normalizedUsername,
  error,
  disabled,
  onApplySuggestion,
}: UsernameFieldProps) {
  const showErrorBorder = Boolean(error) || status === 'taken' || status === 'invalid';
  const showAvailableBorder = !error && status === 'available';

  return (
    <div className="w-full space-y-2">
      <label
        htmlFor="onboarding-username"
        className="block text-xs font-semibold text-[#475569]"
      >
        Username <span className="text-[#DC2626]" aria-hidden="true">*</span>
      </label>

      <div
        className={`w-full min-h-[44px] px-[14px] rounded-[12px] border flex items-center justify-between gap-2 transition-colors ${
          showErrorBorder
            ? 'bg-white border-[#DC2626]'
            : showAvailableBorder
              ? 'bg-white border-[#10B981]'
              : status === 'checking'
                ? 'bg-white border-[#2563EB]'
                : 'bg-[#F1F3F7] border-[#E2E8F0] focus-within:bg-white focus-within:border-[#2563EB]'
        }`}
      >
        <div className="flex items-center flex-1 min-w-0">
          <span className="text-[13px] font-medium text-[#0F172A] select-none mr-0.5">@</span>
          <input
            id="onboarding-username"
            name="username"
            type="text"
            required
            aria-required="true"
            value={value.replace(/^@+/, '')}
            onChange={(e) => onChange(e.target.value.replace(/^@+/, ''))}
            onBlur={onBlur}
            disabled={disabled}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="oliviamartinez"
            aria-invalid={showErrorBorder}
            aria-describedby="onboarding-username-status"
            className="w-full min-h-[42px] bg-transparent text-[13px] font-medium text-[#0F172A] placeholder:text-[#8A94A6] focus:outline-none disabled:opacity-50"
          />
        </div>

        {/* Status pill */}
        <div className="shrink-0 flex items-center" aria-live="polite" id="onboarding-username-status">
          {status === 'checking' && (
            <span className="inline-flex items-center gap-1 bg-slate-100 text-[#475569] text-[11px] font-semibold px-2 py-0.5 rounded-full">
              <Loader2 className="w-3 h-3 animate-spin motion-reduce:animate-none" />
              Checking
            </span>
          )}
          {status === 'available' && !error && (
            <span className="inline-flex items-center gap-1 bg-[#ECFDF5] text-[#10B981] text-[11px] font-semibold px-2 py-0.5 rounded-full">
              <Check className="w-3 h-3 stroke-[3]" />
              Available
            </span>
          )}
          {status === 'taken' && (
            <span className="inline-flex items-center bg-[#FEF2F2] text-[#DC2626] text-[11px] font-semibold px-2 py-0.5 rounded-full">
              {reason === 'RESERVED' ? 'Reserved' : 'Taken'}
            </span>
          )}
        </div>
      </div>

      {/* Invalid format message */}
      {(error || status === 'invalid') && (
        <p className="text-xs font-medium text-[#DC2626]" role="alert">
          {error || 'Use 3–30 characters with letters, numbers, or underscores only.'}
        </p>
      )}

      {/* Taken red panel with tappable suggestion */}
      {status === 'taken' && (
        <div
          role="alert"
          aria-live="polite"
          className="w-full bg-[#FEF2F2] border border-[rgba(220,38,38,0.25)] rounded-[12px] px-3 py-1 flex items-center justify-between gap-2 flex-wrap"
        >
          <span className="text-xs font-semibold text-[#DC2626]">
            @{normalizedUsername}{' '}
            {reason === 'RESERVED' ? 'is reserved' : 'is already taken'}
          </span>
          {suggestions.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {suggestions.slice(0, 2).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => onApplySuggestion(sug)}
                  className="min-h-[44px] inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full"
                >
                  <span className="bg-white hover:bg-slate-50 active:scale-95 text-[#0F172A] text-[11px] font-semibold px-2.5 py-1 rounded-full border border-slate-200/80 shadow-2xs transition">
                    Try @{sug}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
