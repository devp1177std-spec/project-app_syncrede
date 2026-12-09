'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Link2, Phone, Mail, Compass, Clock, MapPin } from 'lucide-react';
import { useProfile } from '@/hooks/use-profile';
import { useUserPosts } from '@/hooks/use-user-posts';
import { useFollowMutation } from '@/hooks/use-follow-mutation';
import { useShareProfile } from '@/hooks/use-share-profile';
import { buildDirectionsUrl, computeOpenNowStatus } from '@/lib/onboarding';
import { ProfileHeader } from './profile-header';
import { ProfileStats } from './profile-stats';
import { ProfileActions } from './profile-actions';
import { ProfileSortChips, SortOrder } from './profile-sort-chips';
import { ProfilePostsGrid } from './profile-posts-grid';
import { ProfileSkeleton } from './profile-skeleton';
import { ProfileMoreSheet } from './profile-more-sheet';
import { ProfileModeToggle } from './profile-mode-toggle';
import { EditProfileModal } from './edit-profile-modal';
import {
  ProfileCompletenessCard,
  PresenceSectionId,
} from './profile-completeness-card';
import { ProfilePresenceManagement } from './profile-presence-management';
import { Button } from '@/components/ui/button';
import { ToastBanner } from '@/components/ui/toast-banner';

import { useAuth } from '@/providers/auth-provider';
import { useNavigation } from '@/providers/navigation-provider';

interface ProfileScreenProps {
  initialUsername?: string;
  initialOwnProfile?: boolean;
  showModeToggle?: boolean;
}

