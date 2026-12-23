'use client';

import React from 'react';
import { ProfileCompletenessDto } from '@social/types';

export type PresenceSectionId =
  | 'branding'
  | 'calendar'
  | 'analytics'
  | 'security'
  | 'integrations';

interface CompletenessAction {
  id: PresenceSectionId;
  label: string;
}

const DEFAULT_ACTIONS: CompletenessAction[] = [
  { id: 'branding', label: '+ Branding' },
  { id: 'analytics', label: '+ Analytics' },
  { id: 'security', label: '+ 2FA' },
  { id: 'integrations', label: '+ Integrations' },
];

const MISSING_FIELD_LABELS: Record<string, string> = {
  avatar: '+ Add photo',
  cover: '+ Add cover',
  bio: '+ Write bio',
  links: '+ Add link',
  location: '+ Add location',
  businessDetails: '+ Business info',
};

interface ProfileCompletenessCardProps {
  percentage?: number;
  completeness?: ProfileCompletenessDto | null;
  completedIds?: PresenceSectionId[];
  onActionClick?: (sectionId: PresenceSectionId) => void;
  onEditProfileNudge?: () => void;
}

export function ProfileCompletenessCard({
  percentage,
  completeness,
  completedIds = [],
  onActionClick,
  onEditProfileNudge,
}: ProfileCompletenessCardProps) {
  const effectivePercent =
    completeness?.percentage ?? percentage ?? 80;

  const missingFieldActions = (completeness?.missing || [])
    .map((key) => ({ key, label: MISSING_FIELD_LABELS[key] || `+ ${key}` }));

  const remainingPresenceActions = DEFAULT_ACTIONS.filter(
    (action) => !completedIds.includes(action.id),
  );

  return (
    <div className="w-full px-4 sm:px-5 lg:px-0 mt-3.5 lg:mt-0 flex justify-center">
      <div className="w-full max-w-full md:max-w-2xl lg:max-w-none bg-[#eff6ff] border border-blue-600/20 rounded-[14px] px-3.5 py-3 flex flex-col gap-2">
        <div className="flex items-center justify-between w-full text-xs font-bold leading-normal">
          <span className="text-slate-900">Profile completeness</span>
          <span className="text-blue-600">{effectivePercent}% complete</span>
        </div>

        <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden">
          <div
            className="h-full bg-blue-600 rounded-full transition-all duration-300 motion-reduce:transition-none"
            style={{ width: `${effectivePercent}%` }}
          />
        </div>

        {missingFieldActions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {missingFieldActions.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={onEditProfileNudge}
                className="bg-white hover:bg-blue-50 active:scale-95 rounded-full px-[9px] py-[4px] text-[10px] font-semibold text-blue-600 transition-all cursor-pointer shadow-2xs"
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : remainingPresenceActions.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {remainingPresenceActions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => onActionClick?.(action.id)}
                className="bg-white hover:bg-blue-50 active:scale-95 rounded-full px-[9px] py-[4px] text-[10px] font-semibold text-blue-600 transition-all cursor-pointer shadow-2xs"
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
