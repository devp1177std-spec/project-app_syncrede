import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PostType, PostVisibility, MediaAssetType } from '@social/types';

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimStringArray = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((item) => (typeof item === 'string' ? item.trim() : item))
    : value;

export class CreatePostMediaDto {
  @ApiProperty({ example: '/api/storage/files/users/u1/posts/images/photo.jpg' })
  @IsString()
  @Matches(/^(https?:\/\/|\/api\/storage\/files\/)/i, {
    message: 'url must be an http(s) URL or a valid /api/storage/files/ path',
  })
  url: string;

  @ApiPropertyOptional({ example: 'users/u1/posts/images/photo.jpg', nullable: true })
  @IsOptional()
  @IsString()
  path?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @Matches(/^(https?:\/\/|\/api\/storage\/files\/)/i, {
    message: 'thumbnailUrl must be an http(s) URL or a valid /api/storage/files/ path',
  })
  thumbnailUrl?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  thumbnailPath?: string | null;

  @ApiProperty({ enum: ['IMAGE', 'VIDEO'], example: 'IMAGE' })
  @IsIn(['IMAGE', 'VIDEO'])
  type: MediaAssetType;

  @ApiPropertyOptional({ example: 'image/jpeg', nullable: true })
  @IsOptional()
  @IsString()
  mimeType?: string | null;

