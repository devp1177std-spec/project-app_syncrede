import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class StartLiveDto {
  @ApiPropertyOptional({ maxLength: 120, example: 'Studio late-night session' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ example: 'https://cdn.example.com/thumb.jpg' })
  @IsOptional()
  @IsString()
  @Matches(/^(https?:\/\/|\/api\/storage\/files\/)/i, {
    message: 'thumbnailUrl must be an http(s) URL or a valid /api/storage/files/ path',
  })
  thumbnailUrl?: string;
}

export class EndLiveDto {
  @ApiPropertyOptional({ example: '/api/storage/files/users/u1/posts/videos/live-replay.webm' })
  @IsOptional()
  @IsString()
  @Matches(/^(https?:\/\/|\/api\/storage\/files\/)/i, {
    message: 'recordingUrl must be an http(s) URL or a valid /api/storage/files/ path',
  })
  recordingUrl?: string;
}

export class CreateLiveCommentDto {
  @ApiProperty({ minLength: 1, maxLength: 300, example: 'Awesome stream!' })
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  text!: string;
}

export class GetLiveCommentsQueryDto {
  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 50;
}

export class LiveHostResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiProperty() displayName!: string;
  @ApiPropertyOptional({ nullable: true }) avatarUrl!: string | null;
  @ApiProperty() isVerified!: boolean;
}

export class LiveSessionResponseDto {
  @ApiProperty() id!: string;
  @ApiProperty() hostId!: string;
  @ApiProperty({ type: () => LiveHostResponseDto }) host!: LiveHostResponseDto;
  @ApiPropertyOptional({ nullable: true }) title?: string | null;
  @ApiProperty({ enum: ['LIVE', 'ENDED'] }) status!: 'LIVE' | 'ENDED';
  @ApiProperty() roomName!: string;
  @ApiProperty() provider!: string;
  @ApiPropertyOptional({ nullable: true }) thumbnailUrl?: string | null;
  @ApiPropertyOptional({ nullable: true }) playbackUrl?: string | null;
  @ApiPropertyOptional({ nullable: true }) recordingUrl?: string | null;
  @ApiProperty() viewerCount!: number;
  @ApiProperty() peakViewerCount!: number;
  @ApiProperty() startedAt!: string;
  @ApiPropertyOptional({ nullable: true }) endedAt?: string | null;
}

export class StartLiveResponseSwaggerDto {
  @ApiProperty({ type: () => LiveSessionResponseDto }) session!: LiveSessionResponseDto;
  @ApiPropertyOptional({ nullable: true }) livekitUrl?: string | null;
  @ApiPropertyOptional({ nullable: true }) token?: string | null;
}

export class LiveTokenResponseSwaggerDto {
  @ApiProperty() liveId!: string;
  @ApiProperty() roomName!: string;
  @ApiProperty() provider!: string;
  @ApiPropertyOptional({ nullable: true }) livekitUrl?: string | null;
  @ApiPropertyOptional({ nullable: true }) token?: string | null;
}

export class LiveCommentResponseSwaggerDto {
  @ApiProperty() id!: string;
  @ApiProperty() liveSessionId!: string;
  @ApiProperty() userId!: string;
  @ApiProperty() username!: string;
  @ApiProperty() displayName!: string;
  @ApiPropertyOptional({ nullable: true }) avatarUrl!: string | null;
  @ApiProperty() text!: string;
  @ApiProperty() createdAt!: string;
}
