'use client';

import React from 'react';
import {
  ChevronRight,
  Palette,
  Calendar,
  BarChart3,
  ShieldCheck,
  Link2,
  X,
  CheckCircle2,
} from 'lucide-react';
import { PresenceSectionId } from './profile-completeness-card';

interface PresenceItem {
  id: PresenceSectionId;
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  icon: React.ComponentType<{ className?: string }>;
}

interface ProfilePresenceManagementProps {
  postCount: number;
  activeSection: PresenceSectionId | null;
  completedIds?: PresenceSectionId[];
  onSelectSection: (section: PresenceSectionId | null) => void;
  onMarkComplete?: (section: PresenceSectionId) => void;
}

export function ProfilePresenceManagement({
  postCount,
  activeSection,
  completedIds = [],
  onSelectSection,
  onMarkComplete,
}: ProfilePresenceManagementProps) {
  const items: PresenceItem[] = [
    {
      id: 'branding',
      title: 'Branding & Link-in-Bio',
      subtitle: 'Theme, Highlights, Brand Kit',
      description:
        'Customize your profile theme, pinned story highlights, and brand kit colors.',
      highlights: ['Blue Gradient Cover active', 'Brand Kit synced', 'Link-in-Bio ready'],
      icon: Palette,
    },
    {
      id: 'calendar',
      title: 'Content & Calendar',
      subtitle: `${postCount} posts · 4 scheduled`,
      description:
        'Manage published posts, drafts, and your upcoming publishing schedule.',
      highlights: [`${postCount} published posts`, '4 scheduled this week', 'Best time: 6:00 PM'],
      icon: Calendar,
    },
    {
      id: 'analytics',
      title: 'Analytics & Insights',
      subtitle: '+18% reach this week',
      description:
        'Track audience growth, post impressions, and engagement trends.',
      highlights: ['+18% reach this week', '4.6% avg engagement', 'Top post: Architecture study'],
      icon: BarChart3,
    },
    {
      id: 'security',
      title: 'Privacy, Security & Settings',
      subtitle: '88/100 checkup · Notifications',
      description:
        'Review two-factor authentication, active sessions, and notification preferences.',
      highlights: ['Security score: 88/100', 'Push notifications enabled', 'Enable 2FA for 100%'],
      icon: ShieldCheck,
    },
    {
      id: 'integrations',
      title: 'Cross-Platform Integrations',
      subtitle: '4 connected · 1 token alert',
      description:
        'Connect external social accounts and refresh expiring OAuth tokens.',
      highlights: ['4 platforms connected', '1 token needs refresh', 'Auto-crosspost active'],
      icon: Link2,
    },
  ];

  const selectedItem = items.find((item) => item.id === activeSection) ?? null;

  return (
    <>
      <div className="w-full px-5 mt-4 pb-6 flex justify-center">
        <div className="w-full max-w-[342px] flex flex-col">
          <h2 className="text-[13px] font-bold text-slate-900 mb-2">
            Presence &amp; Management
          </h2>

          <div className="flex flex-col">
            {items.map((item) => {
              const isCompleted = completedIds.includes(item.id);
              return (
                <React.Fragment key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelectSection(item.id)}
                    className="flex items-center justify-between py-2.5 w-full text-left group hover:bg-slate-50/80 rounded-lg px-1 -mx-1 transition-colors cursor-pointer"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13px] font-semibold text-slate-900 truncate">
                          {item.title}
                        </span>
                        {isCompleted && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        )}
                      </div>
                      <span className="text-[11px] font-medium text-[#8a94a6] truncate">
                        {item.subtitle}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#8a94a6] group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </button>
                  <div className="bg-slate-100 h-px w-full" />
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Detail Sheet */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="absolute inset-0"
            onClick={() => onSelectSection(null)}
          />
          <div className="relative w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl flex flex-col gap-3 z-10 border border-slate-100 animate-in slide-in-from-bottom-6 duration-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <selectedItem.icon className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedItem.title}
                  </h3>
                  <p className="text-[11px] text-[#8a94a6]">
                    {selectedItem.subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectSection(null)}
                aria-label="Close panel"
                className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 stroke-[2.2]" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              {selectedItem.description}
            </p>

            <div className="flex flex-col gap-1.5 bg-slate-50 rounded-2xl p-3 border border-slate-100">
              {selectedItem.highlights.map((highlight) => (
                <div
                  key={highlight}
                  className="flex items-center gap-2 text-xs font-medium text-slate-700"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                  <span>{highlight}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-2 pt-1">
              {selectedItem.id !== 'calendar' &&
                !completedIds.includes(selectedItem.id) &&
                onMarkComplete && (
                  <button
                    type="button"
                    onClick={() => {
                      onMarkComplete(selectedItem.id);
                      onSelectSection(null);
                    }}
                    className="flex-1 h-10 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Mark Step Complete
                  </button>
                )}
              <button
                type="button"
                onClick={() => onSelectSection(null)}
                className="flex-1 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
