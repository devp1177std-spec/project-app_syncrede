import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { GroupCallDto, GroupMemberDto } from '@social/types';
import { GroupCallMemberSelectModal } from '@/components/call/group-call-member-select-modal';
import { GroupIncomingCallBanner } from '@/components/call/group-incoming-call-banner';
import { ActiveGroupCallBanner } from '@/components/call/active-group-call-banner';
import { FloatingCallWidget } from '@/components/call/floating-call-widget';
import { CallMessage } from '@/components/chat/call-message';

const mockMembers: GroupMemberDto[] = [
  {
    id: 'm1',
    groupId: 'grp_1',
    userId: 'u_me',
    role: 'ADMIN',
    joinedAt: '2026-12-24T00:00:00Z',
    user: { id: 'u_me', username: 'alice', displayName: 'Alice', avatar: null, isOnline: true },
  },
  {
    id: 'm2',
    groupId: 'grp_1',
    userId: 'u_bob',
    role: 'MEMBER',
    joinedAt: '2026-12-24T00:00:00Z',
    user: { id: 'u_bob', username: 'bob', displayName: 'Bob', avatar: null, isOnline: true },
  },
  {
    id: 'm3',
    groupId: 'grp_1',
    userId: 'u_carol',
    role: 'MEMBER',
    joinedAt: '2026-12-24T00:00:00Z',
    user: { id: 'u_carol', username: 'carol', displayName: 'Carol', avatar: null, isOnline: false },
  },
];

const mockGroupCall: GroupCallDto = {
  id: 'gcall_1',
  groupId: 'grp_1',
  conversationId: 'gconv_1',
  initiatorId: 'u_me',
  type: 'VIDEO',
  status: 'ACTIVE',
  roomName: 'gcall_room_1',
  provider: 'livekit',
  endReason: null,
  startedAt: '2026-12-24T09:00:00Z',
  activatedAt: '2026-12-24T09:00:05Z',
  endedAt: null,
  durationSec: 125,
  createdAt: '2026-12-24T09:00:00Z',
  group: { id: 'grp_1', name: 'Weekend Crew', imageUrl: null },
  initiator: { id: 'u_me', username: 'alice', displayName: 'Alice', avatar: null },
  participants: [
    {
      id: 'p1',
      callId: 'gcall_1',
      userId: 'u_me',
      status: 'JOINED',
      isMuted: false,
      isCameraOn: true,
      invitedAt: '2026-12-24T09:00:00Z',
      user: { id: 'u_me', username: 'alice', displayName: 'Alice', avatar: null },
    },
    {
      id: 'p2',
      callId: 'gcall_1',
      userId: 'u_bob',
      status: 'JOINED',
      isMuted: true,
      isCameraOn: false,
      invitedAt: '2026-12-24T09:00:00Z',
      user: { id: 'u_bob', username: 'bob', displayName: 'Bob', avatar: null },
    },
  ],
  activeParticipantCount: 2,
};

describe('Group Calling Components', () => {
  it('allows selecting specific group members before starting a call', () => {
    const onStart = vi.fn();
    render(
      <GroupCallMemberSelectModal
        groupName="Weekend Crew"
        callType="VIDEO"
        members={mockMembers}
        currentUserId="u_me"
        onStart={onStart}
        onClose={() => {}}
      />,
    );

    const startBtn = screen.getByRole('button', { name: /Call/i });
    expect(startBtn).toBeDisabled();

    fireEvent.click(screen.getByText('Bob'));
    expect(startBtn).not.toBeDisabled();
    fireEvent.click(startBtn);
    expect(onStart).toHaveBeenCalledWith(['u_bob']);
  });

  it('renders incoming group call notification with accept and decline actions', () => {
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(
      <GroupIncomingCallBanner call={mockGroupCall} onAccept={onAccept} onDecline={onDecline} />,
    );

    expect(screen.getByText('Weekend Crew')).toBeInTheDocument();
    expect(screen.getByText(/Alice started a video call/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Accept group call/i }));
    fireEvent.click(screen.getByRole('button', { name: /Decline group call/i }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).toHaveBeenCalledTimes(1);
  });

  it('renders active group call banner with count and Join/Return state', () => {
    const onJoin = vi.fn();
    const { rerender } = render(
      <ActiveGroupCallBanner
        call={mockGroupCall}
        isJoined={false}
        isBusyElsewhere={false}
        onJoinOrReturn={onJoin}
      />,
    );

    expect(screen.getByText(/2 participants in call/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(onJoin).toHaveBeenCalledTimes(1);

    rerender(
      <ActiveGroupCallBanner
        call={mockGroupCall}
        isJoined={true}
        isBusyElsewhere={false}
        onJoinOrReturn={onJoin}
      />,
    );
    expect(screen.getByRole('button', { name: 'Return' })).toBeInTheDocument();
  });

  it('renders minimized floating call widget with mute, expand, and leave controls', () => {
    const onToggleMute = vi.fn();
    const onExpand = vi.fn();
    const onLeave = vi.fn();
    render(
      <FloatingCallWidget
        call={mockGroupCall}
        durationSec={125}
        participantCount={2}
        isMuted={false}
        onToggleMute={onToggleMute}
        onExpand={onExpand}
        onLeave={onLeave}
      />,
    );

    expect(screen.getByText('02:05')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Mute microphone/i }));
    fireEvent.click(screen.getByRole('button', { name: /Expand call/i }));
    fireEvent.click(screen.getByRole('button', { name: /Leave call/i }));
    expect(onToggleMute).toHaveBeenCalledTimes(1);
    expect(onExpand).toHaveBeenCalledTimes(1);
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('renders group call history message summary', () => {
    render(<CallMessage groupCall={mockGroupCall} isMe={false} />);
    expect(screen.getByText('Group video call')).toBeInTheDocument();
    expect(screen.getByText('02:05 · 2 invited')).toBeInTheDocument();
  });
});
