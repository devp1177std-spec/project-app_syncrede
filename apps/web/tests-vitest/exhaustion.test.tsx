// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FeedExhaustionBanner } from '@/components/feed-exhaustion-banner';
import {
  DEFAULT_EXHAUSTION_FILTERS,
  RecExhaustionAlerts,
} from '@/components/admin/rec-exhaustion-alerts';
import type { ExhaustionInfoDto } from '@social/types';

vi.mock('next/link', () => ({
  __esModule: true,
  default: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe('FeedExhaustionBanner & Admin RecExhaustionAlerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Home related exhaustion message and triggers continue callback', () => {
    const onContinue = vi.fn();
    const info: ExhaustionInfoDto = {
      type: 'RELATED_CONTENT_FINISHED',
      level: 'CANDIDATE_POOL_LOW',
      surface: 'HOME',
      feedType: 'ALL',
      batchId: 'b_1',
      message: "You've viewed all eligible posts related to Sports.",
      exhaustedTopics: [{ id: 't1', slug: 'sports', name: 'Sports', available: 4, remaining: 0 }],
      exhaustedHashtags: ['cricket'],
      remainingRelatedCount: 0,
      remainingPoolCount: 0,
      remainingEligibleCount: 9,
      canContinueWithRemaining: true,
    };

    render(
      <FeedExhaustionBanner
        variant="home"
        exhaustion={info}
        onContinueRemaining={onContinue}
      />,
    );

    expect(screen.getByText('Related content finished')).toBeTruthy();
    expect(screen.getByText("You've viewed all eligible posts related to Sports.")).toBeTruthy();
    const btn = screen.getByRole('button', { name: /Continue with remaining contents/i });
    fireEvent.click(btn);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('renders Reels exhaustion slide and hides CTA when all content finished', () => {
    const info: ExhaustionInfoDto = {
      type: 'ALL_CONTENT_FINISHED',
      level: 'GLOBAL_EXHAUSTED',
      surface: 'REELS',
      feedType: 'REEL',
      batchId: 'b_2',
      message: "You've finished all available Reels for now.",
      exhaustedTopics: [],
      exhaustedHashtags: [],
      remainingRelatedCount: 0,
      remainingPoolCount: 0,
      remainingEligibleCount: 0,
      canContinueWithRemaining: false,
    };

    render(<FeedExhaustionBanner variant="reels" exhaustion={info} />);

    expect(screen.getByText('All available Reels finished')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: /Continue with remaining Reels/i }),
    ).toBeNull();
  });

  it('renders admin exhaustion summary, continuation status, and filter controls', async () => {
    const onFiltersChange = vi.fn();
    render(
      <RecExhaustionAlerts
        alerts={[
          {
            id: 'b_1',
            batchId: 'b_1',
            userId: 'u_1',
            username: 'sports_tester',
            surface: 'REELS',
            feedType: 'REEL',
            exhaustionLevel: 'CANDIDATE_POOL_LOW',
            exhaustionType: 'RELATED_REELS_FINISHED',
            exhaustionMessage: "You've watched all eligible Reels related to Sports.",
            exhaustedCategory: 'Sports',
            continuedAt: '2026-12-26T10:05:00.000Z',
            continuedStatus: 'LOADED',
            loadedAfterContinueCount: 5,
            remainingEligibleCount: 12,
            ts: '2026-12-26T10:00:00.000Z',
          },
        ]}
        summary={{
          totalEvents: 1,
          bySurface: { HOME: 0, REELS: 1 },
          byType: {
            NONE: 0,
            RELATED_CONTENT_FINISHED: 0,
            RELATED_REELS_FINISHED: 1,
            CANDIDATE_POOL_EXHAUSTED: 0,
            ALL_CONTENT_FINISHED: 0,
          },
          topCategories: [{ category: 'Sports', count: 1 }],
          continuedCount: 1,
          continueRatePct: 100,
          loadedSuccessCount: 1,
          loadedSuccessRatePct: 100,
          emptyAfterContinueCount: 0,
          failedAfterContinueCount: 0,
        }}
        filters={DEFAULT_EXHAUSTION_FILTERS}
        onFiltersChange={onFiltersChange}
      />,
    );

    expect(screen.getByText(/You've watched all eligible Reels related to Sports\./i)).toBeTruthy();
    expect(screen.getByText(/Continued · Loaded \+5/i)).toBeTruthy();
    expect(screen.getByText('@sports_tester')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Filter by surface'), {
      target: { value: 'REELS' },
    });
    await waitFor(() =>
      expect(onFiltersChange).toHaveBeenCalledWith(
        expect.objectContaining({ surface: 'REELS' }),
      ),
    );
  });
});
