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
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreatePostCommentDto {
  @ApiProperty({ example: 'Great shot!', minLength: 1, maxLength: 1000 })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  text: string;

  @ApiPropertyOptional({ description: 'Optional parent comment ID for replies' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  parentId?: string;
}

export class VotePostPollDto {
  @ApiProperty({ description: 'Selected poll option ID', example: 'cuid_opt_1' })
  @IsString()
  @MinLength(1)
  optionId: string;
}

export class GetPostCommentsQueryDto {
  @ApiPropertyOptional({ description: 'Opaque cursor for comment pagination' })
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

  @ApiPropertyOptional({ description: 'Filter replies by parent comment ID' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  parentId?: string;

  @ApiPropertyOptional({
    description: 'Sort order for comments: asc (oldest first) or desc (newest first)',
    enum: ['asc', 'desc'],
    default: 'asc',
  })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc' = 'asc';
}
