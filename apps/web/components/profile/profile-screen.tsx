'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Link2, Phone, Mail, Compass, Clock, MapPin, RotateCw } from 'lucide-react';
import { useProfile } from '@/hooks/use-profile';
import { useUserPosts } from '@/hooks/use-user-posts';
import { useFollowMutation } from '@/hooks/use-follow-mutation';
import { useShareProfile } from '@/hooks/use-share-profile';
import { buildDirectionsUrl, computeOpenNowStatus } from '@/lib/onboarding';
import { ProfileHeader } from './profile-header';
import { ProfileStats } from './profile-stats';
import { ProfileActions } from './profile-actions';
import { ProfileContentTabs } from './profile-content-tabs';
import { ProfileSortChips, SortOrder } from './profile-sort-chips';
import { ProfilePostsGrid } from './profile-posts-grid';
import type { ProfilePostCategory } from '@social/types';
import { PostInsightsModal } from './post-insights-modal';
import { ProfileMoreSheet } from './profile-more-sheet';
import { ProfileModeToggle } from './profile-mode-toggle';
import { EditProfileModal } from './edit-profile-modal';
import {
  ProfileCompletenessCard,
  PresenceSectionId,
} from './profile-completeness-card';
import { ProfilePresenceManagement } from './profile-presence-management';
import { ToastBanner } from '@/components/ui/toast-banner';
import { PageLoader } from '@/components/ui/loader';

import { useAuth } from '@/providers/auth-provider';
import { useNavigation } from '@/providers/navigation-provider';
import { useMessageRequests } from '@/providers/message-request-provider';

interface ProfileScreenProps {
  initialUsername?: string;
  initialOwnProfile?: boolean;
  showModeToggle?: boolean;
}

