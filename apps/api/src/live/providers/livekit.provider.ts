import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccessToken, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import type { LiveProvider, LiveTokenResult } from './live-provider.interface';

@Injectable()
export class LiveKitProvider implements LiveProvider {
  readonly providerName = 'livekit';
  private readonly logger = new Logger(LiveKitProvider.name);
  private readonly apiUrl: string;
  private readonly wsUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly mode: string;
  private readonly roomService: RoomServiceClient;

  constructor(private readonly configService: ConfigService) {
    this.apiUrl = (
      this.configService.get<string>('LIVEKIT_URL') || 'http://localhost:7880'
    ).trim();
    this.wsUrl = (
      this.configService.get<string>('NEXT_PUBLIC_LIVEKIT_URL') ||
      this.apiUrl.replace(/^http/, 'ws')
    ).trim();
    this.apiKey = (this.configService.get<string>('LIVEKIT_API_KEY') || 'devkey').trim();
    this.apiSecret = (this.configService.get<string>('LIVEKIT_API_SECRET') || 'secret').trim();
    this.mode = (this.configService.get<string>('LIVE_PROVIDER') || 'auto').trim();
    this.roomService = new RoomServiceClient(this.apiUrl, this.apiKey, this.apiSecret);
  }

  async createRoom(roomName: string): Promise<void> {
    try {
      await this.roomService.createRoom({
        name: roomName,
        emptyTimeout: 300,
        maxParticipants: 500,
      });
    } catch (err: any) {
      if (this.mode === 'livekit') {
        throw new ServiceUnavailableException(
          `LiveKit server unavailable at ${this.apiUrl}: ${err?.message || 'connection error'}`,
        );
      }
      this.logger.warn(
        `LiveKit createRoom warning for ${roomName} (continuing in auto mode): ${err?.message}`,
      );
    }
  }

  async endRoom(roomName: string): Promise<void> {
    try {
      await this.roomService.deleteRoom(roomName);
    } catch (err: any) {
      this.logger.warn(`LiveKit deleteRoom skipped for ${roomName}: ${err?.message}`);
    }
  }

  async createPublishToken(
    roomName: string,
    userId: string,
    displayName: string,
  ): Promise<LiveTokenResult> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: userId,
      name: displayName,
      ttl: '2h',
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    });

    return {
      provider: this.providerName,
      livekitUrl: this.wsUrl,
      token: await token.toJwt(),
    };
  }

  async createViewerToken(
    roomName: string,
    userId: string,
    displayName: string,
  ): Promise<LiveTokenResult> {
    // Use a unique viewer identity so the host or multi-tab viewers never collide on DUPLICATE_IDENTITY
    const viewerIdentity = `viewer_${userId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: viewerIdentity,
      name: displayName,
      ttl: '2h',
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: false,
      canSubscribe: true,
      canPublishData: false,
    });

    return {
      provider: this.providerName,
      livekitUrl: this.wsUrl,
      token: await token.toJwt(),
    };
  }

  async createCallRoom(roomName: string): Promise<void> {
    try {
      await this.roomService.createRoom({
        name: roomName,
        emptyTimeout: 60,
        maxParticipants: 2,
      });
    } catch (err: any) {
      if (this.mode === 'livekit') {
        throw new ServiceUnavailableException(
          `LiveKit server unavailable at ${this.apiUrl}: ${err?.message || 'connection error'}`,
        );
      }
      this.logger.warn(
        `LiveKit createCallRoom warning for ${roomName} (continuing in auto mode): ${err?.message}`,
      );
    }
  }

  async createCallParticipantToken(
    roomName: string,
    userId: string,
    displayName: string,
    ttlSec = 900,
  ): Promise<LiveTokenResult> {
    // Unique identity per join allows seamless reconnect/tab handover without DUPLICATE_IDENTITY errors
    const participantIdentity = `call_${userId}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: participantIdentity,
      name: displayName,
      ttl: ttlSec,
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      roomAdmin: false,
      roomCreate: false,
      roomList: false,
    });

    return {
      provider: this.providerName,
      livekitUrl: this.wsUrl,
      token: await token.toJwt(),
    };
  }

  async createGroupCallRoom(roomName: string, maxParticipants = 20): Promise<void> {
    try {
      await this.roomService.createRoom({
        name: roomName,
        emptyTimeout: 120,
        maxParticipants: Math.max(2, Math.min(maxParticipants, 100)),
      });
    } catch (err: any) {
      if (this.mode === 'livekit') {
        throw new ServiceUnavailableException(
          `LiveKit server unavailable at ${this.apiUrl}: ${err?.message || 'connection error'}`,
        );
      }
      this.logger.warn(
        `LiveKit createGroupCallRoom warning for ${roomName} (continuing in auto mode): ${err?.message}`,
      );
    }
  }

  async createGroupCallParticipantToken(
    roomName: string,
    user: { id: string; displayName: string; username?: string | null; avatar?: string | null },
    ttlSec = 900,
  ): Promise<LiveTokenResult> {
    const participantIdentity = `gcall_${user.id}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const metadata = JSON.stringify({
      userId: user.id,
      username: user.username || user.id,
      avatar: user.avatar || null,
    });
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: participantIdentity,
      name: user.displayName,
      metadata,
      ttl: ttlSec,
    });
    token.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
      roomAdmin: false,
      roomCreate: false,
      roomList: false,
    });

    return {
      provider: this.providerName,
      livekitUrl: this.wsUrl,
      token: await token.toJwt(),
    };
  }

  async verifyWebhookEvent(rawBody: string, authHeader?: string): Promise<any> {
    const receiver = new WebhookReceiver(this.apiKey, this.apiSecret);
    return receiver.receive(rawBody, authHeader);
  }
}
