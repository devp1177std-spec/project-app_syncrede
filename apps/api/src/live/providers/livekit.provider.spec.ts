import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { LiveKitProvider } from './livekit.provider';

const mockCreateRoom = jest.fn();
const mockDeleteRoom = jest.fn();

jest.mock('livekit-server-sdk', () => {
  const actual = jest.requireActual('livekit-server-sdk');
  return {
    ...actual,
    RoomServiceClient: jest.fn().mockImplementation(() => ({
      createRoom: mockCreateRoom,
      deleteRoom: mockDeleteRoom,
    })),
  };
});

describe('LiveKitProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function makeConfig(overrides: Record<string, string> = {}): ConfigService {
    const map: Record<string, string> = {
      LIVEKIT_URL: 'http://localhost:7880',
      NEXT_PUBLIC_LIVEKIT_URL: 'ws://localhost:7880',
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret-that-is-long-enough-for-hs256',
      LIVE_PROVIDER: 'auto',
      ...overrides,
    };
    return {
      get: (k: string) => map[k],
    } as unknown as ConfigService;
  }

  it('issues distinct publish and viewer JWT tokens with expected room grants', async () => {
    const provider = new LiveKitProvider(makeConfig());

    const pub = await provider.createPublishToken('live_room_1', 'host_1', 'Alice');
    const sub = await provider.createViewerToken('live_room_1', 'viewer_1', 'Bob');

    expect(pub.provider).toBe('livekit');
    expect(pub.livekitUrl).toBe('ws://localhost:7880');
    expect(pub.token).toBeTruthy();

    expect(sub.provider).toBe('livekit');
    expect(sub.livekitUrl).toBe('ws://localhost:7880');
    expect(sub.token).toBeTruthy();
    expect(pub.token).not.toBe(sub.token);

    // Decode JWT payload to verify grants
    const pubPayload = JSON.parse(
      Buffer.from(pub.token!.split('.')[1], 'base64url').toString('utf8'),
    );
    const subPayload = JSON.parse(
      Buffer.from(sub.token!.split('.')[1], 'base64url').toString('utf8'),
    );

    expect(pubPayload.video.room).toBe('live_room_1');
    expect(pubPayload.video.canPublish).toBe(true);
    expect(subPayload.video.room).toBe('live_room_1');
    expect(subPayload.video.canPublish).toBe(false);
    expect(subPayload.video.canSubscribe).toBe(true);
  });

  it('continues in auto mode when LiveKit server is offline, and throws in strict livekit mode', async () => {
    mockCreateRoom.mockRejectedValue(new Error('ECONNREFUSED'));

    const autoProvider = new LiveKitProvider(makeConfig({ LIVE_PROVIDER: 'auto' }));
    await expect(autoProvider.createRoom('r1')).resolves.toBeUndefined();

    const strictProvider = new LiveKitProvider(makeConfig({ LIVE_PROVIDER: 'livekit' }));
    await expect(strictProvider.createRoom('r1')).rejects.toThrow(ServiceUnavailableException);
  });
});