export function ProfileScreen({
  initialUsername,
  initialOwnProfile = false,
  showModeToggle = false,
}: ProfileScreenProps) {
  const router = useRouter();
  const { startNavigation } = useNavigation();
  const queryClient = useQueryClient();
  const { user, logout, isLoading: isAuthLoading } = useAuth();
  const { getRequestState, sendMessageRequest, refreshStatusWithUser } = useMessageRequests();
  const [isOwnProfile, setIsOwnProfile] = useState(initialOwnProfile);
  const [requestToast, setRequestToast] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<ProfilePostCategory>('ALL');
  const [sort, setSort] = useState<SortOrder>('latest');
  const [activeTab, setActiveTab] = useState<'posts' | 'following'>('posts');
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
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
    error: profileError,
    refetch: refetchProfile,
  } = useProfile({
    username: isOwnProfile ? undefined : initialUsername,
    isOwnProfile,
    enabled: isOwnProfile ? !isAuthLoading && Boolean(user) : Boolean(initialUsername),
  });

  const {
    data: postsData,
    isLoading: isPostsLoading,
    isError: isPostsError,
    error: postsError,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    refetch: refetchPosts,
  } = useUserPosts({
    username: profile?.username,
    type: activeCategory,
    sort,
    limit: 18,
  });

  const followMutation = useFollowMutation({ username: profile?.username || initialUsername || '' });
  const { share, copied } = useShareProfile();

  React.useEffect(() => {
    if (!isOwnProfile && profile?.id && user?.id && profile.id !== user.id) {
      refreshStatusWithUser({
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName || profile.username,
        avatar: profile.avatar || null,
        isOnline: profile.isOnline,
      });
    }
  }, [isOwnProfile, profile?.id, profile?.username, user?.id, refreshStatusWithUser]);

  // Flatten posts across pages
  const posts = postsData?.pages.flatMap((page) => page.items) || [];

  // Loading state: initial load, auth resolution, or retrying after a failed fetch
  const isInitialLoading = (isAuthLoading && isOwnProfile) || isProfileLoading;
  const isRetryingFromError = isProfileError && isProfileFetching;

  if (isInitialLoading || isRetryingFromError || (isProfileFetching && !profile)) {
    return (
      <div
        className="flex-1 w-full min-h-[60vh] flex items-center justify-center bg-white"
        data-testid="profile-loading-state"
      >
        <PageLoader label="Loading profile..." className="min-h-0" />
      </div>
    );
  }

  // Error state: backend request failed or returned incomplete/empty profile data
  if (isProfileError || !profile) {
    return (
      <div
        className="flex-1 w-full min-h-[60vh] flex flex-col items-center justify-center gap-3 p-6 text-center bg-white"
        data-testid="profile-error-state"
      >
        <button
          type="button"
          onClick={() => void refetchProfile()}
          aria-label="Retry loading profile"
          title="Retry loading profile"
          className="w-12 h-12 rounded-full bg-slate-100 hover:bg-blue-50 active:scale-95 text-slate-700 hover:text-blue-600 flex items-center justify-center transition-all shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
        >
          <RotateCw className="w-5 h-5" aria-hidden="true" />
        </button>
        <p className="text-sm font-semibold text-slate-800">
          Failed to load profile
        </p>
        <p className="text-xs text-slate-500 max-w-xs">
          {profileError instanceof Error && profileError.message
            ? profileError.message
            : 'Please check your connection and tap to reload.'}
        </p>
      </div>
    );
  }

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

  const targetMessageUser = {
    id: profile.id,
    username: profile.username,
    displayName: profile.displayName || profile.username,
    avatar: profile.avatar || null,
    isOnline: profile.isOnline,
  };

  const messageRequestState = isOwnProfile ? 'none' : getRequestState(targetMessageUser);

  const handleMessage = () => {
    const target = `/chat/${profile.id}`;
    startNavigation(target);
    router.push(target);
  };

  const handleSendMessageRequest = async () => {
    const sent = await sendMessageRequest(targetMessageUser);
    if (sent) {
      const msg = `Message request sent to @${profile.username}`;
      setRequestToast(msg);
      setTimeout(() => {
        setRequestToast((current) => (current === msg ? null : current));
      }, 2600);
    } else {
      const msg = `Unable to send message request`;
      setRequestToast(msg);
      setTimeout(() => {
        setRequestToast((current) => (current === msg ? null : current));
      }, 2600);
    }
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
      {requestToast && !copied && <ToastBanner message={requestToast} />}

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
        messageRequestState={messageRequestState}
        onTabChange={(tab) => setActiveTab(tab)}
        onFollowToggle={handleFollowToggle}
        onMessage={handleMessage}
        onSendMessageRequest={handleSendMessageRequest}
        onEditProfile={() => setIsEditModalOpen(true)}
        onShare={handleShare}
      />

      {/* 4. Tab Views: My Posts vs Following */}
      {activeTab === 'posts' ? (
        <>
          {/* Content Category Navigation */}
          <ProfileContentTabs
            activeCategory={activeCategory}
            onCategoryChange={(nextCategory) => setActiveCategory(nextCategory)}
          />

          {/* Sort Chips (Latest / Popular / Oldest) */}
          <ProfileSortChips
            sort={sort}
            onSortChange={(newSort) => setSort(newSort)}
          />

          {/* 5. Category-Aware Previews Grid with Infinite Scroll */}
          <ProfilePostsGrid
            items={posts}
            category={activeCategory}
            isOwnProfile={isOwnProfile}
            isLoading={isPostsLoading}
            isError={isPostsError}
            errorMessage={postsError instanceof Error ? postsError.message : undefined}
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            onFetchNextPage={() => fetchNextPage()}
            onRetry={() => refetchPosts()}
            onPostClick={(post) => {
              const target = `/posts/${encodeURIComponent(post.id)}`;
              startNavigation(target);
              router.push(target);
            }}
            onInspectClick={
              isOwnProfile ? (post) => setSelectedPostId(post.id) : undefined
            }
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

      {/* Post Insights Detail Modal */}
      <PostInsightsModal
        postId={selectedPostId}
        profileUsername={profile.username}
        onClose={() => setSelectedPostId(null)}
      />
    </div>
  );
}
