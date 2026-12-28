import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SocketEvents } from '@social/types';
import {
  MessageRequestProvider,
  useMessageRequests,
} from '@/providers/message-request-provider';
import { MessageRequestNotifications } from '@/components/message-request-notifications';
import { ProfileActions } from '@/components/profile/profile-actions';

type Handler = (...args: any[]) => void;

const socketHandlers = new Map<string, Set<Handler>>();
const mockSocket = {
  on: (event: string, cb: Handler) => {
    if (!socketHandlers.has(event)) socketHandlers.set(event, new Set());
    socketHandlers.get(event)!.add(cb);
  },
  off: (event: string, cb: Handler) => {
    socketHandlers.get(event)?.delete(cb);
  },
  emit: (event: string, payload: any) => {
    socketHandlers.get(event)?.forEach((cb) => cb(payload));
  },
};

let mockCurrentUser = {
  id: 'user_alice',
  name: 'Alice Wonder',
  email: 'alice@example.com',
  username: 'alice',
  avatarUrl: '/images/avatars/avatar-anna.jpg',
  isVerified: false,
  createdAt: new Date().toISOString(),
};

vi.mock('@/providers/auth-provider', () => ({
  useAuth: () => ({
    user: mockCurrentUser,
    isLoading: false,
  }),
}));

vi.mock('@/providers/socket-provider', () => ({
  useSocket: () => ({
    socket: mockSocket,
    isConnected: true,
  }),
}));

const sendRequestMock = vi.fn();
const getPendingRequestsMock = vi.fn();
const getStatusWithUserMock = vi.fn();
const acceptRequestMock = vi.fn();
const rejectRequestMock = vi.fn();
const getConversationsMock = vi.fn();
const getMessagesMock = vi.fn();
const sendMessageMock = vi.fn();

vi.mock('@/lib/api-client', () => ({
  apiClient: {
    messages: {
      sendRequest: (...args: any[]) => sendRequestMock(...args),
      getPendingRequests: (...args: any[]) => getPendingRequestsMock(...args),
      getStatusWithUser: (...args: any[]) => getStatusWithUserMock(...args),
      acceptRequest: (...args: any[]) => acceptRequestMock(...args),
      rejectRequest: (...args: any[]) => rejectRequestMock(...args),
      getConversations: (...args: any[]) => getConversationsMock(...args),
      getMessages: (...args: any[]) => getMessagesMock(...args),
      sendMessage: (...args: any[]) => sendMessageMock(...args),
    },
  },
}));

const BOB_USER = {
  id: 'user_bob',
  username: 'bob',
  displayName: 'Bob Builder',
  avatar: '/images/avatars/avatar-daniel.jpg',
  isOnline: true,
};

const ALICE_PREVIEW = {
  id: 'user_alice',
  username: 'alice',
  displayName: 'Alice Wonder',
  avatar: '/images/avatars/avatar-anna.jpg',
  isOnline: true,
};

function ProfileHarness({ onMessage }: { onMessage: () => void }) {
  const { getRequestState, sendMessageRequest } = useMessageRequests();
  const state = getRequestState(BOB_USER);
  return (
    <ProfileActions
      isOwnProfile={false}
      isFollowing={false}
      postCount={10}
      activeTab="posts"
      messageRequestState={state}
      onTabChange={() => {}}
      onFollowToggle={() => {}}
      onMessage={onMessage}
      onSendMessageRequest={() => sendMessageRequest(BOB_USER)}
    />
  );
}

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

function ChatListHarness() {
  const { acceptedChats, getPeerForChat, getDirectMessages, sendDirectMessage } =
    useMessageRequests();
  return (
    <div>
      <div data-testid="chat-count">{acceptedChats.length}</div>
      {acceptedChats.map((chat) => {
        const peer = getPeerForChat(chat);
        const msgs = getDirectMessages(chat.pairKey);
        return (
          <div key={chat.id}>
            <span data-testid="chat-peer">{peer.displayName}</span>
            <span data-testid="chat-msg-count">{msgs.length}</span>
            <span data-testid="chat-unread-count">{chat.unreadCount ?? 0}</span>
            <button
              type="button"
              onClick={() => sendDirectMessage(chat.pairKey, 'Hey there!')}
            >
              Send Hi
            </button>
          </div>
        );
      })}
    </div>
  );
}

