import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  sessionEndSchema,
  sessionHeartbeatSchema,
  sessionStartSchema,
} from '@social/validation';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { SessionsService } from './sessions.service';

@ApiTags('sessions')
@Controller('sessions')
@UseGuards(AuthGuard)
@ApiBearerAuth()
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Post('start')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'Start or resume a user app session' })
  async start(@CurrentUser() user: any, @Body() body: unknown) {
    const parsed = sessionStartSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'session'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.sessionsService.startSession(user.id, user.username, parsed.data);
  }

  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @ApiOperation({ summary: 'Update active session durations, surface, and counters' })
  async heartbeat(@CurrentUser() user: any, @Body() body: unknown) {
    const parsed = sessionHeartbeatSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'session'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.sessionsService.heartbeat(user.id, user.username, parsed.data);
  }

  @Post('end')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({ summary: 'End a user app session (also supports keepalive/beacon)' })
  async end(@CurrentUser() user: any, @Body() body: unknown) {
    const raw = typeof body === 'string' ? safeJsonParse(body) : body;
    const parsed = sessionEndSchema.safeParse(raw);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.errors.map((e) => `${e.path.join('.') || 'session'}: ${e.message}`),
        error: 'Validation failed',
      });
    }
    return this.sessionsService.endSession(user.id, user.username, parsed.data);
  }
}

function safeJsonParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