  @ApiPropertyOptional({ example: 102400, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @IsPositive()
  size?: number | null;

  @ApiPropertyOptional({ example: 1080, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  width?: number | null;

  @ApiPropertyOptional({ example: 1080, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  height?: number | null;

  @ApiPropertyOptional({ example: 15000, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  @Max(180000)
  durationMs?: number | null;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(20)
  order?: number;
}

export class CreatePostPollDto {
  @ApiProperty({ example: 'Which architecture should we ship first?', maxLength: 200 })
  @Transform(trimString)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  question: string;

  @ApiProperty({ example: ['Option A', 'Option B', 'Option C'], minItems: 2, maxItems: 4 })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(4)
  @Transform(trimStringArray)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(60, { each: true })
  options: string[];

  @ApiPropertyOptional({ example: 24, minimum: 1, maximum: 168, nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(168)
  expiresInHours?: number | null;
}

export class PostTextOverlayDto {
  @ApiProperty({ example: 'txt-1' })
  @IsString()
  id: string;

  @ApiProperty({ example: 'Hello world' })
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  text: string;

  @ApiPropertyOptional({ default: '#ffffff' })
  @IsOptional()
  @IsString()
  color: string = '#ffffff';

  @ApiPropertyOptional({ default: 'rgba(0, 0, 0, 0.65)' })
  @IsOptional()
  @IsString()
  bgColor: string = 'rgba(0, 0, 0, 0.65)';

  @ApiPropertyOptional({ enum: ['left', 'center', 'right'], default: 'center' })
  @IsOptional()
  @IsIn(['left', 'center', 'right'])
  alignment: 'left' | 'center' | 'right' = 'center';

  @ApiPropertyOptional({ default: 50 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  x: number = 50;

  @ApiPropertyOptional({ default: 42 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  y: number = 42;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  scale?: number = 1;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rotation?: number = 0;
}

export class PostAudioDto {
  @ApiProperty({ example: 'track-1' })
  @IsString()
  trackId: string;

  @ApiProperty({ example: 'Golden Hour Aesthetic' })
  @IsString()
  title: string;

  @ApiProperty({ example: 'Nova Beats' })
  @IsString()
  artist: string;

  @ApiProperty({ example: 'https://cdn.freesound.org/previews/655/655385_11861866-lq.mp3' })
  @IsString()
  audioUrl: string;

  @ApiPropertyOptional({ default: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  volume: number = 100;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  startOffset?: number = 0;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  duration?: number;
}

export class PostBackgroundDto {
  @ApiProperty({ enum: ['solid', 'gradient'] })
  @IsIn(['solid', 'gradient'])
  type: 'solid' | 'gradient';

  @ApiProperty({ example: 'linear-gradient(135deg, #6366f1 0%, #a855f7 50%, #ec4899 100%)' })
  @IsString()
  @MinLength(1)
  value: string;
}

@ValidatorConstraint({ name: 'createPostRules', async: false })
export class CreatePostRulesConstraint implements ValidatorConstraintInterface {
  private lastError = 'Invalid post payload for type';

  validate(_value: unknown, args: ValidationArguments): boolean {
    const dto = args.object as CreatePostDto;
    const type = dto.type ?? 'IMAGE';
    const media = Array.isArray(dto.media) ? dto.media : [];
    const hasMedia = media.length > 0;
    const hasCaption = typeof dto.caption === 'string' && dto.caption.trim().length > 0;

    if (type === 'TEXT') {
      if (!hasCaption) {
        this.lastError = 'TEXT posts require a non-empty caption';
        return false;
      }
      if (hasMedia) {
        this.lastError = 'TEXT posts cannot include media';
        return false;
      }
    }

    if (type === 'POLL') {
      if (!dto.poll) {
        this.lastError = 'POLL posts require a poll payload';
        return false;
      }
      if (hasMedia) {
        this.lastError = 'POLL posts cannot include media';
        return false;
      }
    }

    if (type === 'IMAGE') {
      if (media.length !== 1 || media[0]?.type !== 'IMAGE') {
        this.lastError = 'IMAGE posts require exactly 1 IMAGE media item';
        return false;
      }
    }

    if (type === 'VIDEO') {
      if (media.length !== 1 || media[0]?.type !== 'VIDEO') {
        this.lastError = 'VIDEO posts require exactly 1 VIDEO media item';
        return false;
      }
    }

    if (type === 'ALBUM') {
      if (media.length < 2 || media.length > 10) {
        this.lastError = 'ALBUM posts require between 2 and 10 media items';
        return false;
      }
    }

    if (type === 'REEL') {
      if (hasMedia) {
        if (media.length !== 1 || media[0]?.type !== 'VIDEO') {
          this.lastError = 'REEL posts with media require exactly 1 VIDEO media item';
          return false;
        }
      } else if (!hasCaption && !dto.poll) {
        this.lastError = 'REEL posts require a VIDEO, caption, or poll';
        return false;
      }
    }

    return true;
  }

  defaultMessage(): string {
    return this.lastError;
  }
}

export class CreatePostDto {
  @ApiPropertyOptional({
    enum: ['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL'],
    default: 'IMAGE',
  })
  @IsOptional()
  @IsIn(['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL'])
  @Validate(CreatePostRulesConstraint)
  type: PostType = 'IMAGE';

  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(2000)
  caption?: string;

  @ApiPropertyOptional({ enum: ['PUBLIC', 'FOLLOWERS'], default: 'PUBLIC' })
  @IsOptional()
  @IsIn(['PUBLIC', 'FOLLOWERS'])
  visibility: PostVisibility = 'PUBLIC';

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(100)
  location?: string;

  @ApiPropertyOptional({ type: [String], maxItems: 20 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Transform(trimStringArray)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(40, { each: true })
  tags?: string[];

  @ApiPropertyOptional({ type: [String], minItems: 1, maxItems: 3 })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @Transform(trimStringArray)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(64, { each: true })
  topicIds?: string[];

  @ApiPropertyOptional({ type: [String], maxItems: 20 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Transform(trimStringArray)
  @IsString({ each: true })
  @MinLength(1, { each: true })
  @MaxLength(50, { each: true })
  hashtags?: string[];

  @ApiPropertyOptional({ type: () => [CreatePostMediaDto], maxItems: 10 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => CreatePostMediaDto)
  media?: CreatePostMediaDto[];

  @ApiPropertyOptional({ type: () => [PostTextOverlayDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PostTextOverlayDto)
  textOverlays?: PostTextOverlayDto[];

  @ApiPropertyOptional({ type: () => PostAudioDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PostAudioDto)
  audio?: PostAudioDto;

  @ApiPropertyOptional({ type: () => PostBackgroundDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => PostBackgroundDto)
  background?: PostBackgroundDto;

  @ApiPropertyOptional({ minimum: 1000, maximum: 180000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1000)
  @Max(180000)
  durationMs?: number;

  @ApiPropertyOptional({ type: () => CreatePostPollDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreatePostPollDto)
  poll?: CreatePostPollDto;
}
