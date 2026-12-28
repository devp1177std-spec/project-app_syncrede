'use client';

import React from 'react';
import Link, { useLinkStatus } from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Home, Plus, Search, User, LogIn } from 'lucide-react';
import { useNavigation } from '@/providers/navigation-provider';
import { useAuth } from '@/providers/auth-provider';

export function ReelsNavIcon({
  className = 'w-5 h-5',
  isActive = false,
}: {
  className?: string;
  isActive?: boolean;
}) {
  if (isActive) {
    return (
      <svg
        className={className}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" />
        <path d="M3 8.5h18" stroke="#0B0D12" strokeWidth="1.8" />
        <path d="M9.5 3.5l-2 5M15.5 3.5l-2 5" stroke="#0B0D12" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M10.2 12.2l5 2.8-5 2.8v-5.6z" fill="#0B0D12" />
      </svg>
    );
  }

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M3 8.5h18" />
      <path d="M9.5 3.5l-2 5M15.5 3.5l-2 5" />
      <path d="M10.2 12.2l5 2.8-5 2.8v-5.6z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function SocialCommunityIcon({
  className = 'w-5 h-5',
  isActive = false,
}: {
  className?: string;
  isActive?: boolean;
}) {
  if (isActive) {
    return (
      <svg
        className={className}
        viewBox="0 0 24 24"
        fill="currentColor"
        stroke="none"
      >
        <circle cx="12" cy="7" r="4" />
        <path d="M12 13c-4.418 0-8 2.239-8 5v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2c0-2.761-3.582-5-8-5z" />
      </svg>
    );
  }
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="7" r="4" />
      <path d="M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
    </svg>
  );
}

interface TabItemContentProps {
  label: string;
  isMatched: boolean;
  isDarkBar?: boolean;
  icon: React.ComponentType<{ className?: string; isActive?: boolean }>;
}

function TabItemContent({
  label,
  isMatched,
  isDarkBar = false,
  icon: Icon,
}: TabItemContentProps) {
  const { pending } = useLinkStatus();
  const isActive = pending || isMatched;

  return (
    <span
      className={`flex flex-col items-center justify-center w-full h-full py-1 text-[10px] font-medium transition-colors ${
        isActive
          ? isDarkBar
            ? 'text-white font-semibold'
            : 'text-blue-600 font-semibold'
          : isDarkBar
            ? 'text-slate-400 hover:text-slate-200'
            : 'text-slate-400 hover:text-slate-600'
      }`}
    >
      <Icon
        className={`w-5 h-5 mb-0.5 ${isActive ? 'stroke-[2.2]' : 'stroke-[1.8]'}`}
        {...(label === 'social' || label === 'reels' ? { isActive } : {})}
      />
      <span>{label}</span>
    </span>
  );
}

function CenterCreateButton({ isMatched }: { isMatched: boolean }) {
  const { pending } = useLinkStatus();
  const isActive = pending || isMatched;

  return (
    <span
      className={`w-10 h-10 rounded-[14px] bg-blue-600 hover:bg-blue-700 active:scale-95 text-white flex items-center justify-center shadow-md shadow-blue-500/25 transition-all ${
        isActive ? 'ring-2 ring-blue-300 ring-offset-1' : ''
      }`}
    >
      <Plus className="w-5 h-5 stroke-[2.5]" />
    </span>
  );
}

const MOBILE_TABS = [
  { label: 'home', href: '/', icon: Home, match: (path: string) => path === '/' },
  { label: 'reels', href: '/reels', icon: ReelsNavIcon, match: (path: string) => path === '/reels' || path.startsWith('/reels/') },
  { label: 'search', href: '/search', icon: Search, match: (path: string) => path.startsWith('/search') },
  { label: '', href: '/create', icon: Plus, isCenter: true, match: (path: string) => path.startsWith('/create') },
  { label: 'social', href: '/social', icon: SocialCommunityIcon, match: (path: string) => path.startsWith('/social') },
  { label: 'profile', href: '/profile', icon: User, match: (path: string) => path === '/profile' || path.startsWith('/profile/') },
];

export function BottomTabBar() {
  const pathname = usePathname();
  const { pendingPath, startNavigation } = useNavigation();

  const activePathname = (pendingPath ? pendingPath.split('?')[0] : null) ?? pathname;
  const isReelsRoute = activePathname === '/reels' || activePathname.startsWith('/reels/');

  return (
    <nav
      aria-label="Mobile navigation"
      className={`md:hidden w-full min-h-[56px] pb-safe backdrop-blur-md border-t px-1 xs:px-3 flex items-center justify-between shrink-0 sticky bottom-0 z-40 select-none transition-colors ${
        isReelsRoute
          ? 'bg-slate-950/95 border-white/10'
          : 'bg-white/95 border-slate-100'
      }`}
    >
      {MOBILE_TABS.map((tab) => {
        const isMatched = tab.match ? tab.match(activePathname) : false;

        if (tab.isCenter) {
          return (
            <div key="center-plus" className="flex items-center justify-center flex-1 h-14">
              <Link
                href={tab.href}
                onNavigate={() => startNavigation(tab.href)}
                aria-label="Create new post"
                aria-current={isMatched ? 'page' : undefined}
              >
                <CenterCreateButton isMatched={isMatched} />
              </Link>
            </div>
          );
        }

        return (
          <Link
            key={tab.label}
            href={tab.href}
            onNavigate={() => startNavigation(tab.href)}
            className="flex flex-col items-center justify-center flex-1 h-14"
            aria-current={isMatched ? 'page' : undefined}
          >
            <TabItemContent
              label={tab.label}
              isMatched={isMatched}
              isDarkBar={isReelsRoute}
              icon={tab.icon}
            />
          </Link>
        );
      })}
    </nav>
  );
}

