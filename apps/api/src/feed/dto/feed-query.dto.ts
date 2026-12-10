import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { FeedTab, FeedTypeFilter } from '@social/types';

export class FeedQueryDto {
  @ApiPropertyOptional({
    enum: ['for-you', 'following'],
    default: 'for-you',
    description: 'Feed tab (following requires authentication)',
  })
  @IsOptional()
  @IsIn(['for-you', 'following'])
  tab?: FeedTab = 'for-you';

  @ApiPropertyOptional({
    enum: ['ALL', 'MEDIA', 'REEL', 'TEXT', 'POLL'],
    default: 'ALL',
    description: 'Filter posts by content category',
  })
  @IsOptional()
  @IsIn(['ALL', 'MEDIA', 'REEL', 'TEXT', 'POLL'])
  type?: FeedTypeFilter = 'ALL';

  @ApiPropertyOptional({ description: 'Opaque base64 cursor from previous page' })
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 15, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 15;
}
