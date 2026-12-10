import { WsException } from '@nestjs/websockets';
import { SocketEvents } from '@social/types';
import { RealtimeGateway } from './realtime.gateway';

describe('RealtimeGateway', () => {
  let gateway: RealtimeGateway;
  let mockAuthService: { verifyBearerToken: jest.Mock };
  let mockServer: { to: jest.Mock; emit: jest.Mock };
  let roomEmit: jest.Mock;
  let mockLiveHandler: {
    handleViewerJoin: jest.Mock;
    handleViewerHeartbeat: jest.Mock;
    handleViewerLeave: jest.Mock;
    handleLiveComment: jest.Mock;
  };

  beforeEach(() => {
    mockAuthService = { verifyBearerToken: jest.fn() };
    roomEmit = jest.fn();
    mockServer = {
      to: jest.fn().mockReturnValue({ emit: roomEmit }),
      emit: jest.fn(),
    };
    mockLiveHandler = {
      handleViewerJoin: jest.fn().mockResolvedValue({ viewerCount: 1 }),
      handleViewerHeartbeat: jest.fn().mockResolvedValue({ viewerCount: 2 }),
      handleViewerLeave: jest.fn().mockResolvedValue({ viewerCount: 0 }),
      handleLiveComment: jest.fn().mockResolvedValue({
        id: 'lc-1',
        liveSessionId: 'live-1',
        userId: 'u1',
        username: 'alice',
        displayName: 'Alice',
        avatarUrl: null,
        text: 'Hello live!',
        createdAt: new Date().toISOString(),
      }),
    };

    gateway = new RealtimeGateway(mockAuthService as any);
    gateway.server = mockServer as any;
    gateway.registerLiveHandler(mockLiveHandler);
  });

  function makeSocket(overrides: Record<string, any> = {}) {
    return {
      id: 'sock-1',
      handshake: { auth: {}, headers: {} },
      data: {},
      join: jest.fn().mockResolvedValue(undefined),
      leave: jest.fn().mockResolvedValue(undefined),
      emit: jest.fn(),
      disconnect: jest.fn(),
      ...overrides,
    } as any;
  }

  it('disconnects anonymous sockets without a token or with an invalid token', async () => {
    const anonClient = makeSocket();
    await gateway.handleConnection(anonClient);
    expect(anonClient.emit).toHaveBeenCalledWith('auth_error', {
      message: 'Authentication required',
    });
    expect(anonClient.disconnect).toHaveBeenCalledWith(true);

    mockAuthService.verifyBearerToken.mockResolvedValueOnce(null);
    const badClient = makeSocket({ handshake: { auth: { token: 'bad-jwt' }, headers: {} } });
    await gateway.handleConnection(badClient);
    expect(badClient.emit).toHaveBeenCalledWith('auth_error', {
      message: 'Invalid or expired authentication token',
    });
    expect(badClient.disconnect).toHaveBeenCalledWith(true);
  });

  it('authenticates handshake Bearer token and joins user personal room', async () => {
    mockAuthService.verifyBearerToken.mockResolvedValueOnce({
      user: { id: 'u1', username: 'alice' },
      session: {},
    });
    const client = makeSocket({
      handshake: { auth: {}, headers: { authorization: 'Bearer valid-jwt' } },
    });

    await gateway.handleConnection(client);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.join).toHaveBeenCalledWith('user:u1');
    expect(client.data.user).toEqual({ id: 'u1', username: 'alice' });
  });

  it('handles live:join, live:heartbeat, live:comment, live:leave, and disconnect cleanup', async () => {
    const client = makeSocket({
      data: { user: { id: 'u1' }, liveRooms: new Set<string>() },
    });

    const joinRes = await gateway.onLiveJoin(client, { liveId: 'live-1' });
    expect(joinRes).toEqual({ liveId: 'live-1', viewerCount: 1 });
    expect(client.join).toHaveBeenCalledWith('live:live-1');
    expect(mockServer.to).toHaveBeenCalledWith('live:live-1');
    expect(roomEmit).toHaveBeenCalledWith(SocketEvents.LIVE_VIEWER_COUNT, {
      liveId: 'live-1',
      viewerCount: 1,
    });

    const hbRes = await gateway.onLiveHeartbeat(client, { liveId: 'live-1' });
    expect(hbRes).toEqual({ liveId: 'live-1', viewerCount: 2 });

    const commentRes = await gateway.onLiveComment(client, {
      liveId: 'live-1',
      text: 'Hello live!',
    });
    expect(commentRes.id).toBe('lc-1');
    expect(roomEmit).toHaveBeenCalledWith(SocketEvents.LIVE_NEW_COMMENT, commentRes);

    await gateway.handleDisconnect(client);
    expect(mockLiveHandler.handleViewerLeave).toHaveBeenCalledWith('live-1', 'u1');
  });

  it('throws WsException on unauthenticated or invalid live:comment payload', async () => {
    const unauthClient = makeSocket();
    await expect(
      gateway.onLiveJoin(unauthClient, { liveId: 'live-1' }),
    ).rejects.toThrow(WsException);

    const authClient = makeSocket({ data: { user: { id: 'u1' } } });
    await expect(
      gateway.onLiveComment(authClient, { liveId: 'live-1', text: '   ' }),
    ).rejects.toThrow(WsException);
  });
});