const SIDEBAR_ITEMS = [
  { label: 'Home', href: '/', icon: Home, match: (path: string) => path === '/' },
  { label: 'Reels', href: '/reels', icon: ReelsNavIcon, match: (path: string) => path === '/reels' || path.startsWith('/reels/') },
  { label: 'Social', href: '/social', icon: SocialCommunityIcon, match: (path: string) => path.startsWith('/social') },
  { label: 'Search', href: '/search', icon: Search, match: (path: string) => path.startsWith('/search') },
  { label: 'Profile', href: '/profile', icon: User, match: (path: string) => path === '/profile' || path.startsWith('/profile/') },
];

/**
 * Responsive vertical navigation rail (768px–1023px) and expanded sidebar (1024px+).
 */
export function SideNav() {
  const pathname = usePathname();
  const { pendingPath, startNavigation } = useNavigation();
  const { user, isLoading } = useAuth();

  const activePathname = (pendingPath ? pendingPath.split('?')[0] : null) ?? pathname;

  return (
    <aside
      aria-label="Primary navigation"
      className="hidden md:flex flex-col justify-between w-[76px] lg:w-60 xl:w-64 shrink-0 sticky top-0 h-[100dvh] bg-white border-r border-slate-100 py-5 px-3 lg:px-4 select-none z-30"
    >
      <div className="space-y-6">
        {/* Brand Link */}
        <Link
          href="/"
          onNavigate={() => startNavigation('/')}
          className="flex items-center justify-center lg:justify-start gap-2.5 px-1 lg:px-2 py-1 rounded-xl hover:bg-slate-50 transition-colors"
        >
          <div className="w-9 h-9 rounded-full border border-slate-200/80 bg-white flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
            <Image
              src="/images/logo.png"
              alt="SocialFeed"
              width={32}
              height={32}
              sizes="32px"
              className="w-8 h-8 object-contain"
            />
          </div>
          <span className="hidden lg:inline text-lg font-bold text-blue-600 tracking-tight">
            SocialFeed
          </span>
        </Link>

        {/* Nav Links */}
        <nav className="flex flex-col gap-1.5">
          {SIDEBAR_ITEMS.map((item) => {
            const isActive = item.match(activePathname);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onNavigate={() => startNavigation(item.href)}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                className={`h-11 px-3 rounded-xl flex items-center justify-center lg:justify-start gap-3 text-sm transition-colors ${
                  isActive
                    ? 'bg-blue-50 text-blue-600 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 font-medium'
                }`}
              >
                <Icon
                  className={`w-5 h-5 shrink-0 ${isActive ? 'stroke-[2.2]' : 'stroke-[1.8]'}`}
                  {...(item.label === 'Social' || item.label === 'Reels' ? { isActive } : {})}
                />
                <span className="hidden lg:inline truncate">{item.label}</span>
              </Link>
            );
          })}

          {/* Primary Create Story CTA */}
          <Link
            href="/create"
            onNavigate={() => startNavigation('/create')}
            title="Create Story"
            className={`mt-2 h-11 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white flex items-center justify-center lg:justify-start gap-2.5 text-sm font-semibold shadow-md shadow-blue-500/20 transition-all ${
              activePathname.startsWith('/create') ? 'ring-2 ring-blue-300 ring-offset-1' : ''
            }`}
          >
            <Plus className="w-5 h-5 stroke-[2.5] shrink-0" />
            <span className="hidden lg:inline truncate">Create Story</span>
          </Link>
        </nav>
      </div>

      {/* Bottom User / Login Card */}
      <div className="pt-4 border-t border-slate-100">
        {isLoading ? (
          <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
        ) : user ? (
          <Link
            href="/profile"
            onNavigate={() => startNavigation('/profile')}
            className="flex items-center justify-center lg:justify-start gap-2.5 p-2 rounded-xl hover:bg-slate-50 transition-colors"
            title={user.name || user.username || 'Profile'}
          >
            <div className="w-9 h-9 rounded-full ring-2 ring-blue-500 overflow-hidden shrink-0 flex items-center justify-center bg-slate-100">
              {user.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  alt={user.name || user.username || 'Profile'}
                  width={36}
                  height={36}
                  sizes="36px"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-blue-600 uppercase">
                  {(user.name || user.username || 'U').charAt(0)}
                </span>
              )}
            </div>
            <div className="hidden lg:flex flex-col min-w-0">
              <span className="text-xs font-bold text-slate-900 truncate">
                {user.name || user.username || 'Your Profile'}
              </span>
              {user.username && (
                <span className="text-[11px] text-slate-400 truncate">
                  @{user.username}
                </span>
              )}
            </div>
          </Link>
        ) : (
          <Link
            href="/login"
            onNavigate={() => startNavigation('/login')}
            className="h-11 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white flex items-center justify-center lg:justify-start gap-2.5 text-xs font-semibold transition-colors"
            title="Log In"
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span className="hidden lg:inline truncate">Sign In</span>
          </Link>
        )}
      </div>
    </aside>
  );
}
