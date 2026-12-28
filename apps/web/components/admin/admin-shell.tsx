'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Users,
  FileText,
  Clock,
  Flag,
  BadgeCheck,
  Radio,
  Sparkles,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/providers/auth-provider';
import { UserAvatar } from '@/components/ui/user-avatar';
import { PageLoader } from '@/components/ui/loader';
import { NavigationOverlay } from '@/providers/navigation-provider';

const NAV_ITEMS = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard, exact: true },
  { href: '/admin/users', label: 'Users', icon: Users, exact: false },
  { href: '/admin/posts', label: 'Posts', icon: FileText, exact: false },
  { href: '/admin/stories', label: 'Stories', icon: Clock, exact: false },
  { href: '/admin/reports', label: 'Reports', icon: Flag, exact: false },
  { href: '/admin/verifications', label: 'Verifications', icon: BadgeCheck, exact: false },
  { href: '/admin/live', label: 'Live Streams', icon: Radio, exact: false },
  { href: '/admin/recommendations', label: 'Recommendations', icon: Sparkles, exact: false },
] as const;

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { firebaseUser, isLoading: authLoading } = useAuth();

  const {
    data: meResponse,
    isLoading: meLoading,
    isFetched,
  } = useQuery({
    queryKey: ['admin', 'me'],
    queryFn: () => apiClient.users.getMe(),
    enabled: !authLoading && Boolean(firebaseUser),
    staleTime: 60_000,
    retry: 1,
  });

  const profile = meResponse?.success ? meResponse.data : null;
  const isAdmin = profile?.role === 'admin';

  useEffect(() => {
    if (authLoading) return;
    if (!firebaseUser) {
      router.replace('/login?redirect=/admin');
      return;
    }
    if (isFetched && !isAdmin) {
      router.replace('/');
    }
  }, [authLoading, firebaseUser, isFetched, isAdmin, router]);

  if (authLoading || (firebaseUser && meLoading) || !firebaseUser || !isAdmin) {
    return (
      <PageLoader
        label="Verifying administrator access..."
        spinnerTone="indigo"
        minHeightClassName="min-h-screen"
        className="bg-slate-50 text-slate-600"
      />
    );
  }

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.href : pathname.startsWith(item.href),
    ) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-slate-800">
          <div className="h-8 w-8 rounded-lg bg-indigo-500 flex items-center justify-center">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">SocialFeed</div>
            <div className="text-[11px] text-slate-400 leading-none">Admin Panel</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-3 space-y-2">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to App</span>
          </Link>
          <div className="flex items-center gap-2.5 rounded-lg bg-slate-800/70 px-3 py-2">
            <div className="h-8 w-8 rounded-full overflow-hidden bg-slate-700 shrink-0">
              <UserAvatar
                src={profile?.avatar}
                name={profile?.displayName || profile?.username || 'Admin'}
                alt={profile?.displayName || profile?.username || 'Admin'}
                size={32}
                fallbackClassName="bg-indigo-500/30 text-indigo-200 text-xs font-semibold"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-white">
                {profile?.displayName || profile?.username}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>Admin</span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <h1 className="text-lg font-semibold text-slate-900 truncate">
              {currentNav.label}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 border border-indigo-100">
              <ShieldCheck className="h-3.5 w-3.5" />
              @{profile?.username}
            </span>
            <Link
              href="/"
              className="md:hidden inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              App
            </Link>
          </div>
        </header>

        {/* Compact horizontal nav for narrow screens */}
        <div className="md:hidden border-b border-slate-200 bg-white overflow-x-auto">
          <nav className="flex items-center gap-1 px-4 py-2 min-w-max">
            {NAV_ITEMS.map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="relative flex-1 flex flex-col min-w-0">
          <main className="flex-1 p-6 max-w-[1400px] w-full mx-auto">{children}</main>
          <NavigationOverlay
            label="Loading page..."
            spinnerTone="indigo"
            className="bg-slate-50"
          />
        </div>
      </div>
    </div>
  );
}
