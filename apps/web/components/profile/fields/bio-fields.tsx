'use client';

import React, { useRef, useMemo } from 'react';
import { countGraphemes, parseBioTokens } from '@/lib/onboarding';

const QUICK_EMOJIS = ['🏛️', '✨', '📐', '🌿', '📸', '☕', '📍', '🎨'] as const;

interface BioFieldsProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  disabled?: boolean;
}

export function BioFields({
  value,
  onChange,
  onBlur,
  error,
  disabled = false,
}: BioFieldsProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const graphemeCount = useMemo(() => countGraphemes(value), [value]);
  const tokens = useMemo(() => parseBioTokens(value), [value]);
  const allTokens = useMemo(
    () => [...tokens.mentions, ...tokens.hashtags],
    [tokens.mentions, tokens.hashtags],
  );

  const isOverLimit = graphemeCount > 150;

  const insertEmojiAtCaret = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${emoji}`);
      return;
    }

    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const nextValue = `${value.slice(0, start)}${emoji}${value.slice(end)}`;
    onChange(nextValue);

    requestAnimationFrame(() => {
      if (!textareaRef.current) return;
      const nextCaret = start + emoji.length;
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(nextCaret, nextCaret);
    });
  };

  return (
    <div className="w-full space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="onboarding-bio"
            className="text-xs font-semibold text-[#475569]"
          >
            Bio
          </label>
          <span
            aria-live="polite"
            className={`text-[11px] font-medium ${
              isOverLimit ? 'text-[#DC2626] font-bold' : 'text-[#2563EB]'
            }`}
          >
            {graphemeCount} / 150
          </span>
        </div>

        <textarea
          id="onboarding-bio"
          ref={textareaRef}
          name="bio"
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          disabled={disabled}
          placeholder="Spatial architect & minimalist designer in San Francisco. Documenting forms & light with @studio_north #Architecture #Minimal"
          aria-invalid={Boolean(error || isOverLimit)}
          aria-describedby={error ? 'onboarding-bio-error' : undefined}
          className={`w-full min-h-[84px] px-[14px] py-[11px] rounded-[12px] border text-[13px] font-medium text-[#0F172A] bg-white placeholder:text-[#8A94A6] resize-none transition-colors focus:outline-none focus:ring-2 ${
            error || isOverLimit
              ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
              : 'border-[#2563EB] focus:border-[#2563EB] focus:ring-[#2563EB]/15'
          } disabled:opacity-50 disabled:bg-slate-50`}
        />

        {(error || isOverLimit) && (
          <p id="onboarding-bio-error" className="text-xs font-medium text-[#DC2626]" role="alert">
            {error || 'Bio cannot exceed 150 characters'}
          </p>
        )}
      </div>

      {/* Parsed @mentions and #hashtags chips (render-time only) */}
      {allTokens.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Detected mentions and hashtags">
          {allTokens.map((token) => (
            <span
              key={token}
              className="bg-[#EFF6FF] text-[#2563EB] text-[11px] font-semibold px-[10px] py-[5px] rounded-full"
            >
              {token}
            </span>
          ))}
        </div>
      )}

      {/* Quick emoji picker */}
      <div className="w-full bg-[#F1F3F7] rounded-[12px] px-3 py-2.5 space-y-1.5">
        <p className="text-[11px] font-semibold text-[#8A94A6]">
          Quick emoji picker
        </p>
        <div className="flex items-center justify-between gap-1 flex-wrap">
          {QUICK_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={disabled}
              onClick={() => insertEmojiAtCaret(emoji)}
              aria-label={`Insert ${emoji} emoji`}
              className="min-w-[38px] min-h-[44px] flex items-center justify-center rounded-lg hover:bg-white/80 active:scale-90 text-[18px] transition disabled:opacity-50"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
