import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { GroupDto } from '@social/types';
import { GroupDetailsPanel } from '@/components/groups/group-details-panel';

let mockCurrentUser = {
  id: 'u1',
  username: 'alice',
  displayName: 'Alice Wonder',
  avatar: null,
};

const upsertGroupConversationMock = vi.fn();
const removeGroupConversationMock = vi.fn();

vi.mock('@/providers/message-request-provider', () => ({
  useMessageRequests: () => ({
    currentUser: mockCurrentUser,
    acceptedChats: [
      {
        id: 'conv-1',
        pairKey: 'u1::u2',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        unreadBy: [],
      },
      {
        id: 'conv-2',
        pairKey: 'u1::u3',
        participants: [
          { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null },
          { id: 'u3', username: 'charlie', displayName: 'Charlie Park', avatar: null },
        ],
        createdAt: new Date().toISOString(),
        unreadBy: [],
      },
    ],
    getPeerForChat: (chat: any) => chat.participants[1],
    upsertGroupConversation: upsertGroupConversationMock,
    removeGroupConversation: removeGroupConversationMock,
  }),
}));

const updateMock = vi.fn();
const addMembersMock = vi.fn();
const removeMemberMock = vi.fn();
const updateRoleMock = vi.fn();
const leaveMock = vi.fn();
const deleteMock = vi.fn();

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    groups: {
      update: (...args: any[]) => updateMock(...args),
      addMembers: (...args: any[]) => addMembersMock(...args),
      removeMember: (...args: any[]) => removeMemberMock(...args),
      updateMemberRole: (...args: any[]) => updateRoleMock(...args),
      leave: (...args: any[]) => leaveMock(...args),
      delete: (...args: any[]) => deleteMock(...args),
    },
    storage: {
      uploadFile: vi.fn(),
    },
  },
}));

const BASE_GROUP: GroupDto = {
  id: 'grp-1',
  name: 'Architecture Group',
  description: 'Discussing organic structures',
  imageUrl: null,
  isPrivate: false,
  creatorId: 'u1',
  memberCount: 2,
  isMember: true,
  conversationId: 'gc-1',
  lastMessage: 'Hello guys',
  lastMessageAt: '2026-12-23T12:00:00.000Z',
  lastMessageSenderId: 'u2',
  createdAt: '2026-12-20T12:00:00.000Z',
  updatedAt: '2026-12-23T12:00:00.000Z',
  members: [
    {
      id: 'm1',
      groupId: 'grp-1',
      userId: 'u1',
      role: 'ADMIN',
      joinedAt: '2026-12-20T12:00:00.000Z',
      user: { id: 'u1', username: 'alice', displayName: 'Alice Wonder', avatar: null, isOnline: true },
    },
    {
      id: 'm2',
      groupId: 'grp-1',
      userId: 'u2',
      role: 'MEMBER',
      joinedAt: '2026-12-21T12:00:00.000Z',
      user: { id: 'u2', username: 'bob', displayName: 'Bob Builder', avatar: null, isOnline: false },
    },
  ],
};

describe('GroupDetailsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCurrentUser = {
      id: 'u1',
      username: 'alice',
      displayName: 'Alice Wonder',
      avatar: null,
    };
  });

  it('renders group profile, member search, creator controls, and allows editing info', async () => {
    const updatedGroup = { ...BASE_GROUP, name: 'Arch Studio', description: 'Updated desc' };
    updateMock.mockResolvedValue({ success: true, data: updatedGroup });
    const onGroupUpdated = vi.fn();

    render(
      <GroupDetailsPanel
        group={BASE_GROUP}
        mode="panel"
        onGroupUpdated={onGroupUpdated}
        onLeftGroup={vi.fn()}
        onDeletedGroup={vi.fn()}
      />,
    );

    expect(screen.getByText('Architecture Group')).toBeTruthy();
    expect(screen.getByText('Discussing organic structures')).toBeTruthy();
    expect(screen.getByText('Creator')).toBeTruthy();
    expect(screen.getByTitle('Online')).toBeTruthy();

    // Filter members
    fireEvent.change(screen.getByLabelText('Search members'), { target: { value: 'Bob' } });
    expect(screen.getByText('Bob Builder')).toBeTruthy();
    expect(screen.queryByText('@alice')).toBeNull();
    fireEvent.click(screen.getByLabelText('Clear member search'));

    // Edit group info
    fireEvent.click(screen.getByLabelText('Edit group info'));
    fireEvent.change(screen.getByLabelText('Edit group name'), { target: { value: 'Arch Studio' } });
    fireEvent.change(screen.getByLabelText('Edit group description'), { target: { value: 'Updated desc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateMock).toHaveBeenCalledWith('grp-1', {
        name: 'Arch Studio',
        description: 'Updated desc',
      });
      expect(onGroupUpdated).toHaveBeenCalledWith(updatedGroup);
    });
  });

  it('hides admin/creator management controls from regular members', () => {
    mockCurrentUser = {
      id: 'u2',
      username: 'bob',
      displayName: 'Bob Builder',
      avatar: null,
    };

    render(
      <GroupDetailsPanel
        group={BASE_GROUP}
        mode="panel"
        onGroupUpdated={vi.fn()}
        onLeftGroup={vi.fn()}
        onDeletedGroup={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText('Edit group info')).toBeNull();
    expect(screen.queryByLabelText('Change group photo')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add members/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete Group/i })).toBeNull();
    expect(screen.getByRole('button', { name: /Leave Group/i })).toBeTruthy();
  });

  it('shows only non-member accepted chat connections in Add Members modal and confirms delete', async () => {
    addMembersMock.mockResolvedValue({ success: true, data: { ...BASE_GROUP, memberCount: 3 } });
    deleteMock.mockResolvedValue({ success: true, data: { deleted: true, groupId: 'grp-1' } });
    const onDeletedGroup = vi.fn();

    render(
      <GroupDetailsPanel
        group={BASE_GROUP}
        mode="panel"
        onGroupUpdated={vi.fn()}
        onLeftGroup={vi.fn()}
        onDeletedGroup={onDeletedGroup}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Add members/i }));
    expect(screen.getByText('Charlie Park')).toBeTruthy();

    fireEvent.click(screen.getByText('Charlie Park'));
    fireEvent.click(screen.getByRole('button', { name: 'Add (1)' }));

    await waitFor(() => {
      expect(addMembersMock).toHaveBeenCalledWith('grp-1', ['u3']);
    });

    // Confirm delete requires two clicks
    fireEvent.click(screen.getByRole('button', { name: 'Delete Group' }));
    expect(deleteMock).not.toHaveBeenCalled();

    const confirmButtons = screen.getAllByRole('button', { name: 'Delete Group' });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => {
      expect(deleteMock).toHaveBeenCalledWith('grp-1');
      expect(onDeletedGroup).toHaveBeenCalledWith('grp-1');
    });
  });
});
