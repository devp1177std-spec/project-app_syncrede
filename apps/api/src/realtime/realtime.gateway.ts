import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { LiveCommentDto, SocketEvents } from '@social/types';
import { liveCommentSchema } from '@social/validation';
import { AuthService } from '../auth/auth.service';

export interface LiveSocketHandler {
  handleViewerJoin(liveId: string, userId: string): Promise<{ viewerCount: number }>;
  handleViewerHeartbeat(liveId: string, userId: string): Promise<{ viewerCount: number }>;
  handleViewerLeave(liveId: string, userId: string): Promise<{ viewerCount: number }>;
  handleLiveComment(liveId: string, userId: string, text: string): Promise<LiveCommentDto>;
}

@WebSocketGateway({
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  private liveHandler: LiveSocketHandler | null = null;

  @WebSocketServer()
  server!: Server;

  constructor(private readonly authService: AuthService) {}

  registerLiveHandler(handler: LiveSocketHandler): void {
    this.liveHandler = handler;
  }

  private extractHandshakeToken(client: Socket): string | null {
    const authToken = client.handshake?.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
      return authToken.trim();
    }

    const headerAuth = client.handshake?.headers?.authorization;
    if (typeof headerAuth === 'string' && headerAuth.trim()) {
      return headerAuth.trim();
    }

    return null;
  }

  async handleConnection(client: Socket): Promise<void> {
    const rawToken = this.extractHandshakeToken(client);
    if (!rawToken) {
      client.emit('auth_error', { message: 'Authentication required' });
      client.disconnect(true);
      return;
    }

    const verified = await this.authService.verifyBearerToken(rawToken);
    if (!verified || !verified.user?.id) {
      client.emit('auth_error', { message: 'Invalid or expired authentication token' });
      client.disconnect(true);
      return;
    }

    client.data.user = verified.user;
    client.data.liveRooms = new Set<string>();
    await client.join(`user:${verified.user.id}`);
    this.logger.debug(`Socket ${client.id} connected for user ${verified.user.id}`);
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const userId: string | undefined = client.data?.user?.id;
    const liveRooms: Set<string> | undefined = client.data?.liveRooms;

    if (userId && liveRooms && liveRooms.size > 0 && this.liveHandler) {
      for (const liveId of Array.from(liveRooms)) {
        try {
          const res = await this.liveHandler.handleViewerLeave(liveId, userId);
          this.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_VIEWER_COUNT, {
            liveId,
            viewerCount: res.viewerCount,
          });
        } catch {
          // Best-effort cleanup on disconnect
        }
      }
      liveRooms.clear();
    }
  }

  private getAuthenticatedUserId(client: Socket): string {
    const userId: string | undefined = client.data?.user?.id;
    if (!userId) {
      throw new WsException('Authentication required');
    }
    return userId;
  }

  @SubscribeMessage(SocketEvents.LIVE_JOIN)
  async onLiveJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { liveId?: string },
  ): Promise<{ liveId: string; viewerCount: number }> {
    const userId = this.getAuthenticatedUserId(client);
    const liveId = payload?.liveId?.trim();
    if (!liveId || !this.liveHandler) {
      throw new WsException('Invalid live session ID');
    }

    try {
      const res = await this.liveHandler.handleViewerJoin(liveId, userId);
      await client.join(`live:${liveId}`);
      if (!client.data.liveRooms) {
        client.data.liveRooms = new Set<string>();
      }
      client.data.liveRooms.add(liveId);

      this.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_VIEWER_COUNT, {
        liveId,
        viewerCount: res.viewerCount,
      });

      return { liveId, viewerCount: res.viewerCount };
    } catch (err: any) {
      throw new WsException(err?.message || 'Unable to join live stream');
    }
  }

  @SubscribeMessage(SocketEvents.LIVE_LEAVE)
  async onLiveLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { liveId?: string },
  ): Promise<{ liveId: string; viewerCount: number }> {
    const userId = this.getAuthenticatedUserId(client);
    const liveId = payload?.liveId?.trim();
    if (!liveId || !this.liveHandler) {
      throw new WsException('Invalid live session ID');
    }

    await client.leave(`live:${liveId}`);
    client.data?.liveRooms?.delete(liveId);

    try {
      const res = await this.liveHandler.handleViewerLeave(liveId, userId);
      this.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_VIEWER_COUNT, {
        liveId,
        viewerCount: res.viewerCount,
      });
      return { liveId, viewerCount: res.viewerCount };
    } catch (err: any) {
      throw new WsException(err?.message || 'Unable to leave live stream');
    }
  }

  @SubscribeMessage(SocketEvents.LIVE_HEARTBEAT)
  async onLiveHeartbeat(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { liveId?: string },
  ): Promise<{ liveId: string; viewerCount: number }> {
    const userId = this.getAuthenticatedUserId(client);
    const liveId = payload?.liveId?.trim();
    if (!liveId || !this.liveHandler) {
      throw new WsException('Invalid live session ID');
    }

    try {
      const res = await this.liveHandler.handleViewerHeartbeat(liveId, userId);
      this.emitToRoom(`live:${liveId}`, SocketEvents.LIVE_VIEWER_COUNT, {
        liveId,
        viewerCount: res.viewerCount,
      });
      return { liveId, viewerCount: res.viewerCount };
    } catch (err: any) {
      throw new WsException(err?.message || 'Unable to record heartbeat');
    }
  }

  @SubscribeMessage(SocketEvents.LIVE_COMMENT)
  async onLiveComment(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { liveId?: string; text?: string },
  ): Promise<LiveCommentDto> {
    const userId = this.getAuthenticatedUserId(client);
    const parsed = liveCommentSchema.safeParse(payload);
    if (!parsed.success || !this.liveHandler) {
      throw new WsException(parsed.success ? 'Live handler unavailable' : parsed.error.issues[0]?.message || 'Invalid comment');
    }

    try {
      const comment = await this.liveHandler.handleLiveComment(
        parsed.data.liveId,
        userId,
        parsed.data.text,
      );
      this.emitToRoom(`live:${parsed.data.liveId}`, SocketEvents.LIVE_NEW_COMMENT, comment);
      return comment;
    } catch (err: any) {
      throw new WsException(err?.message || 'Unable to post comment');
    }
  }

  emitToRoom(room: string, event: string, payload: unknown): void {
    this.server?.to(room).emit(event, payload);
  }

  emitGlobal(event: string, payload: unknown): void {
    this.server?.emit(event, payload);
  }
}
