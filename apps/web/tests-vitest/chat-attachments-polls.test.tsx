import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AttachmentMenu } from '@/components/chat/attachment-menu';
import { EmojiPicker } from '@/components/chat/emoji-picker';
import { PollMessage } from '@/components/chat/poll-message';
import { PollCreator } from '@/components/chat/poll-creator';
import { LocationPicker } from '@/components/chat/location-picker';
import { LocationMessage } from '@/components/chat/location-message';
import {
  buildGoogleMapsUrl,
  formatCoordinates,
  formatDuration,
  formatFileSize,
  isEmojiOnly,
} from '@/lib/chat-media';

describe('chat-media helpers', () => {
  it('detects emoji-only messages accurately', () => {
    expect(isEmojiOnly('😀')).toBe(true);
    expect(isEmojiOnly('🔥🎉')).toBe(true);
    expect(isEmojiOnly('Hello 😀')).toBe(false);
    expect(isEmojiOnly('')).toBe(false);
  });

  it('formats file sizes and durations', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatDuration(65000)).toBe('1:05');
    expect(formatDuration(9, true)).toBe('0:09');
  });
});

describe('AttachmentMenu', () => {
  it('renders all 5 attachment options and invokes onSelect', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<AttachmentMenu isOpen onClose={onClose} onSelect={onSelect} />);

    expect(screen.getByText('Photos & Videos')).toBeInTheDocument();
    expect(screen.getByText('Documents')).toBeInTheDocument();
    expect(screen.getByText('Audio')).toBeInTheDocument();
    expect(screen.getByText('Poll')).toBeInTheDocument();
    expect(screen.getByText('Voice Message')).toBeInTheDocument();
    expect(screen.getByText('Location')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Poll'));
    expect(onSelect).toHaveBeenCalledWith('poll');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('EmojiPicker', () => {
  it('filters emojis by search query and emits selection', () => {
    const onSelect = vi.fn();
    render(<EmojiPicker isOpen onClose={vi.fn()} onSelect={onSelect} />);

    const searchInput = screen.getByPlaceholderText('Search emojis...');
    fireEvent.change(searchInput, { target: { value: 'rocket' } });

    const rocketBtn = screen.getByRole('button', { name: 'rocket' });
    fireEvent.click(rocketBtn);
    expect(onSelect).toHaveBeenCalledWith('🚀');
  });
});

describe('PollMessage', () => {
  it('renders live counts/percentages and calls onVote on option click', () => {
    const onVote = vi.fn().mockResolvedValue(undefined);
    render(
      <PollMessage
        isMe={false}
        onVote={onVote}
        poll={{
          id: 'poll_1',
          question: 'Where should we meet?',
          allowMultiple: false,
          showResults: true,
          allowVoteChange: true,
          totalVotes: 2,
          totalVoters: 2,
          options: [
            { id: 'opt_1', text: 'Cafe', order: 0, voteCount: 1, percentage: 50 },
            { id: 'opt_2', text: 'Park', order: 1, voteCount: 1, percentage: 50 },
          ],
          userVotedOptionIds: [],
        }}
      />,
    );

    expect(screen.getByText('Where should we meet?')).toBeInTheDocument();
    expect(screen.getAllByText('1 (50%)').length).toBe(2);

    fireEvent.click(screen.getByText('Cafe'));
    expect(onVote).toHaveBeenCalledWith('poll_1', ['opt_1']);
  });
});

describe('PollCreator', () => {
  it('allows adding options and submitting a valid poll', async () => {
    const onSubmit = vi.fn();
    render(<PollCreator isOpen onClose={vi.fn()} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByPlaceholderText('Ask a question...'), {
      target: { value: 'Best framework?' },
    });
    fireEvent.change(screen.getByPlaceholderText('Option 1'), {
      target: { value: 'Next.js' },
    });
    fireEvent.change(screen.getByPlaceholderText('Option 2'), {
      target: { value: 'NestJS' },
    });
    fireEvent.click(screen.getByText('Add option'));
    fireEvent.change(screen.getByPlaceholderText('Option 3'), {
      target: { value: 'Both' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Poll' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        question: 'Best framework?',
        options: ['Next.js', 'NestJS', 'Both'],
        allowMultiple: false,
        showResults: true,
        allowVoteChange: true,
      }),
    );
  });
});

describe('Location sharing', () => {
  it('formats coordinates and Google Maps links', () => {
    expect(formatCoordinates(37.774929, -122.419416)).toBe('37.77493, -122.41942');
    expect(buildGoogleMapsUrl(37.7749, -122.4194)).toContain('google.com/maps?q=');
  });

  it('renders LocationMessage with label, address, coordinates, and map link', () => {
    render(
      <LocationMessage
        isMe={false}
        location={{
          latitude: 37.7749,
          longitude: -122.4194,
          label: 'Coffee Shop',
          address: '123 Market St, SF',
        }}
      />,
    );

    expect(screen.getByText('Coffee Shop')).toBeInTheDocument();
    expect(screen.getByText('123 Market St, SF')).toBeInTheDocument();
    expect(screen.getByText('37.77490, -122.41940')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Maps' })).toHaveAttribute(
      'href',
      expect.stringContaining('google.com/maps'),
    );
  });

  it('submits valid coordinates from LocationPicker', () => {
    const onSubmit = vi.fn();
    render(<LocationPicker isOpen onClose={vi.fn()} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByPlaceholderText('e.g. 37.7749'), {
      target: { value: '37.7749' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. -122.4194'), {
      target: { value: '-122.4194' },
    });
    fireEvent.change(screen.getByPlaceholderText('e.g. Coffee Shop, Main Gate'), {
      target: { value: 'Downtown Plaza' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Share Location' }));
    expect(onSubmit).toHaveBeenCalledWith({
      latitude: 37.7749,
      longitude: -122.4194,
      label: 'Downtown Plaza',
      address: null,
    });
  });
});
