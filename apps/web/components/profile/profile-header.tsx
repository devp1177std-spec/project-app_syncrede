'use client';

import React from 'react';
import Image from 'next/image';
import { ChevronLeft, MoreVertical, Check } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { UserProfileResponse } from '@social/types';

interface ProfileHeaderProps {
  profile: UserProfileResponse;
  onOpenMore: () => void;
}

function isImageUrl(value?: string | null): boolean {
  if (!value) return false;
  return (
    value.startsWith('http://') ||
    value.startsWith('https://') ||
    value.startsWith('/') ||
    value.startsWith('data:image/')
  );
}

export function ProfileHeader({
  profile,
  onOpenMore,
}: ProfileHeaderProps) {
  const router = useRouter();
  const hasCoverImage = isImageUrl(profile.cover);
  const coverGradient =
    !hasCoverImage && profile.cover?.startsWith('linear-gradient')
      ? profile.cover
      : undefined;

  const coverPosition = profile.coverFocal
    ? `${profile.coverFocal.x * 100}% ${profile.coverFocal.y * 100}%`
    : '50% 50%';

  const avatarPosition = profile.avatarCrop
    ? `${profile.avatarCrop.x * 100}% ${profile.avatarCrop.y * 100}%`
    : '50% 50%';

  return (
    <div className="w-full relative flex flex-col items-center">
      {/* Cover Banner (Image with focal point or decorative gradient) */}
      <div
        className="w-full h-44 xs:h-48 sm:h-52 md:h-60 lg:h-64 md:rounded-b-3xl bg-gradient-to-br from-cyan-400 via-blue-600 to-blue-700 relative overflow-hidden flex flex-col justify-between px-4 sm:px-6 pt-4 md:pt-5 pb-4"
        style={coverGradient ? { backgroundImage: coverGradient } : undefined}
      >
        {hasCoverImage && profile.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={profile.cover}
            alt={`${profile.displayName || profile.username} cover`}
            className="absolute inset-0 w-full h-full object-cover"
            style={{ objectPosition: coverPosition }}
          />
        ) : (
          <>
            <div className="absolute -top-12 -left-12 w-48 h-48 bg-white/15 rounded-full blur-2xl pointer-events-none" />
            <div className="absolute top-8 right-6 w-32 h-16 bg-cyan-300/25 rounded-full blur-xl pointer-events-none" />
            <div className="absolute -bottom-8 left-1/3 w-40 h-20 bg-blue-900/20 rounded-full blur-lg pointer-events-none" />
          </>
        )}

        {/* Top Navigation Row */}
        <div className="w-full flex items-center justify-between z-10">
          <button
            type="button"
            onClick={() => router.back()}
            className="w-9 h-9 rounded-full bg-black/25 hover:bg-black/35 active:scale-90 backdrop-blur-md text-white flex items-center justify-center transition-all shadow-xs"
            aria-label="Go back"
          >
            <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMore}
              className="w-9 h-9 rounded-full bg-black/25 hover:bg-black/35 active:scale-90 backdrop-blur-md text-white flex items-center justify-center transition-all shadow-xs"
              aria-label="More options"
            >
              <MoreVertical className="w-4 h-4 stroke-[2.2]" />
            </button>
          </div>
        </div>
      </div>

      {/* Avatar Container */}
      <div className="relative -mt-12 xs:-mt-14 md:-mt-16 z-20 flex flex-col items-center">
        <div className="relative">
          <div className="w-20 h-20 xs:w-24 xs:h-24 md:w-28 md:h-28 rounded-full border-4 border-white shadow-md overflow-hidden bg-slate-100 flex items-center justify-center">
            {profile.avatar ? (
              <Image
                src={profile.avatar}
                alt={profile.displayName || profile.username}
                width={96}
                height={96}
                sizes="96px"
                quality={80}
                priority
                className="w-full h-full object-cover"
                style={{ objectPosition: avatarPosition }}
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-tr from-slate-200 to-slate-100 flex items-center justify-center text-slate-400 font-bold text-2xl">
                {profile.displayName?.charAt(0).toUpperCase() || 'U'}
              </div>
            )}
          </div>

          {profile.isOnline && (
            <span
              className="absolute bottom-1 right-1 w-4 h-4 bg-emerald-500 border-2 border-white rounded-full shadow-xs ring-1 ring-emerald-400/40"
              title="Online now"
            />
          )}
        </div>

        {/* User Identity Info */}
        <div className="mt-3 flex flex-col items-center text-center px-4 sm:px-6">
          <div className="flex items-center justify-center gap-1.5">
            <h1 className="text-lg md:text-xl font-bold text-slate-900 tracking-tight">
              {profile.displayName || profile.username}
            </h1>
            {profile.verified && (
              <span
                className="w-4 h-4 rounded-full bg-blue-600 flex items-center justify-center text-white shrink-0 shadow-xs"
                title="Verified account"
              >
                <Check className="w-2.5 h-2.5 stroke-[3.5]" />
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap justify-center">
            <p className="text-xs font-semibold text-blue-600">
              @{profile.username}
            </p>
            {profile.accountType === 'CREATOR' && profile.businessDetails?.category && (
              <span className="text-[10px] font-semibold bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full">
                {profile.businessDetails.category}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
