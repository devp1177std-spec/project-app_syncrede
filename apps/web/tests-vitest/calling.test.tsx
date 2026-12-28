import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { CallDto } from '@social/types';
import { CallMessage } from '@/components/chat/call-message';
import { IncomingCallBanner } from '@/components/call/incoming-call-banner';
import { formatCallDuration } from '@/components/call/call-utils';

const sampleCall = (overrides: Partial<CallDto> = {}): CallDto => ({
  id: 'call_1',
  conversationId: 'conv_1',
  callerId: 'user_a',
  recipientId: 'user_b',
  type: 'VOICE',
  status: 'ENDED',
  roomName: 'room_1',
  provider: 'livekit',
  startedAt: '2026-12-24T06:00:00Z',
  answeredAt: '2026-12-24T06:00:05Z',
  endedAt: '2026-12-24T06:01:10Z',
  durationSec: 65,
  createdAt: '2026-12-24T06:00:00Z',
  caller: { id: 'user_a', username: 'alice', displayName: 'Alice', avatar: null },
  recipient: { id: 'user_b', username: 'bob', displayName: 'Bob', avatar: null },
  ...overrides,
});

describe('Calling UI components', () => {
  it('formats call durations properly', () => {
    expect(formatCallDuration(0)).toBe('00:00');
    expect(formatCallDuration(65)).toBe('01:05');
    expect(formatCallDuration(3661)).toBe('1:01:01');
  });

  it('renders CallMessage for completed and missed calls', () => {
    const { rerender } = render(<CallMessage call={sampleCall()} isMe={true} />);
    expect(screen.getByText(/Outgoing voice call/i)).toBeInTheDocument();
    expect(screen.getByText('01:05')).toBeInTheDocument();

    rerender(
      <CallMessage
        call={sampleCall({ type: 'VIDEO', status: 'MISSED', durationSec: null })}
        isMe={false}
      />,
    );
    expect(screen.getByText(/Missed video call/i)).toBeInTheDocument();
  });

  it('renders IncomingCallBanner and triggers accept/decline', () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();

    render(
      <IncomingCallBanner
        caller={{ id: 'user_a', username: 'alice', displayName: 'Alice', avatar: null }}
        callType="VIDEO"
        onAccept={onAccept}
        onDecline={onDecline}
      />,
    );

    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText(/Incoming video call/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Accept call/i }));
    fireEvent.click(screen.getByRole('button', { name: /Decline call/i }));

    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).toHaveBeenCalledTimes(1);
  });
});
