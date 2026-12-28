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

export interface GroupCallSocketHandler {
  canJoinCallRoom(callId: string, userId: string): Promise<boolean>;
  handleMediaStateChange(
    callId: string,
    userId: string,
    patch: { isMuted?: boolean; isCameraOn?: boolean },
  ): Promise<{ callId: string; userId: string; isMuted?: boolean; isCameraOn?: boolean } | null>;
  handleSocketDisconnect(callId: string, userId: string): Promise<void>;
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
  private groupCallHandler: GroupCallSocketHandler | null = null;

  @WebSocketServer()
  server!: Server;

  constructor(private readonly authService: AuthService) {}

  registerLiveHandler(handler: LiveSocketHandler): void {
    this.liveHandler = handler;
  }

  registerGroupCallHandler(handler: GroupCallSocketHandler): void {
    this.groupCallHandler = handler;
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
    client.data.groupCallRooms = new Set<string>();
    await client.join(`user:${verified.user.id}`);
    console.log(`[RealtimeGateway] Socket ${client.id} joined room "user:${verified.user.id}"`);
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

    const groupCallRooms: Set<string> | undefined = client.data?.groupCallRooms;
    if (userId && groupCallRooms && groupCallRooms.size > 0 && this.groupCallHandler) {
      for (const callId of Array.from(groupCallRooms)) {
        try {
          await this.groupCallHandler.handleSocketDisconnect(callId, userId);
        } catch {
          // Best-effort cleanup on disconnect
        }
      }
      groupCallRooms.clear();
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

  @SubscribeMessage(SocketEvents.GROUP_CALL_JOIN_ROOM)
  async onGroupCallJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { callId?: string },
  ): Promise<{ callId: string; joined: boolean }> {
    const userId = this.getAuthenticatedUserId(client);
    const callId = payload?.callId?.trim();
    if (!callId || !this.groupCallHandler) {
      throw new WsException('Invalid group call ID');
    }
    const allowed = await this.groupCallHandler.canJoinCallRoom(callId, userId);
    if (!allowed) {
      throw new WsException('Not authorized to join this group call room');
    }
    await client.join(`group_call:${callId}`);
    if (!client.data.groupCallRooms) {
      client.data.groupCallRooms = new Set<string>();
    }
    client.data.groupCallRooms.add(callId);
    return { callId, joined: true };
  }

  @SubscribeMessage(SocketEvents.GROUP_CALL_LEAVE_ROOM)
  async onGroupCallLeaveRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { callId?: string },
  ): Promise<{ callId: string; left: boolean }> {
    const callId = payload?.callId?.trim();
    if (!callId) {
      throw new WsException('Invalid group call ID');
    }
    await client.leave(`group_call:${callId}`);
    client.data?.groupCallRooms?.delete(callId);
    return { callId, left: true };
  }

  @SubscribeMessage(SocketEvents.GROUP_CALL_MEDIA_STATE)
  async onGroupCallMediaState(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { callId?: string; isMuted?: boolean; isCameraOn?: boolean },
  ): Promise<{ ok: boolean }> {
    const userId = this.getAuthenticatedUserId(client);
    const callId = payload?.callId?.trim();
    if (!callId || !this.groupCallHandler) {
      throw new WsException('Invalid group call ID');
    }
    const patch: { isMuted?: boolean; isCameraOn?: boolean } = {};
    if (typeof payload?.isMuted === 'boolean') patch.isMuted = payload.isMuted;
    if (typeof payload?.isCameraOn === 'boolean') patch.isCameraOn = payload.isCameraOn;
    const updated = await this.groupCallHandler.handleMediaStateChange(callId, userId, patch);
    if (updated) {
      this.emitToRoom(`group_call:${callId}`, SocketEvents.GROUP_CALL_MEDIA_STATE, updated);
    }
    return { ok: Boolean(updated) };
  }

  private assertAdminSocket(client: Socket): void {
    const user = client.data?.user;
    if (!user?.id) {
      throw new WsException('Authentication required');
    }
    if (user.role !== 'admin') {
      throw new WsException('Administrator access required');
    }
  }

  @SubscribeMessage(SocketEvents.ADMIN_ANALYTICS_SUBSCRIBE)
  async onAdminAnalyticsSubscribe(@ConnectedSocket() client: Socket): Promise<{ subscribed: boolean }> {
    this.assertAdminSocket(client);
    await client.join('admin:analytics');
    return { subscribed: true };
  }

  @SubscribeMessage(SocketEvents.ADMIN_ANALYTICS_UNSUBSCRIBE)
  async onAdminAnalyticsUnsubscribe(@ConnectedSocket() client: Socket): Promise<{ subscribed: boolean }> {
    await client.leave('admin:analytics');
    return { subscribed: false };
  }

  @SubscribeMessage(SocketEvents.ADMIN_ANALYTICS_WATCH_USER)
  async onAdminWatchUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { userId?: string },
  ): Promise<{ watching: boolean; userId?: string }> {
    this.assertAdminSocket(client);
    const userId = payload?.userId?.trim();
    if (!userId) throw new WsException('Invalid userId');
    await client.join(`admin:analytics:user:${userId}`);
    return { watching: true, userId };
  }

  @SubscribeMessage(SocketEvents.ADMIN_ANALYTICS_UNWATCH_USER)
  async onAdminUnwatchUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { userId?: string },
  ): Promise<{ watching: boolean }> {
    const userId = payload?.userId?.trim();
    if (userId) {
      await client.leave(`admin:analytics:user:${userId}`);
    }
    return { watching: false };
  }

  emitToRoom(room: string, event: string, payload: unknown): void {
    this.server?.to(room).emit(event, payload);
  }

  emitGlobal(event: string, payload: unknown): void {
    this.server?.emit(event, payload);
  }

  async isUserOnline(userId: string): Promise<boolean> {
    try {
      if (!this.server) return false;
      const sockets = await this.server.in(`user:${userId}`).fetchSockets();
      return sockets.length > 0;
    } catch {
      return false;
    }
  }
}
