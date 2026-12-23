import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { UserProfileResponse, UserGridPostItem } from '@social/types';
import { computeProfileCompleteness, countGraphemes, parseBioTokens } from '@social/validation';
import { ProfileHeader } from '@/components/profile/profile-header';
import { ProfileStats } from '@/components/profile/profile-stats';
import { ProfileCompletenessCard } from '@/components/profile/profile-completeness-card';
import { ProfilePostsGrid } from '@/components/profile/profile-posts-grid';
import { EditProfileModal } from '@/components/profile/edit-profile-modal';

const mockRouterBack = vi.fn();
const mockUpdateProfile = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    back: mockRouterBack,
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({
    updateProfile: mockUpdateProfile,
  }),
}));

vi.mock('@/hooks/use-username-check', () => ({
  useUsernameCheck: () => ({
    status: 'available',
    reason: null,
    suggestions: [],
    normalizedUsername: 'oliviamartinez',
  }),
}));

vi.mock('@/hooks/use-avatar-upload', () => ({
  useAvatarUpload: ({ initialUrl, initialCrop }: { initialUrl: string | null; initialCrop: any }) => {
    const [avatarUrl, setAvatarUrl] = React.useState(initialUrl);
    const [avatarCrop, setAvatarCrop] = React.useState(initialCrop);
    return {
      avatarUrl,
      setAvatarUrl,
      avatarCrop,
      setAvatarCrop,
      isUploading: false,
      uploadError: null,
      isCropperOpen: false,
      selectedRawImage: null,
      handleFileSelect: vi.fn(),
      closeCropper: vi.fn(),
      handleCropComplete: vi.fn(),
    };
  },
  useCoverUpload: ({ initialUrl, initialFocal }: { initialUrl: string | null; initialFocal: any }) => {
    const [coverUrl, setCoverUrl] = React.useState(initialUrl);
    const [coverFocal, setCoverFocal] = React.useState(initialFocal);
    return {
      coverUrl,
      setCoverUrl,
      coverFocal,
      setCoverFocal,
      isUploading: false,
      uploadError: null,
      handleCoverFileSelect: vi.fn(),
    };
  },
}));

const sampleProfile: UserProfileResponse = {
  id: 'user_1',
  displayName: 'Olivia Martinez',
  username: 'oliviamartinez',
  bio: 'Spatial architect & minimalist designer based in San Francisco. Documenting forms & light across California.',
  avatar: '/images/avatars/avatar-olivia.jpg',
  cover: 'linear-gradient(135deg, #38BDF8 0%, #2563EB 50%, #1D4ED8 100%)',
  location: 'San Francisco, CA',
  website: 'https://oliviamartinez.design',
  verified: true,
  isOnline: true,
  isPrivate: false,
  accountType: 'CREATOR',
  followerCount: 48200,
  followingCount: 1120,
  postCount: 184,
  links: [{ id: 'l1', url: 'https://oliviamartinez.design', title: 'Portfolio', position: 0 }],
  businessDetails: { category: 'Architecture' },
  completeness: {
    percentage: 100,
    missing: [],
    breakdown: {
      avatar: true,
      cover: true,
      bio: true,
      links: true,
      location: true,
      businessDetails: true,
    },
  },
  relationship: {
    isFollowing: false,
    isFollowedBy: false,
    isBlocked: false,
    isBlocking: false,
    isMuted: false,
    requested: false,
  },
};

const samplePosts: UserGridPostItem[] = [
  { id: 'p1', thumbUrl: '/images/post-building.png', type: 'IMAGE', mediaCount: 1, likeCount: 120, commentCount: 8, createdAt: '2026-12-01T00:00:00Z' },
  { id: 'p2', thumbUrl: '/images/post-tokyo.jpg', type: 'ALBUM', mediaCount: 4, likeCount: 340, commentCount: 14, createdAt: '2026-12-02T00:00:00Z' },
  { id: 'p3', thumbUrl: '/images/post-building.png', type: 'VIDEO', mediaCount: 1, likeCount: 510, commentCount: 22, createdAt: '2026-12-03T00:00:00Z' },
];

