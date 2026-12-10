import { Injectable } from '@nestjs/common';
import type { LiveProvider, LiveTokenResult } from './live-provider.interface';

@Injectable()
export class MockLiveProvider implements LiveProvider {
  readonly providerName = 'mock';

  async createRoom(_roomName: string): Promise<void> {
    // No external media server needed in MockLiveProvider
  }

  async endRoom(_roomName: string): Promise<void> {
    // No-op in MockLiveProvider
  }

  async createPublishToken(
    roomName: string,
    userId: string,
    _displayName: string,
  ): Promise<LiveTokenResult> {
    return {
      provider: this.providerName,
      livekitUrl: null,
      token: `mock-pub:${roomName}:${userId}`,
    };
  }

  async createViewerToken(
    roomName: string,
    userId: string,
    _displayName: string,
  ): Promise<LiveTokenResult> {
    return {
      provider: this.providerName,
      livekitUrl: null,
      token: `mock-sub:${roomName}:${userId}`,
    };
  }
}
