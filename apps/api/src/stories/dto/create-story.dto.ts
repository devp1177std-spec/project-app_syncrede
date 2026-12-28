import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  StoryTextOverlayDto,
  StoryStickerDto,
  StoryAudioDto,
  StoryBackgroundDto,
  StoryMediaEditDto,
} from '@social/types';

export class PollCreateInputDto {
  @IsString()
  @MaxLength(120)
  question: string;

  @IsString()
  @MaxLength(40)
  optionA: string;

  @IsString()
  @MaxLength(40)
  optionB: string;
}

export class CreateStoryDto {
  @ApiPropertyOptional({
    description: 'Direct accessible URL to uploaded story media, or null for text-only stories',
    example: 'http://localhost:4000/api/storage/files/stories/story-rosy.jpg',
  })
  @IsOptional()
  @IsString()
  mediaUrl?: string | null;

  @ApiPropertyOptional({
    description: 'Relative local storage path for disk cleanup upon story deletion/expiration',
    example: 'stories/images/1731000-photo.jpg',
  })
  @IsOptional()
  @IsString()
  mediaPath?: string | null;

  @ApiPropertyOptional({
    description: 'File size in bytes',
    example: 1048576,
  })
  @IsOptional()
  @IsInt()
  mediaSize?: number | null;

  @ApiPropertyOptional({
    description: 'MIME type of media',
    example: 'image/jpeg',
  })
  @IsOptional()
  @IsString()
  mediaMimeType?: string | null;

  @ApiPropertyOptional({
    description: 'Type of media: IMAGE or VIDEO',
    enum: ['IMAGE', 'VIDEO'],
    default: 'IMAGE',
  })
  @IsOptional()
  @IsIn(['IMAGE', 'VIDEO'])
  mediaType?: 'IMAGE' | 'VIDEO' = 'IMAGE';

  @ApiPropertyOptional({
    description: 'Story duration in milliseconds (default: 5000ms for images)',
    default: 5000,
    minimum: 1000,
    maximum: 60000,
  })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  duration?: number = 5000;

  @ApiPropertyOptional({
    description: 'Optional story text caption',
    maxLength: 300,
    example: 'Golden hour at the studio ✨',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  caption?: string;

  @ApiPropertyOptional({
    description: 'Geographic location tag',
    maxLength: 100,
    example: 'Barcelona, Spain',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string;

  @ApiPropertyOptional({
    description: 'Swipe-up / sticker link call-to-action text',
    maxLength: 50,
    example: 'Read More',
  })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  linkText?: string;

  @ApiPropertyOptional({
    description: 'Destination URL for story link sticker',
    example: 'https://example.com/blog/article-1',
  })
  @IsOptional()
  @IsString()
  linkUrl?: string;

  @ApiPropertyOptional({
    description: 'Rich text overlays array',
  })
  @IsOptional()
  textOverlays?: StoryTextOverlayDto[];

  @ApiPropertyOptional({
    description: 'Interactive stickers array',
  })
  @IsOptional()
  stickers?: StoryStickerDto[];

  @ApiPropertyOptional({
    description: 'Background soundtrack metadata',
  })
  @IsOptional()
  audio?: StoryAudioDto;

  @ApiPropertyOptional({
    description: 'Background gradient/solid color for text stories',
  })
  @IsOptional()
  background?: StoryBackgroundDto;

  @ApiPropertyOptional({
    description: 'Non-destructive media edit settings for server-side video export',
  })
  @IsOptional()
  mediaEdit?: StoryMediaEditDto;

  @ApiPropertyOptional({
    description: 'Interactive poll creation payload',
  })
  @IsOptional()
  poll?: PollCreateInputDto;
}

export class UpdateStoryDto {
  @ApiPropertyOptional({ description: 'Updated direct accessible URL to uploaded story media' })
  @IsOptional()
  @IsString()
  mediaUrl?: string | null;

  @ApiPropertyOptional({ description: 'Updated relative local storage path scoped under user ID' })
  @IsOptional()
  @IsString()
  mediaPath?: string | null;

  @ApiPropertyOptional({ description: 'Updated file size in bytes' })
  @IsOptional()
  @IsInt()
  mediaSize?: number | null;

  @ApiPropertyOptional({ description: 'Updated MIME type of media' })
  @IsOptional()
  @IsString()
  mediaMimeType?: string | null;

  @ApiPropertyOptional({ enum: ['IMAGE', 'VIDEO'] })
  @IsOptional()
  @IsIn(['IMAGE', 'VIDEO'])
  mediaType?: 'IMAGE' | 'VIDEO';

  @ApiPropertyOptional({ minimum: 1000, maximum: 60000 })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  duration?: number;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  caption?: string | null;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string | null;

  @ApiPropertyOptional({ maxLength: 50 })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  linkText?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  linkUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  textOverlays?: StoryTextOverlayDto[] | null;

  @ApiPropertyOptional()
  @IsOptional()
  stickers?: StoryStickerDto[] | null;

  @ApiPropertyOptional()
  @IsOptional()
  audio?: StoryAudioDto | null;

  @ApiPropertyOptional()
  @IsOptional()
  background?: StoryBackgroundDto | null;
}
