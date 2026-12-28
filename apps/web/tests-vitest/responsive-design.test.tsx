import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { BusinessDetailsDto } from '@social/types';
import type { Post } from '@/types/post';
import { ResponsiveDialog } from '@/components/ui/responsive-dialog';
import { ToastBanner } from '@/components/ui/toast-banner';
import { VerifiedBadge } from '@/components/ui/verified-badge';
import { Input } from '@/components/ui/input';
import { MobileShell } from '@/components/mobile-shell';
import { BottomTabBar, SideNav } from '@/components/bottom-tab-bar';
import { ProfileStats } from '@/components/profile/profile-stats';
import { ReportBottomSheet } from '@/components/report-bottom-sheet';
import { AccountContactFields } from '@/components/profile/fields/account-contact-fields';

let mockPathname = '/';
let mockAuthState: {
  user: {
    id: string;
    username: string;
    name?: string | null;
    avatarUrl?: string | null;
  } | null;
  isLoading: boolean;
} = {
  user: null,
  isLoading: false,
};

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    prefetch: _prefetch,
    onNavigate: _onNavigate,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
    onNavigate?: () => void;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

vi.mock('next/image', () => ({
  default: ({
    priority: _priority,
    fill: _fill,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & {
    priority?: boolean;
    fill?: boolean;
  }) => {
    // eslint-disable-next-line @next/next/no-img-element
    return <img {...props} alt={props.alt || ''} />;
  },
}));

vi.mock('@/providers/navigation-provider', () => ({
  useNavigation: () => ({
    isNavigating: false,
    startNavigation: vi.fn(),
  }),
  NavigationOverlay: () => <div data-testid="nav-overlay" />,
}));

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => mockAuthState,
}));

const MOCK_POST: Post = {
  id: 'post-responsive-1',
  author: {
    username: 'oliviamartinez',
    displayName: 'Olivia Martinez',
    avatarUrl: '/avatars/olivia.png',
    isVerified: true,
    location: 'Seattle, WA',
    isFollowing: false,
  },
  mediaUrl: '/posts/coffee.png',
  mediaAlt: 'Morning espresso',
  caption: 'Responsive layout check',
  likeCount: 42,
  commentCount: 3,
  likedByMe: false,
  savedByMe: false,
  timeAgo: '1h ago',
  comments: [],
};

const DEFAULT_BUSINESS_DETAILS: BusinessDetailsDto = {
  category: '',
  address: '',
  contactEmail: '',
  phone: '',
  hours: null,
};

