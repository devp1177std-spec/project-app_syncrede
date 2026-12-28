import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { GroupCallsService } from './group-calls.service';
import {
  EndGroupCallDto,
  GroupCallDeviceDto,
  InitiateGroupCallDto,
  InviteGroupCallMembersDto,
  UpdateGroupCallMediaStateDto,
} from './dto/group-calls.dto';

@ApiTags('group-calls')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('group-calls')
export class GroupCallsController {
  constructor(private readonly groupCallsService: GroupCallsService) {}

  @Post()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Start a group voice or video call with selected members' })
  async initiateCall(@CurrentUser() user: any, @Body() body: InitiateGroupCallDto) {
    return this.groupCallsService.initiateGroupCall(
      user.id,
      body.groupId,
      body.type,
      body.inviteeIds,
    );
  }

  @Get('active')
  @ApiOperation({ summary: 'Get the current user active or ringing group call' })
  async getActiveCall(@CurrentUser() user: any) {
    return this.groupCallsService.getActiveCallForUser(user.id);
  }

  @Get('group/:groupId/active')
  @ApiOperation({ summary: 'Get the active call for a group (members only)' })
  async getGroupActiveCall(@CurrentUser() user: any, @Param('groupId') groupId: string) {
    return this.groupCallsService.getActiveCallForGroup(groupId, user.id);
  }

  @Get('group/:groupId/history')
  @ApiOperation({ summary: 'Get paginated call history for a group (members only)' })
  async getGroupCallHistory(
    @CurrentUser() user: any,
    @Param('groupId') groupId: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : 30;
    return this.groupCallsService.getGroupCallHistory(
      groupId,
      user.id,
      Number.isFinite(parsedLimit) ? parsedLimit : 30,
      cursor,
    );
  }

  @Get(':callId')
  @ApiOperation({ summary: 'Get group call details and participant roster' })
  async getCall(@CurrentUser() user: any, @Param('callId') callId: string) {
    return this.groupCallsService.getCallById(callId, user.id);
  }

  @Post(':callId/ringing')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Acknowledge incoming group call ringing on device' })
  async markRinging(@CurrentUser() user: any, @Param('callId') callId: string) {
    return this.groupCallsService.markRinging(callId, user.id);
  }

  @Post(':callId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept a group call invitation and receive a LiveKit token' })
  async acceptCall(
    @CurrentUser() user: any,
    @Param('callId') callId: string,
    @Body() body: GroupCallDeviceDto,
  ) {
    return this.groupCallsService.acceptCall(callId, user.id, body?.deviceId);
  }

  @Post(':callId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline a group call invitation' })
  async declineCall(@CurrentUser() user: any, @Param('callId') callId: string) {
    return this.groupCallsService.declineCall(callId, user.id);
  }

  @Post(':callId/join')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Join an ongoing group call and receive a LiveKit token' })
  async joinCall(
    @CurrentUser() user: any,
    @Param('callId') callId: string,
    @Body() body: GroupCallDeviceDto,
  ) {
    return this.groupCallsService.joinCall(callId, user.id, body?.deviceId);
  }

  @Post(':callId/invite')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Invite additional eligible group members during an active call' })
  async inviteMembers(
    @CurrentUser() user: any,
    @Param('callId') callId: string,
    @Body() body: InviteGroupCallMembersDto,
  ) {
    return this.groupCallsService.inviteMembers(callId, user.id, body.userIds);
  }

  @Post(':callId/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave a group call independently without ending it for others' })
  async leaveCall(@CurrentUser() user: any, @Param('callId') callId: string) {
    return this.groupCallsService.leaveCall(callId, user.id);
  }

  @Post(':callId/end')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End the group call for everyone (initiator or group admin only)' })
  async endCall(
    @CurrentUser() user: any,
    @Param('callId') callId: string,
    @Body() body: EndGroupCallDto,
  ) {
    return this.groupCallsService.endCallForAll(callId, user.id, body?.reason);
  }

  @Post(':callId/token')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh a short-lived LiveKit token for reconnection' })
  async refreshToken(@CurrentUser() user: any, @Param('callId') callId: string) {
    return this.groupCallsService.issueReconnectToken(callId, user.id);
  }

  @Post(':callId/media-state')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sync mute/camera state for the current participant' })
  async updateMediaState(
    @CurrentUser() user: any,
    @Param('callId') callId: string,
    @Body() body: UpdateGroupCallMediaStateDto,
  ) {
    const res = await this.groupCallsService.updateMediaState(callId, user.id, body);
    return { ok: Boolean(res), state: res };
  }
}
