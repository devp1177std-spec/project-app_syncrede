import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Spinner } from '@/components/ui/spinner';
import {
  PageLoader,
  SectionLoader,
  InlineLoader,
  ButtonLoader,
  InfiniteScrollLoader,
  TableSkeleton,
  CardGridSkeleton,
} from '@/components/ui/loader';
import { AdminErrorState, AdminRefreshingBadge } from '@/components/admin/admin-states';
import { NavigationProvider, NavigationOverlay } from '@/providers/navigation-provider';
import AdminOverviewPage from '@/app/admin/page';
import AdminUsersPage from '@/app/admin/users/page';
import AdminReportsPage from '@/app/admin/reports/page';
import AdminRecommendationsPage from '@/app/admin/recommendations/page';

const mockGetStats = vi.fn();
const mockListUsers = vi.fn();
const mockListReports = vi.fn();
const mockReviewReport = vi.fn();
const mockFetchApi = vi.fn();

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

let mockPathname = '/admin';
vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/api-client', () => ({
  fetchApi: (...args: unknown[]) => mockFetchApi(...args),
  apiClient: {
    admin: {
      getStats: (...args: unknown[]) => mockGetStats(...args),
      listUsers: (...args: unknown[]) => mockListUsers(...args),
      createUser: vi.fn(),
      updateUser: vi.fn(),
      deleteUser: vi.fn(),
    },
    reports: {
      list: (...args: unknown[]) => mockListReports(...args),
      review: (...args: unknown[]) => mockReviewReport(...args),
    },
  },
}));

function renderWithQuery(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return {
    queryClient,
    ...render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>),
  };
}

describe('Core loading UI primitives', () => {
  it('renders Spinner with indigo tone and accessible label', () => {
    render(<Spinner size="md" tone="indigo" label="Loading dashboard" />);
    const status = screen.getByRole('status', { name: 'Loading dashboard' });
    expect(status).toBeInTheDocument();
  });

  it('renders PageLoader, SectionLoader, InlineLoader, and ButtonLoader', () => {
    render(
      <div>
        <PageLoader label="Loading page..." spinnerTone="indigo" />
        <SectionLoader label="Loading section..." />
        <InlineLoader label="Syncing..." />
        <ButtonLoader label="Saving..." />
      </div>,
    );
    expect(screen.getByText('Loading page...')).toBeInTheDocument();
    expect(screen.getByText('Loading section...')).toBeInTheDocument();
    expect(screen.getByText('Syncing...')).toBeInTheDocument();
    expect(screen.getByText('Saving...')).toBeInTheDocument();
  });

  it('renders InfiniteScrollLoader loading, load-more, and end states', () => {
    const onLoadMore = vi.fn();
    const { rerender } = render(
      <InfiniteScrollLoader isLoading loadingLabel="Loading more posts..." />,
    );
    expect(screen.getByText('Loading more posts...')).toBeInTheDocument();

    rerender(
      <InfiniteScrollLoader
        isLoading={false}
        hasMore
        loadMoreLabel="Load more"
        onLoadMore={onLoadMore}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(
      <InfiniteScrollLoader
        isLoading={false}
        hasMore={false}
        endContent={<span>All caught up</span>}
      />,
    );
    expect(screen.getByText('All caught up')).toBeInTheDocument();
  });

  it('renders TableSkeleton and CardGridSkeleton with status roles', () => {
    render(
      <div>
        <TableSkeleton rows={3} columns={4} />
        <CardGridSkeleton count={3} />
      </div>,
    );
    expect(screen.getByRole('status', { name: 'Loading table data' })).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading items' })).toBeInTheDocument();
  });

  it('renders AdminErrorState with retry button and AdminRefreshingBadge', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <div>
        <AdminErrorState title="Boom" message="Network error" onRetry={onRetry} />
        <AdminRefreshingBadge show />
      </div>,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Refreshing...')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<AdminRefreshingBadge show={false} />);
    expect(screen.queryByText('Refreshing...')).not.toBeInTheDocument();
  });
});