describe('Message Request System (API + Socket.IO)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketHandlers.clear();
    mockCurrentUser = {
      id: 'user_alice',
      name: 'Alice Wonder',
      email: 'alice@example.com',
      username: 'alice',
      avatarUrl: '/images/avatars/avatar-anna.jpg',
      isVerified: false,
      createdAt: new Date().toISOString(),
    };
    getPendingRequestsMock.mockResolvedValue({ success: true, data: [] });
    getConversationsMock.mockResolvedValue({ success: true, data: [] });
    getStatusWithUserMock.mockResolvedValue({ success: true, data: { status: 'none' } });
  });

  it('defaults to Message Request and transitions to disabled Requested after API response', async () => {
    sendRequestMock.mockResolvedValue({
      success: true,
      data: {
        id: 'req_1',
        pairKey: 'user_alice::user_bob',
        senderId: 'user_alice',
        recipientId: 'user_bob',
        sender: ALICE_PREVIEW,
        recipient: BOB_USER,
        status: 'pending',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });

    renderWithQuery(
      <MessageRequestProvider>
        <ProfileHarness onMessage={() => {}} />
      </MessageRequestProvider>,
    );

    const requestBtn = screen.getByRole('button', { name: 'Message Request' });
    fireEvent.click(requestBtn);

    await waitFor(() => {
      expect(sendRequestMock).toHaveBeenCalledWith('user_bob');
      const requestedBtn = screen.getByRole('button', { name: 'Requested' });
      expect((requestedBtn as HTMLButtonElement).disabled).toBe(true);
    });
  });

  it('delivers real-time side notification via socket and handles Reject', async () => {
    mockCurrentUser = {
      id: 'user_bob',
      name: 'Bob Builder',
      email: 'bob@example.com',
      username: 'bob',
      avatarUrl: '/images/avatars/avatar-daniel.jpg',
      isVerified: false,
      createdAt: new Date().toISOString(),
    };

    const incomingPayload = {
      id: 'req_2',
      pairKey: 'user_alice::user_bob',
      senderId: 'user_alice',
      recipientId: 'user_bob',
      sender: ALICE_PREVIEW,
      recipient: BOB_USER,
      status: 'pending',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    rejectRequestMock.mockResolvedValue({
      success: true,
      data: { ...incomingPayload, status: 'rejected' },
    });

    renderWithQuery(
      <MessageRequestProvider>
        <MessageRequestNotifications />
        <ChatListHarness />
      </MessageRequestProvider>,
    );

    // Backend emits message_request:new into user:user_bob
    mockSocket.emit(SocketEvents.MESSAGE_REQUEST_NEW, incomingPayload);

    await waitFor(() => {
      expect(screen.getByText('Alice Wonder')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Accept' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));

    await waitFor(() => {
      expect(rejectRequestMock).toHaveBeenCalledWith('req_2');
      expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    });
  });

  it('handles Accept via socket and unlocks Message button + Chats list + sending messages', async () => {
    const reqPayload = {
      id: 'req_3',
      pairKey: 'user_alice::user_bob',
      senderId: 'user_alice',
      recipientId: 'user_bob',
      sender: ALICE_PREVIEW,
      recipient: BOB_USER,
      status: 'accepted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const convPayload = {
      id: 'conv_3',
      pairKey: 'user_alice::user_bob',
      participants: [ALICE_PREVIEW, BOB_USER],
      createdAt: new Date().toISOString(),
      lastMessage: null,
      lastMessageAt: null,
    };

    sendMessageMock.mockResolvedValue({
      success: true,
      data: {
        id: 'dm_1',
        conversationId: 'conv_3',
        pairKey: 'user_alice::user_bob',
        senderId: 'user_alice',
        text: 'Hey there!',
        time: '11:10 AM',
        createdAt: new Date().toISOString(),
      },
    });

    const onMessage = vi.fn();
    renderWithQuery(
      <MessageRequestProvider>
        <ProfileHarness onMessage={onMessage} />
        <ChatListHarness />
      </MessageRequestProvider>,
    );

    mockSocket.emit(SocketEvents.MESSAGE_REQUEST_ACCEPTED, {
      request: reqPayload,
      conversation: convPayload,
    });

    await waitFor(() => {
      const msgBtn = screen.getByRole('button', { name: 'Message' });
      expect((msgBtn as HTMLButtonElement).disabled).toBe(false);
      expect(screen.getByTestId('chat-count').textContent).toBe('1');
      expect(screen.getByTestId('chat-peer').textContent).toBe('Bob Builder');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Send Hi' }));

    await waitFor(() => {
      expect(sendMessageMock).toHaveBeenCalledWith('user_alice::user_bob', 'Hey there!');
      expect(screen.getByTestId('chat-msg-count').textContent).toBe('1');
    });
  });

  it('deduplicates duplicate socket message events and syncs chat:read across tabs', async () => {
    const convPayload = {
      id: 'conv_sync',
      pairKey: 'user_alice::user_bob',
      participants: [ALICE_PREVIEW, BOB_USER],
      createdAt: '2026-12-24T10:00:00.000Z',
      lastMessage: null,
      lastMessageAt: null,
      hasUnread: false,
      unreadCount: 0,
    };
    getConversationsMock.mockResolvedValue({ success: true, data: [convPayload] });

    renderWithQuery(
      <MessageRequestProvider>
        <ChatListHarness />
      </MessageRequestProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('chat-count').textContent).toBe('1');
    });

    const msgPayload = {
      id: 'dm_dup_1',
      conversationId: 'conv_sync',
      pairKey: 'user_alice::user_bob',
      senderId: 'user_bob',
      text: 'Hello Alice',
      time: '10:01 AM',
      createdAt: '2026-12-24T10:01:00.000Z',
    };

    // Emit the same message twice
    mockSocket.emit(SocketEvents.NEW_MESSAGE, msgPayload);
    mockSocket.emit(SocketEvents.NEW_MESSAGE, msgPayload);

    await waitFor(() => {
      expect(screen.getByTestId('chat-msg-count').textContent).toBe('1');
      expect(screen.getByTestId('chat-unread-count').textContent).toBe('1');
    });

    // Simulate another tab marking the conversation read up to dm_dup_1
    mockSocket.emit(SocketEvents.CHAT_READ, {
      conversationId: 'conv_sync',
      pairKey: 'user_alice::user_bob',
      userId: 'user_alice',
      lastReadAt: '2026-12-24T10:01:00.000Z',
      lastReadMessageId: 'dm_dup_1',
      unreadCount: 0,
      hasUnread: false,
    });

    await waitFor(() => {
      expect(screen.getByTestId('chat-unread-count').textContent).toBe('0');
    });
  });
});
