import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ChatMessageType } from '@social/types';

export class CreateMessageRequestDto {
  @ApiProperty({ description: 'ID or username of the recipient user' })
  @IsString()
  @IsNotEmpty()
  recipientId!: string;
}

export class ChatAttachmentInputDtoClass {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  storageKey!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  mimeType!: string;

  @IsInt()
  @Min(1)
  @Max(50 * 1024 * 1024)
  fileSize!: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  thumbnailKey?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60 * 60 * 1000)
  durationMs?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  width?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  height?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(120)
  @IsNumber({}, { each: true })
  waveform?: number[] | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  order?: number;
}

export class CreateChatPollInputDtoClass {
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  question!: string;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  options!: string[];

  @IsOptional()
  @IsBoolean()
  allowMultiple?: boolean;

  @IsOptional()
  @IsBoolean()
  showResults?: boolean;

  @IsOptional()
  @IsBoolean()
  allowVoteChange?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(720)
  expiresInHours?: number | null;
}

export class ChatLocationDtoClass {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string | null;
}

export class SendDirectMessageDto {
  @ApiPropertyOptional({
    description: 'Message type',
    enum: [
      'TEXT',
      'IMAGE',
      'VIDEO',
      'AUDIO',
      'DOCUMENT',
      'VOICE',
      'POLL',
      'LOCATION',
      'SHARED_POST',
    ],
    default: 'TEXT',
  })
  @IsOptional()
  @IsIn([
    'TEXT',
    'IMAGE',
    'VIDEO',
    'AUDIO',
    'DOCUMENT',
    'VOICE',
    'POLL',
    'LOCATION',
    'SHARED_POST',
  ])
  type?: ChatMessageType;

  @ApiPropertyOptional({ description: 'Message text or caption' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  text?: string;

  @ApiPropertyOptional({ description: 'Referenced post/reel ID for SHARED_POST messages' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sharedPostId?: string;

  @ApiPropertyOptional({ description: 'Uploaded chat attachments metadata' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ChatAttachmentInputDtoClass)
  attachments?: ChatAttachmentInputDtoClass[];

  @ApiPropertyOptional({ description: 'Poll definition for POLL message type' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateChatPollInputDtoClass)
  poll?: CreateChatPollInputDtoClass;

  @ApiPropertyOptional({ description: 'Location coordinates and metadata for LOCATION message type' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChatLocationDtoClass)
  location?: ChatLocationDtoClass;
}

export class ShareContentToChatDto {
  @ApiProperty({ description: 'ID of the post or reel being shared' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  postId!: string;

  @ApiProperty({ description: 'Existing accepted direct conversation IDs' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  conversationIds!: string[];

  @ApiPropertyOptional({ description: 'Optional message text sent with the shared content' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  text?: string;

  @ApiPropertyOptional({ description: 'Optional uploaded chat attachments metadata' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ChatAttachmentInputDtoClass)
  attachments?: ChatAttachmentInputDtoClass[];

  @ApiPropertyOptional({ description: 'Optional poll payload sent with the shared content' })
  @IsOptional()
  @ValidateNested()
  @Type(() => CreateChatPollInputDtoClass)
  poll?: CreateChatPollInputDtoClass;

  @ApiPropertyOptional({ description: 'Optional location payload sent with the shared content' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ChatLocationDtoClass)
  location?: ChatLocationDtoClass;
}

export class VoteChatPollDto {
  @ApiProperty({ description: 'Selected poll option IDs (empty array to remove vote if allowed)' })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  optionIds!: string[];
}

export class MarkConversationReadDto {
  @ApiPropertyOptional({ description: 'ISO timestamp of the latest message viewed by the user' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  upTo?: string;

  @ApiPropertyOptional({ description: 'ID of the latest message viewed by the user (for deterministic tie-breaking)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  lastMessageId?: string;
}
