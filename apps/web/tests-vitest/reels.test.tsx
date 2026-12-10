// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ReelsFeedClient } from '@/components/reels/reels-feed-client';
import { formatReelCount, INITIAL_REELS } from '@/lib/reels-data';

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

describe('Reels Page & Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('formats reel engagement counts cleanly', () => {
    expect(formatReelCount(51)).toBe('51');
    expect(formatReelCount(823_000)).toBe('823k');
    expect(formatReelCount(1_500_000)).toBe('1.5m');
    expect(formatReelCount(2_000_000)).toBe('2m');
  });

  it('renders the Reels header, camera link, creator metadata, and action rail', () => {
    render(<ReelsFeedClient initialReels={INITIAL_REELS} />);

    expect(screen.getByRole('heading', { name: 'Reels' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create new reel' })).toHaveAttribute(
      'href',
      '/create?tab=reels',
    );
    expect(screen.getByText('eloears')).toBeInTheDocument();
    expect(screen.getByText('823k')).toBeInTheDocument();
    expect(screen.getByText('51')).toBeInTheDocument();
    expect(screen.getByText('Wiz Kid · Essence (feat. Tems)')).toBeInTheDocument();
  });

  it('toggles like, follow, and caption expansion on the active reel', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    const likeBtn = screen.getByRole('button', { name: 'Like reel' });
    expect(likeBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(likeBtn);
    expect(screen.getByRole('button', { name: 'Unlike reel' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const followBtn = screen.getByRole('button', { name: 'Follow' });
    expect(followBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(followBtn);
    expect(screen.getByRole('button', { name: 'Following' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const moreBtn = screen.getByRole('button', { name: '...more' });
    fireEvent.click(moreBtn);
    expect(screen.getByRole('button', { name: 'less' })).toBeInTheDocument();
  });

  it('opens the comments drawer and posts a new comment', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Comments (51)' }));
    expect(screen.getByRole('dialog', { name: 'Reel comments' })).toBeInTheDocument();
    expect(screen.getByText('Comments (51)')).toBeInTheDocument();

    const input = screen.getByPlaceholderText('Add a comment for @eloears...');
    fireEvent.change(input, { target: { value: 'Love this warm minimal shot!' } });
    fireEvent.submit(input.closest('form')!);

    expect(screen.getByText('Love this warm minimal shot!')).toBeInTheDocument();
    expect(screen.getByText('Comments (52)')).toBeInTheDocument();
  });

  it('opens the more options sheet and removes a reel via Not interested', () => {
    render(<ReelsFeedClient initialReels={[INITIAL_REELS[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: 'More reel options' }));
    expect(screen.getByRole('dialog', { name: 'Reel options' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Not interested' }));
    expect(screen.getByText('No more reels right now')).toBeInTheDocument();
  });
});