describe('Responsive Design System — Unit & Component Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/';
    mockAuthState = { user: null, isLoading: false };
    document.body.style.overflow = '';
  });

  describe('ResponsiveDialog', () => {
    it('renders mobile bottom-sheet & md+ centered modal classes and locks body scroll', () => {
      const onClose = vi.fn();
      const { unmount } = render(
        <ResponsiveDialog isOpen onClose={onClose} ariaLabel="Test dialog" maxWidth="lg">
          <div>Dialog Content</div>
        </ResponsiveDialog>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Test dialog' });
      expect(dialog).toHaveAttribute('aria-modal', 'true');
      expect(dialog.className).toContain('items-end');
      expect(dialog.className).toContain('md:items-center');
      expect(document.body.style.overflow).toBe('hidden');

      const panel = screen.getByText('Dialog Content').parentElement!;
      expect(panel.className).toContain('rounded-t-3xl');
      expect(panel.className).toContain('md:rounded-3xl');
      expect(panel.className).toContain('max-h-[90dvh]');
      expect(panel.className).toContain('md:max-w-lg');

      unmount();
      expect(document.body.style.overflow).toBe('');
    });

    it('invokes onClose on Escape key press and backdrop click, and skips render when closed', () => {
      const onClose = vi.fn();
      const { rerender } = render(
        <ResponsiveDialog isOpen={false} onClose={onClose} ariaLabel="Hidden dialog">
          <div>Hidden</div>
        </ResponsiveDialog>,
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      rerender(
        <ResponsiveDialog isOpen onClose={onClose} ariaLabel="Active dialog">
          <div>Visible</div>
        </ResponsiveDialog>,
      );

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledTimes(1);

      const dialog = screen.getByRole('dialog', { name: 'Active dialog' });
      const backdrop = dialog.querySelector('[aria-hidden="true"]') as HTMLElement;
      fireEvent.click(backdrop);
      expect(onClose).toHaveBeenCalledTimes(2);
    });
  });

  describe('ToastBanner, VerifiedBadge & Input', () => {
    it('renders ToastBanner with viewport-clamped width and accessible status role', () => {
      render(<ToastBanner message="Profile saved" />);
      const banner = screen.getByRole('status');
      expect(banner).toHaveAttribute('aria-live', 'polite');
      expect(banner).toHaveTextContent('Profile saved');
      expect(banner.className).toContain('max-w-[calc(100vw-2rem)]');
      expect(banner.className).toContain('sm:max-w-sm');
    });

    it('renders VerifiedBadge SVG with accessible label', () => {
      render(<VerifiedBadge className="w-4 h-4" />);
      expect(screen.getByLabelText('Verified')).toBeInTheDocument();
    });

    it('renders Input with flex min-w-0 layout supporting leftIcon, rightAdornment, and error', () => {
      render(
        <Input
          label="Handle"
          placeholder="username"
          leftIcon={<span data-testid="left-icon">@</span>}
          rightAdornment={<button type="button">Check</button>}
          error="Handle taken"
        />,
      );

      const input = screen.getByPlaceholderText('username');
      expect(input.className).toContain('flex-1');
      expect(input.className).toContain('min-w-0');
      expect(input.className).not.toContain('pr-24');
      expect(screen.getByTestId('left-icon')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
      expect(screen.getByText('Handle taken')).toBeInTheDocument();
    });
  });

  describe('MobileShell & Adaptive Navigation', () => {
    it('renders fluid viewport container without fixed 390px/844px frame or fake 9:41 status bar', () => {
      const { container } = render(
        <MobileShell>
          <main>Fluid Content</main>
        </MobileShell>,
      );

      const outer = container.firstChild as HTMLElement;
      expect(outer.className).toContain('min-h-[100dvh]');
      expect(outer.className).toContain('w-full');
      expect(outer.className).not.toContain('max-w-[390px]');
      expect(outer.className).not.toContain('844px');
      expect(screen.queryByText('9:41')).not.toBeInTheDocument();
      expect(screen.getByText('Fluid Content')).toBeInTheDocument();
    });

    it('renders BottomTabBar for <md screens with primary tabs and active route highlight', () => {
      mockPathname = '/social';
      render(<BottomTabBar />);

      const nav = screen.getByRole('navigation', { name: 'Mobile navigation' });
      expect(nav.className).toContain('md:hidden');

      const socialLink = screen.getByRole('link', { name: /social/i });
      expect(socialLink).toHaveAttribute('href', '/social');
      expect(socialLink).toHaveAttribute('aria-current', 'page');
      expect(screen.getByText('social').parentElement!.className).toContain('text-blue-600');

      expect(screen.getByRole('link', { name: /home/i })).toHaveAttribute('href', '/');
      expect(screen.getByRole('link', { name: /reels/i })).toHaveAttribute('href', '/reels');
      expect(screen.getByRole('link', { name: /search/i })).toHaveAttribute('href', '/search');
      expect(screen.getByRole('link', { name: 'Create new post' })).toHaveAttribute(
        'href',
        '/create',
      );
      expect(screen.getByRole('link', { name: /profile/i })).toHaveAttribute('href', '/profile');

      const links = screen.getAllByRole('link');
      expect(links.map((el) => el.getAttribute('href'))).toEqual([
        '/',
        '/reels',
        '/search',
        '/create',
        '/social',
        '/profile',
      ]);
    });

    it('highlights Reels tab and applies dark surface on /reels', () => {
      mockPathname = '/reels';
      render(<BottomTabBar />);

      const nav = screen.getByRole('navigation', { name: 'Mobile navigation' });
      expect(nav.className).toContain('bg-slate-950/95');

      const reelsLink = screen.getByRole('link', { name: /reels/i });
      expect(reelsLink).toHaveAttribute('aria-current', 'page');
      expect(screen.getByText('reels').parentElement!.className).toContain('text-white');
    });

    it('renders SideNav for md+ screens with Reels next to Home, Search link, and auth-aware footer', () => {
      mockPathname = '/search';
      const { rerender } = render(<SideNav />);

      const aside = screen.getByRole('complementary', { name: 'Primary navigation' });
      expect(aside.className).toContain('hidden');
      expect(aside.className).toContain('md:flex');

      const navLinks = aside.querySelectorAll('nav a');
      expect(Array.from(navLinks).map((el) => el.getAttribute('href'))).toEqual([
        '/',
        '/reels',
        '/social',
        '/search',
        '/profile',
        '/create',
      ]);

      expect(screen.getByRole('link', { name: /reels/i })).toHaveAttribute('href', '/reels');
      expect(screen.getByRole('link', { name: /search/i })).toHaveAttribute('href', '/search');
      expect(screen.getByRole('link', { name: /create story/i })).toHaveAttribute(
        'href',
        '/create',
      );
      expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute('href', '/login');

      mockAuthState = {
        user: {
          id: 'u1',
          username: 'oliviamartinez',
          name: 'Olivia Martinez',
          avatarUrl: null,
        },
        isLoading: false,
      };
      rerender(<SideNav />);
      expect(screen.getByText('Olivia Martinez')).toBeInTheDocument();
      expect(screen.getByText('@oliviamartinez')).toBeInTheDocument();
    });
  });

  describe('ProfileStats Grid Flip & Responsive Forms', () => {
    it('uses CSS Grid overlay (col-start-1 row-start-1) for front and back faces without fixed inline height', () => {
      const { container } = render(
        <ProfileStats
          followerCount={12500}
          followingCount={340}
          postCount={48}
          bio={'A'.repeat(160)}
          location="Seattle, WA"
          website="https://olivia.design"
        />,
      );

      const gridContainer = container.querySelector('.transform-style-3d') as HTMLElement;
      expect(gridContainer.className).toContain('grid');
      expect(gridContainer.style.height).toBe('');

      const faces = gridContainer.querySelectorAll('.backface-hidden');
      expect(faces.length).toBe(2);
      faces.forEach((face) => {
        expect(face.className).toContain('col-start-1');
        expect(face.className).toContain('row-start-1');
        expect(face.className).toContain('min-h-[92px]');
      });

      // Flip to Bio view & toggle long bio expansion
      fireEvent.click(
        screen.getByRole('button', { name: /flip to view bio, website and location/i }),
      );
      expect(gridContainer.className).toContain('rotate-y-180');
      fireEvent.click(screen.getByRole('button', { name: 'more' }));
      expect(screen.getByRole('button', { name: 'less' })).toBeInTheDocument();
    });

    it('renders ReportBottomSheet inside ResponsiveDialog and validates required reason', () => {
      const onClose = vi.fn();
      const onSubmit = vi.fn();

      render(<ReportBottomSheet post={MOCK_POST} isOpen onClose={onClose} onSubmit={onSubmit} />);

      const dialog = screen.getByRole('dialog');
      expect(dialog.className).toContain('items-end');
      expect(dialog.className).toContain('md:items-center');

      const submitBtn = screen.getByRole('button', { name: 'Submit Report' });
      expect(submitBtn).toBeDisabled();
      fireEvent.submit(submitBtn.closest('form')!);
      expect(
        screen.getByText('Please provide a reason before submitting.'),
      ).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();

      fireEvent.change(
        screen.getByPlaceholderText('Explain why you are reporting this content...'),
        { target: { value: 'Spam link in caption' } },
      );
      expect(submitBtn).toBeEnabled();
      fireEvent.click(submitBtn);
      expect(onSubmit).toHaveBeenCalledWith(MOCK_POST, 'Spam link in caption');
      expect(onClose).toHaveBeenCalled();
    });

    it('renders AccountContactFields responsive contact grid and Business hours sheet', () => {
      const onBusinessDetailsChange = vi.fn();
      render(
        <AccountContactFields
          accountType="BUSINESS"
          onAccountTypeChange={vi.fn()}
          businessDetails={DEFAULT_BUSINESS_DETAILS}
          onBusinessDetailsChange={onBusinessDetailsChange}
          links={[]}
          onLinksChange={vi.fn()}
          location=""
          onLocationChange={vi.fn()}
          lat={null}
          lng={null}
          onCoordsChange={vi.fn()}
        />,
      );

      const chipGrid = screen.getByLabelText('Public profile contact button preview');
      expect(chipGrid.className).toContain('grid-cols-2');
      expect(chipGrid.className).toContain('xs:grid-cols-3');

      fireEvent.click(screen.getByRole('button', { name: /set category & opening hours/i }));
      expect(
        screen.getByRole('dialog', { name: 'Category and opening hours' }),
      ).toBeInTheDocument();
    });
  });
});