describe('Admin dashboard loading, error, empty, and mutation states', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('AdminOverviewPage shows KPI skeleton on initial load then renders stats and supports retry', async () => {
    let resolveStats!: (val: any) => void;
    mockGetStats.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveStats = resolve;
        }),
    );

    renderWithQuery(<AdminOverviewPage />);
    expect(screen.getByRole('status', { name: 'Loading items' })).toBeInTheDocument();

    resolveStats({
      success: true,
      data: {
        totalUsers: 120,
        newUsersLast7Days: 14,
        totalPosts: 450,
        activeStories: 9,
        activeLiveStreams: 2,
        pendingReports: 3,
        pendingVerifications: 1,
      },
    });

    expect(await screen.findByText('120')).toBeInTheDocument();
    expect(screen.getByText('450')).toBeInTheDocument();
  });

  it('AdminOverviewPage renders error state with retry button on failure', async () => {
    mockGetStats
      .mockResolvedValueOnce({ success: false, error: { message: 'Server down' } })
      .mockResolvedValueOnce({
        success: true,
        data: {
          totalUsers: 5,
          newUsersLast7Days: 1,
          totalPosts: 10,
          activeStories: 0,
          activeLiveStreams: 0,
          pendingReports: 0,
          pendingVerifications: 0,
        },
      });

    renderWithQuery(<AdminOverviewPage />);
    expect(await screen.findByText('Failed to load dashboard stats')).toBeInTheDocument();
    expect(screen.getByText('Server down')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('10')).toBeInTheDocument();
  });

  it('AdminUsersPage separates error state from empty state', async () => {
    mockListUsers.mockResolvedValueOnce({
      success: false,
      error: { message: 'Database unavailable' },
    });

    renderWithQuery(<AdminUsersPage />);
    expect(await screen.findByText('Failed to load users')).toBeInTheDocument();
    expect(screen.getByText('Database unavailable')).toBeInTheDocument();
    expect(screen.queryByText('No users match the current filters.')).not.toBeInTheDocument();
  });

  it('AdminReportsPage tracks pending state per row without disabling other rows', async () => {
    mockListReports.mockResolvedValue({
      success: true,
      data: {
        items: [
          {
            id: 'r1',
            targetType: 'POST',
            targetId: 'p1',
            reason: 'Spam',
            details: '',
            status: 'PENDING',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'r2',
            targetType: 'POST',
            targetId: 'p2',
            reason: 'Harassment',
            details: '',
            status: 'PENDING',
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    let resolveReview!: (val: any) => void;
    mockReviewReport.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveReview = resolve;
        }),
    );

    renderWithQuery(<AdminReportsPage />);
    await screen.findByText('Spam');

    const dismissButtons = screen.getAllByRole('button', { name: 'Dismiss' });
    expect(dismissButtons).toHaveLength(2);

    fireEvent.click(dismissButtons[0]);

    await waitFor(() => {
      expect(dismissButtons[0]).toBeDisabled();
    });
    expect(dismissButtons[1]).not.toBeDisabled();

    resolveReview({ success: true, data: {} });
    await waitFor(() => {
      expect(dismissButtons[0]).not.toBeDisabled();
    });
  });

  it('AdminRecommendationsPage loads tabs via React Query and shows error + retry', async () => {
    mockFetchApi
      .mockResolvedValueOnce({ success: false, error: { message: 'Analytics timeout' } })
      .mockResolvedValueOnce({
        success: true,
        data: {
          dau: 42,
          views: 1000,
          likes: 200,
          comments: 30,
          saves: 15,
          shares: 8,
          avgWatchPct: 65,
          hides: 2,
          retention7dPct: 48,
        },
      });

    renderWithQuery(<AdminRecommendationsPage />);
    expect(await screen.findByText('Failed to load analytics')).toBeInTheDocument();
    expect(screen.getByText('Analytics timeout')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.getByText('1000')).toBeInTheDocument();
  });
});

describe('NavigationOverlay between pages', () => {
  it('shows the loading overlay on internal link click and hides it when pathname changes', async () => {
    mockPathname = '/admin';
    const { rerender } = render(
      <NavigationProvider>
        <a
          href="/admin/users"
          onClick={(e) => e.preventDefault()}
        >
          Go to Users
        </a>
        <NavigationOverlay label="Loading page..." spinnerTone="indigo" />
      </NavigationProvider>,
    );

    expect(screen.queryByTestId('navigation-overlay')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Go to Users' }));
    expect(screen.getByTestId('navigation-overlay')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Loading page...' })).toBeInTheDocument();

    mockPathname = '/admin/users';
    rerender(
      <NavigationProvider>
        <a
          href="/admin/users"
          onClick={(e) => e.preventDefault()}
        >
          Go to Users
        </a>
        <NavigationOverlay label="Loading page..." spinnerTone="indigo" />
      </NavigationProvider>,
    );

    await waitFor(() => {
      expect(screen.queryByTestId('navigation-overlay')).not.toBeInTheDocument();
    });
  });
});
