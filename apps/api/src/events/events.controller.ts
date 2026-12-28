import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  ClearActivityHistoryResponseDto,
  TrackEventsResponseDto,
} from '@social/types';
import { trackEventsBatchSchema } from '@social/validation';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { EventsService } from './events.service';

@ApiTags('events')
@Controller('events')
@UseGuards(AuthGuard)
@ApiBearerAuth()
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @ApiOperation({
    summary: 'Ingest a batch of behavioural events and watch sessions (idempotent)',
  })
  async ingestBatch(
    @CurrentUser() user: any,
    @Body() body: unknown,
  ): Promise<TrackEventsResponseDto> {
    const parsed = trackEventsBatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'events'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.eventsService.ingestBatch(user.id, parsed.data);
  }

  @Post('beacon')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({
    summary: 'Ingest unload/pagehide telemetry batch via fetch keepalive or sendBeacon',
  })
  async ingestBeacon(
    @CurrentUser() user: any,
    @Body() body: unknown,
  ): Promise<TrackEventsResponseDto> {
    let payload: unknown = body;
    if (typeof body === 'string') {
      try {
        payload = JSON.parse(body);
      } catch {
        throw new BadRequestException('Invalid beacon JSON payload');
      }
    }
    const parsed = trackEventsBatchSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'events'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.eventsService.ingestBatch(user.id, parsed.data);
  }

  @Delete('history')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({
    summary: 'Clear user activity history and reset all personalized profiles',
  })
  async clearHistory(
    @CurrentUser() user: any,
  ): Promise<ClearActivityHistoryResponseDto> {
    return this.eventsService.clearActivityHistory(user.id);
  }
}
