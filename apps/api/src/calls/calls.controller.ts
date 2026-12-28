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
import { CallsService } from './calls.service';
import { CallDeviceDto, EndCallDto, InitiateCallDto } from './dto/calls.dto';

@ApiTags('calls')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('calls')
export class CallsController {
  constructor(private readonly callsService: CallsService) {}

  @Post()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Initiate a one-to-one voice or video call' })
  async initiateCall(@CurrentUser() user: any, @Body() body: InitiateCallDto) {
    return this.callsService.initiateCall(user.id, body.conversationId, body.type);
  }

  @Get('active')
  @ApiOperation({ summary: 'Get the current user active or ringing call' })
  async getActiveCall(@CurrentUser() user: any) {
    return this.callsService.getActiveCall(user.id);
  }

  @Get('conversation/:conversationId')
  @ApiOperation({ summary: 'List call history for a direct conversation' })
  async getConversationCalls(
    @CurrentUser() user: any,
    @Param('conversationId') conversationId: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Number(limit) : 30;
    return this.callsService.getConversationCalls(
      conversationId,
      user.id,
      Number.isFinite(parsedLimit) ? parsedLimit : 30,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a call record by ID (participants only)' })
  async getCall(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.getCallById(id, user.id);
  }

  @Post(':id/ringing')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Acknowledge incoming call ringing on recipient device' })
  async markRinging(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.markRinging(id, user.id);
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Accept an incoming call and receive a LiveKit token' })
  async acceptCall(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: CallDeviceDto,
  ) {
    return this.callsService.acceptCall(id, user.id, body?.deviceId);
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Decline an incoming call' })
  async declineCall(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.declineCall(id, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel an outgoing call before answer' })
  async cancelCall(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.cancelCall(id, user.id);
  }

  @Post(':id/connected')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark an accepted call as connected' })
  async markConnected(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.markConnected(id, user.id);
  }

  @Post(':id/end')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'End an active call' })
  async endCall(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: EndCallDto,
  ) {
    return this.callsService.endCall(id, user.id, body?.status || 'ENDED', body?.reason);
  }

  @Post(':id/token')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh a short-lived LiveKit token during reconnection' })
  async refreshToken(@CurrentUser() user: any, @Param('id') id: string) {
    return this.callsService.issueReconnectToken(id, user.id);
  }
}