export function ProfileScreen({
  initialUsername = 'oliviamartinez',
  initialOwnProfile = false,
  showModeToggle = false,
}: ProfileScreenProps) {
  const router = useRouter();
  const { startNavigation } = useNavigation();
  const queryClient = useQueryClient();
  const { user, logout, isLoading: isAuthLoading } = useAuth();
  const [isOwnProfile, setIsOwnProfile] = useState(initialOwnProfile);
  const [sort, setSort] = useState<SortOrder>('latest');
  const [activeTab, setActiveTab] = useState<'posts' | 'following'>('posts');
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [activePresenceSection, setActivePresenceSection] =
    useState<PresenceSectionId | null>(null);
  const [completedPresenceIds, setCompletedPresenceIds] = useState<
    PresenceSectionId[]
  >([]);

  // Queries & Mutations
  const {
    data: profile,
    isLoading: isProfileLoading,
    isFetching: isProfileFetching,
    isError: isProfileError,
    refetch: refetchProfile,
  } = useProfile({
    username: isOwnProfile ? undefined : initialUsername,
    isOwnProfile,
  });

  const {
    data: postsData,
    isLoading: isPostsLoading,
    isError: isPostsError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch: refetchPosts,
  } = useUserPosts({
    username: profile?.username,
    sort,
    limit: 18,
  });

  const followMutation = useFollowMutation({ username: profile?.username || initialUsername });
  const { share, copied } = useShareProfile();

  // Flatten posts across pages
  const posts = postsData?.pages.flatMap((page) => page.items) || [];

  // Show skeleton if auth or profile data is resolving
  if ((isProfileLoading || (isAuthLoading && isOwnProfile)) && !profile) {
    return <ProfileSkeleton />;
  }

  if (isProfileError && !profile) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <p className="text-sm font-semibold text-slate-800">
          User profile not available
        </p>
        <Button
          type="button"
          onClick={() => refetchProfile()}
          isLoading={isProfileFetching}
          loadingText="Retrying..."
          className="mt-3 px-4 py-2 rounded-full bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition"
        >
          Try Again
        </Button>
      </div>
    );
  }

  if (!profile) return null;

  const isFollowing = profile.relationship.isFollowing;

  const handleFollowToggle = () => {
    followMutation.mutate({ isFollowing });
  };

  const handleShare = () => {
    share({
      name: profile.displayName || profile.username,
      username: profile.username,
    });
  };

  const handleMessage = () => {
    const target = `/chat/${profile.id}`;
    startNavigation(target);
    router.push(target);
  };

  const handleProfileUpdated = () => {
    refetchProfile();
    refetchPosts();
    queryClient.invalidateQueries({ queryKey: ['profile'] });
  };

  return (
    <div className="w-full max-w-4xl mx-auto flex-1 flex flex-col bg-white select-none">
      {/* Optional Mode Toggle at top for demo inspection */}
      {showModeToggle && (
        <ProfileModeToggle
          isOwnProfile={isOwnProfile}
          onToggle={(val) => setIsOwnProfile(val)}
        />
      )}

      {/* Copy Alert Toast */}
      {copied && <ToastBanner message="Profile link copied to clipboard!" />}

      {/* 1. Header with Cover, Avatar, Name, Verified Badge, Location & Website */}
      <ProfileHeader
        profile={profile}
        onOpenMore={() => setIsMoreOpen(true)}
      />

      {/* 2. Interactive Flip Card (Followers / Following / Posts <-> Bio / Website / Location) */}
      <ProfileStats
        followerCount={profile.followerCount}
        followingCount={profile.followingCount}
        postCount={profile.postCount}
        bio={profile.bio}
        website={profile.links?.[0]?.url || profile.website}
        location={profile.location}
      />

      {/* Profile Links */}
      {profile.links && profile.links.length > 0 && (
        <div className="w-full px-4 sm:px-5 mt-3 flex justify-center">
          <div className="w-full max-w-full md:max-w-2xl flex flex-wrap gap-1.5">
            {profile.links.map((link, idx) => (
              <a
                key={link.id || `${link.url}-${idx}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-600 text-[11px] font-semibold px-3 py-1.5 rounded-full transition max-w-full"
              >
                <Link2 className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {link.url.replace(/^https?:\/\/(www\.)?/, '')}
                </span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Business Contact Card */}
      {profile.accountType === 'BUSINESS' &&
        (profile.businessDetails || profile.directionsUrl || profile.location) && (() => {
          const openStatus = computeOpenNowStatus(
            profile.businessDetails?.hours,
            profile.businessDetails?.timezone,
          );
          const phone = profile.businessDetails?.phone?.trim();
          const email = profile.businessDetails?.contactEmail?.trim();
          const publicAddress = profile.businessDetails?.address?.trim() || '';
          const directions =
            buildDirectionsUrl(publicAddress || profile.location) ||
            profile.directionsUrl;

          return (
            <div className="w-full px-4 sm:px-5 mt-3 flex justify-center">
              <div className="w-full max-w-full md:max-w-2xl rounded-2xl border border-slate-100 bg-slate-50/70 p-3 space-y-2.5">
                {(profile.businessDetails?.category || openStatus) && (
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    {profile.businessDetails?.category && (
                      <span className="text-xs font-bold text-slate-900">
                        {profile.businessDetails.category}
                      </span>
                    )}
                    {openStatus && (
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                          openStatus.isOpen
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-200/70 text-slate-600'
                        }`}
                      >
                        <Clock className="w-3 h-3" />
                        {openStatus.label}
                      </span>
                    )}
                  </div>
                )}

                {publicAddress && (
                  <div className="flex items-start gap-1.5 text-xs text-slate-700">
                    <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0 mt-0.5" />
                    <span className="leading-snug break-words">{publicAddress}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 xs:grid-cols-3 gap-2">
                  <a
                    href={phone ? `tel:${phone}` : undefined}
                    aria-disabled={!phone}
                    onClick={(e) => {
                      if (!phone) e.preventDefault();
                    }}
                    className={`min-h-[38px] rounded-full px-2 flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
                      phone
                        ? 'bg-white border border-slate-200 text-slate-900 hover:bg-blue-50 hover:text-blue-600'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>Call</span>
                  </a>

                  <a
                    href={email ? `mailto:${email}` : undefined}
                    aria-disabled={!email}
                    onClick={(e) => {
                      if (!email) e.preventDefault();
                    }}
                    className={`min-h-[38px] rounded-full px-2 flex items-center justify-center gap-1.5 text-xs font-semibold transition ${
                      email
                        ? 'bg-white border border-slate-200 text-slate-900 hover:bg-blue-50 hover:text-blue-600'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>Email</span>
                  </a>

                  <a
                    href={directions || undefined}
                    target={directions ? '_blank' : undefined}
                    rel={directions ? 'noopener noreferrer' : undefined}
                    aria-disabled={!directions}
                    onClick={(e) => {
                      if (!directions) e.preventDefault();
                    }}
                    className={`col-span-2 xs:col-span-1 min-h-[38px] rounded-full px-2 flex items-center justify-center gap-1 text-[11px] font-semibold transition ${
                      directions
                        ? 'bg-white border border-slate-200 text-slate-900 hover:bg-blue-50 hover:text-blue-600'
                        : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Get Directions</span>
                  </a>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Skipped Onboarding Completion Banner */}
      {isOwnProfile && profile?.onboardingStatus === 'SKIPPED' && (
        <div className="w-full px-4 sm:px-5 mt-3 flex justify-center">
          <div className="w-full max-w-full md:max-w-2xl px-4 py-3 bg-amber-50/90 border border-amber-200/80 rounded-2xl flex items-center justify-between gap-3 shadow-xs">
            <div className="space-y-0.5 text-left min-w-0">
              <p className="text-xs font-bold text-amber-900">Finish setting up profile</p>
              <p className="text-[11px] text-amber-700">Add your bio, avatar and details</p>
            </div>
            <button
              type="button"
              onClick={() => setIsEditModalOpen(true)}
              className="px-3 py-1.5 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs whitespace-nowrap shadow-xs transition shrink-0"
            >
              Edit Profile
            </button>
          </div>
        </div>
      )}

      {/* 3. Action Buttons & Tabs (Own vs Others) */}
      <ProfileActions
        isOwnProfile={isOwnProfile}
        isFollowing={isFollowing}
        isFollowPending={followMutation.isPending}
        postCount={profile.postCount}
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab)}
        onFollowToggle={handleFollowToggle}
        onMessage={handleMessage}
        onEditProfile={() => setIsEditModalOpen(true)}
        onShare={handleShare}
      />

      {/* 4. Tab Views: My Posts vs Following */}
      {activeTab === 'posts' ? (
        <>
          {/* Sort Chips (Latest / Popular / Old) */}
          <ProfileSortChips
            sort={sort}
            onSortChange={(newSort) => setSort(newSort)}
            onOpenFilters={() => alert('Filter options')}
          />

          {/* 5. 3-Column Square Posts Grid with Badges & Infinite Scroll */}
          <ProfilePostsGrid
            items={posts}
            isLoading={isPostsLoading}
            isError={isPostsError}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onFetchNextPage={() => fetchNextPage()}
            onRetry={() => refetchPosts()}
            onPostClick={(post) => console.log('Tapped post:', post.id)}
            compactBottom={isOwnProfile}
          />
        </>
      ) : (
        /* Following Tab View */
        <div className="w-full px-5 py-8 flex flex-col items-center justify-center text-center">
          <p className="text-xs text-slate-400">
            Viewing users followed by @{profile.username}
          </p>
        </div>
      )}

      {/* 6. Profile Completeness & Presence Management (Own Profile) */}
      {isOwnProfile && (
        <div className="w-full lg:px-5 lg:mt-6 lg:grid lg:grid-cols-2 lg:gap-6 lg:items-start">
          <ProfileCompletenessCard
            percentage={Math.min(100, 80 + completedPresenceIds.length * 5)}
            completeness={profile.completeness}
            completedIds={completedPresenceIds}
            onActionClick={(sectionId) => setActivePresenceSection(sectionId)}
            onEditProfileNudge={() => setIsEditModalOpen(true)}
          />
          <ProfilePresenceManagement
            postCount={profile.postCount}
            activeSection={activePresenceSection}
            completedIds={completedPresenceIds}
            onSelectSection={setActivePresenceSection}
            onMarkComplete={(sectionId) =>
              setCompletedPresenceIds((prev) =>
                prev.includes(sectionId) ? prev : [...prev, sectionId],
              )
            }
          />
        </div>
      )}

      {/* More Options Modal Sheet */}
      <ProfileMoreSheet
        isOpen={isMoreOpen}
        onClose={() => setIsMoreOpen(false)}
        isOwnProfile={isOwnProfile}
        username={profile.username}
        onShare={handleShare}
        onCopyLink={handleShare}
        copied={copied}
        onMute={() => alert(`Muted @${profile.username}`)}
        onBlock={() => alert(`Blocked @${profile.username}`)}
        onEditProfile={() => {
          setIsMoreOpen(false);
          setIsEditModalOpen(true);
        }}
        onLogout={logout}
      />

      {/* Edit Profile Modal Dialog */}
      <EditProfileModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        profile={profile}
        onProfileUpdated={handleProfileUpdated}
      />
    </div>
  );
}
