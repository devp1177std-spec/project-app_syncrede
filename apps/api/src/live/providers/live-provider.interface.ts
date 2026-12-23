export const LIVE_PROVIDER_TOKEN = 'LIVE_PROVIDER';

export interface LiveTokenResult {
  provider: string;
  livekitUrl: string | null;
  token: string | null;
}

export interface LiveProvider {
  readonly providerName: string;
  createRoom(roomName: string): Promise<void>;
  endRoom(roomName: string): Promise<void>;
  createPublishToken(roomName: string, userId: string, displayName: string): Promise<LiveTokenResult>;
  createViewerToken(roomName: string, userId: string, displayName: string): Promise<LiveTokenResult>;
}
