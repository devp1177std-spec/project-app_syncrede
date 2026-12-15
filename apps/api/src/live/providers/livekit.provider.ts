import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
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
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: userId,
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
}
