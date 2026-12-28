'use client';

import React from 'react';
import {
  LayoutGrid,
  Video,
  Film,
  BarChart2,
  FileText,
  Radio,
} from 'lucide-react';
import type { ProfilePostCategory } from '@social/types';

interface ProfileContentTabsProps {
  activeCategory: ProfilePostCategory;
  onCategoryChange: (category: ProfilePostCategory) => void;
}

const CATEGORIES: Array<{
  value: ProfilePostCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'ALL', label: 'All', icon: LayoutGrid },
  { value: 'VIDEO', label: 'Video', icon: Video },
  { value: 'REEL', label: 'Reels', icon: Film },
  { value: 'POLL', label: 'Polls', icon: BarChart2 },
  { value: 'TEXT_POST', label: 'Text Posts', icon: FileText },
  { value: 'LIVE', label: 'Live', icon: Radio },
];

export function ProfileContentTabs({
  activeCategory,
  onCategoryChange,
}: ProfileContentTabsProps) {
  return (
    <div
      role="tablist"
      aria-label="Content categories"
      className="w-full px-4 sm:px-5 mt-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
    >
      {CATEGORIES.map(({ value, label, icon: Icon }) => {
        const isSelected = activeCategory === value;
        return (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={isSelected}
            data-testid={`profile-category-tab-${value}`}
            onClick={() => onCategoryChange(value)}
            className={`inline-flex items-center gap-1.5 shrink-0 px-3 py-1.5 rounded-full text-xs transition-all active:scale-95 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 ${
              isSelected
                ? 'bg-slate-900 text-white font-semibold shadow-xs'
                : 'bg-slate-100/90 hover:bg-slate-200/80 text-slate-600 font-medium'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-nowrap">{label}</span>
          </button>
        );
      })}
    </div>
  );
}
