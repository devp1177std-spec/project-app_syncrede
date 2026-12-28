'use client';

import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { ProfilePostSort } from '@social/types';

export type SortOrder = ProfilePostSort;

interface ProfileSortChipsProps {
  sort: SortOrder;
  onSortChange: (sort: SortOrder) => void;
  onOpenFilters?: () => void;
}

export function ProfileSortChips({
  sort,
  onSortChange,
  onOpenFilters,
}: ProfileSortChipsProps) {
  const options: { label: string; value: SortOrder }[] = [
    { label: 'Latest', value: 'latest' },
    { label: 'Popular', value: 'popular' },
    { label: 'Oldest', value: 'oldest' },
  ];

  return (
    <div className="w-full px-4 sm:px-5 mt-2.5 flex items-center justify-between gap-2">
      {/* Sort Pills */}
      <div
        role="group"
        aria-label="Sort posts"
        className="flex items-center gap-1.5 xs:gap-2 flex-wrap"
      >
        {options.map((opt) => {
          const isSelected = sort === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={isSelected}
              data-testid={`profile-sort-${opt.value}`}
              onClick={() => onSortChange(opt.value)}
              className={`text-xs px-3.5 py-1.5 rounded-full font-semibold transition-all active:scale-95 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 ${
                isSelected
                  ? 'bg-blue-600 text-white shadow-xs shadow-blue-500/20'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-500 font-medium'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Optional Filter Icon Button */}
      {onOpenFilters && (
        <button
          type="button"
          onClick={onOpenFilters}
          className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 active:scale-90 transition-colors"
          aria-label="Filter options"
        >
          <SlidersHorizontal className="w-4 h-4 stroke-[2]" />
        </button>
      )}
    </div>
  );
}
