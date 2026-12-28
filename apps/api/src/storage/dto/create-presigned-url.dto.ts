import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsPositive, IsString, Max } from 'class-validator';
import type { StorageUploadPurpose } from '@social/types';

export class CreatePresignedUrlDto {
  @ApiProperty({
    description: 'Name of the file including extension',
    example: 'avatar-123.jpg',
  })
  @IsString()
  @IsNotEmpty()
  filename: string;

  @ApiProperty({
    description: 'MIME type of the file',
    example: 'image/jpeg',
  })
  @IsString()
  @IsNotEmpty()
  contentType: string;

  @ApiPropertyOptional({
    description: 'File size in bytes (enforced against MAX_VIDEO_UPLOAD_MB for videos)',
    example: 1048576,
  })
  @IsOptional()
  @IsPositive()
  @Max(500 * 1024 * 1024)
  fileSize?: number;

  @ApiPropertyOptional({
    description: 'Upload purpose determining storage key layout and validation rules',
    enum: ['avatar', 'cover', 'story', 'post', 'reel', 'chat'],
    example: 'post',
  })
  @IsOptional()
  @IsIn(['avatar', 'cover', 'story', 'post', 'reel', 'chat'])
  purpose?: StorageUploadPurpose;
}