describe('User Profiles — Viewing, Editing, Stats Flip Card, Completeness, Online Presence & Posts Grid', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('ProfileHeader renders identity, verified badge, creator category, and online presence dot', () => {
    const onOpenMore = vi.fn();
    const { rerender } = render(<ProfileHeader profile={sampleProfile} onOpenMore={onOpenMore} />);

    expect(screen.getByText('Olivia Martinez')).toBeInTheDocument();
    expect(screen.getByText('@oliviamartinez')).toBeInTheDocument();
    expect(screen.getByText('Architecture')).toBeInTheDocument();
    expect(screen.getByTitle('Verified account')).toBeInTheDocument();
    expect(screen.getByTitle('Online now')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('More options'));
    expect(onOpenMore).toHaveBeenCalledTimes(1);

    rerender(
      <ProfileHeader profile={{ ...sampleProfile, isOnline: false, verified: false }} onOpenMore={onOpenMore} />,
    );
    expect(screen.queryByTitle('Online now')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Verified account')).not.toBeInTheDocument();
  });

  it('ProfileStats renders formatted counts and flips 3D card between Stats and Bio/Details', () => {
    render(
      <ProfileStats
        followerCount={48200}
        followingCount={1120}
        postCount={184}
        bio={sampleProfile.bio}
        location={sampleProfile.location}
        website={sampleProfile.website}
      />,
    );

    expect(screen.getByText('48.2k')).toBeInTheDocument();
    expect(screen.getByText('1,120')).toBeInTheDocument();
    expect(screen.getByText('184')).toBeInTheDocument();

    const bioButton = screen.getByLabelText('Flip to view bio, website and location');
    const statsButton = screen.getByLabelText('Flip back to profile statistics');

    expect(bioButton).not.toBeDisabled();
    expect(statsButton).toBeDisabled();

    fireEvent.click(bioButton);
    expect(statsButton).not.toBeDisabled();
    expect(screen.getByText('San Francisco, CA')).toBeInTheDocument();
    expect(screen.getByText('oliviamartinez.design')).toBeInTheDocument();

    const moreBtn = screen.getByRole('button', { name: 'more' });
    fireEvent.click(moreBtn);
    expect(screen.getByRole('button', { name: 'less' })).toBeInTheDocument();

    fireEvent.click(statsButton);
    expect(bioButton).not.toBeDisabled();
  });

  it('ProfileCompletenessCard computes & displays missing field nudges and presence actions', () => {
    const onEditProfileNudge = vi.fn();
    const onActionClick = vi.fn();

    const validationResult = computeProfileCompleteness({
      accountType: 'PERSONAL',
      avatarUrl: '/a.jpg',
      coverImage: null,
      bio: '',
      links: [],
      location: null,
    });
    expect(validationResult.percentage).toBeLessThan(100);
    expect(validationResult.missing).toEqual(expect.arrayContaining(['cover', 'bio', 'links', 'location']));
    expect(countGraphemes('🏛️✨')).toBe(2);
    expect(parseBioTokens('Hello @studio #Design').mentions).toEqual(['@studio']);

    const { rerender } = render(
      <ProfileCompletenessCard
        completeness={validationResult}
        onEditProfileNudge={onEditProfileNudge}
        onActionClick={onActionClick}
      />,
    );

    expect(screen.getByText('Profile completeness')).toBeInTheDocument();
    expect(screen.getByText(`${validationResult.percentage}% complete`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '+ Add cover' }));
    expect(onEditProfileNudge).toHaveBeenCalledTimes(1);

    rerender(
      <ProfileCompletenessCard
        completeness={{
          percentage: 100,
          missing: [],
          breakdown: {
            avatar: true,
            cover: true,
            bio: true,
            links: true,
            location: true,
            businessDetails: true,
          },
        }}
        completedIds={['branding']}
        onActionClick={onActionClick}
      />,
    );
    expect(screen.getByText('100% complete')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Branding' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Analytics' }));
    expect(onActionClick).toHaveBeenCalledWith('analytics');
  });

  it('ProfilePostsGrid renders loading, error/retry, empty, and 3-column post grid with media badges', () => {
    const onRetry = vi.fn();
    const onPostClick = vi.fn();
    const onFetchNextPage = vi.fn();

    const { rerender, container } = render(
      <ProfilePostsGrid
        items={[]}
        isLoading={true}
        isError={false}
        onFetchNextPage={onFetchNextPage}
        onRetry={onRetry}
      />,
    );
    expect(container.querySelectorAll('.animate-pulse').length).toBe(9);

    rerender(
      <ProfilePostsGrid
        items={[]}
        isLoading={false}
        isError={true}
        onFetchNextPage={onFetchNextPage}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('Failed to load posts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <ProfilePostsGrid
        items={[]}
        isLoading={false}
        isError={false}
        onFetchNextPage={onFetchNextPage}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('No posts yet')).toBeInTheDocument();

    rerender(
      <ProfilePostsGrid
        items={samplePosts}
        isLoading={false}
        isError={false}
        onFetchNextPage={onFetchNextPage}
        onRetry={onRetry}
        onPostClick={onPostClick}
      />,
    );
    expect(screen.getAllByAltText('Post thumbnail')).toHaveLength(3);
    expect(screen.getByTitle('Album (multiple items)')).toBeInTheDocument();
    expect(screen.getByTitle('Video item')).toBeInTheDocument();

    fireEvent.click(screen.getAllByAltText('Post thumbnail')[0]);
    expect(onPostClick).toHaveBeenCalledWith(samplePosts[0]);
  });

  it('EditProfileModal validates inputs and submits profile updates via updateProfile', async () => {
    mockUpdateProfile.mockResolvedValueOnce({ success: true });
    const onClose = vi.fn();
    const onProfileUpdated = vi.fn();

    render(
      <EditProfileModal
        isOpen={true}
        onClose={onClose}
        profile={sampleProfile}
        onProfileUpdated={onProfileUpdated}
      />,
    );

    expect(screen.getByText('Edit Profile')).toBeInTheDocument();
    const nameInput = screen.getByDisplayValue('Olivia Martinez');
    fireEvent.change(nameInput, { target: { value: 'Olivia M. Updated' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Olivia M. Updated',
          accountType: 'CREATOR',
          completeOnboarding: true,
        }),
      );
    });
    expect(onProfileUpdated).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
