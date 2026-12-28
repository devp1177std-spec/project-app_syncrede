import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { LiveKitProvider } from '../live/providers/livekit.provider';
import { GroupCallsService } from './group-calls.service';

@ApiTags('webhooks')
@Controller('webhooks')
export class LiveKitWebhookController {
  private readonly logger = new Logger(LiveKitWebhookController.name);

  constructor(
    private readonly livekit: LiveKitProvider,
    private readonly groupCallsService: GroupCallsService,
  ) {}

  @Post('livekit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Receive verified LiveKit webhook events for group calls' })
  async handleLiveKitWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('authorization') authHeader?: string,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString('utf8')
      : typeof req.body === 'string'
        ? req.body
        : JSON.stringify(req.body || {});

    let event: any;
    try {
      event = await this.livekit.verifyWebhookEvent(rawBody, authHeader);
    } catch (err: any) {
      this.logger.warn(`Invalid LiveKit webhook signature: ${err?.message}`);
      throw new UnauthorizedException('Invalid LiveKit webhook signature');
    }

    await this.groupCallsService.handleWebhookEvent(event);
    return { received: true };
  }
}
