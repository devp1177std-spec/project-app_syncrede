import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type {
  ReportModerationAction,
  ReportStatus,
  ReportTargetType,
} from '@social/types';

export class CreateReportBodyDto {
  @ApiProperty({ enum: ['POST', 'STORY', 'USER', 'COMMENT', 'LIVE'] })
  @IsIn(['POST', 'STORY', 'USER', 'COMMENT', 'LIVE'])
  targetType!: ReportTargetType;

  @ApiProperty({ example: 'post_123' })
  @IsString()
  @MinLength(1)
  targetId!: string;

  @ApiProperty({ minLength: 2, maxLength: 120, example: 'Spam or misleading content' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  reason!: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class ListReportsQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'REVIEWED', 'DISMISSED', 'ACTION_TAKEN'] })
  @IsOptional()
  @IsIn(['PENDING', 'REVIEWED', 'DISMISSED', 'ACTION_TAKEN'])
  status?: ReportStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cursor?: string;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number = 20;
}

export class ReviewReportBodyDto {
  @ApiProperty({ enum: ['REVIEWED', 'DISMISSED', 'ACTION_TAKEN'] })
  @IsIn(['REVIEWED', 'DISMISSED', 'ACTION_TAKEN'])
  status!: 'REVIEWED' | 'DISMISSED' | 'ACTION_TAKEN';

  @ApiPropertyOptional({ enum: ['NONE', 'HIDE_CONTENT'], default: 'NONE' })
  @IsOptional()
  @IsIn(['NONE', 'HIDE_CONTENT'])
  action?: ReportModerationAction = 'NONE';
}

export class ReportResponseSwaggerDto {
  @ApiProperty() id!: string;
  @ApiProperty() reporterId!: string;
  @ApiProperty({ enum: ['POST', 'STORY', 'USER', 'COMMENT', 'LIVE'] }) targetType!: ReportTargetType;
  @ApiProperty() targetId!: string;
  @ApiPropertyOptional({ nullable: true }) postId?: string | null;
  @ApiProperty() reason!: string;
  @ApiPropertyOptional({ nullable: true }) details?: string | null;
  @ApiProperty({ enum: ['PENDING', 'REVIEWED', 'DISMISSED', 'ACTION_TAKEN'] }) status!: ReportStatus;
  @ApiPropertyOptional({ nullable: true }) reviewedBy?: string | null;
  @ApiPropertyOptional({ nullable: true }) reviewedAt?: string | null;
  @ApiProperty() createdAt!: string;
  @ApiProperty() updatedAt!: string;
}

export class ReportsListResponseSwaggerDto {
  @ApiProperty({ type: () => [ReportResponseSwaggerDto] }) items!: ReportResponseSwaggerDto[];
  @ApiPropertyOptional() nextCursor?: string;
  @ApiProperty() hasMore!: boolean;
}
