import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ChatMessageType } from '@social/types';
import {
  ChatAttachmentInputDtoClass,
  ChatLocationDtoClass,
  CreateChatPollInputDtoClass,
} from '../../messages/dto/messages.dto';

export class CreateGroupDto {
  @ApiProperty({ description: 'Group name', maxLength: 80 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @ApiPropertyOptional({ description: 'Optional group description', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({ description: 'Optional group profile image URL' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string | null;

  @ApiPropertyOptional({ description: 'Initial member user IDs (creator is added automatically)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  memberIds?: string[];

  @ApiPropertyOptional({ description: 'Whether the group is private', default: false })
  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;
}

export class UpdateGroupDto {
  @ApiPropertyOptional({ description: 'Updated group name', maxLength: 80 })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ description: 'Updated group description', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ description: 'Updated group profile image URL' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  imageUrl?: string | null;
}

export class AddGroupMembersDto {
  @ApiProperty({ description: 'User IDs to add to the group' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsString({ each: true })
  memberIds!: string[];
}

export class UpdateGroupMemberRoleDto {
  @ApiProperty({ enum: ['ADMIN', 'MEMBER'], description: 'New role for the group member' })
  @IsString()
  @IsIn(['ADMIN', 'MEMBER'])
  role!: 'ADMIN' | 'MEMBER';
}

export class SendGroupMessageDto {
  @ApiPropertyOptional({
    description: 'Message type',
    enum: ['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE', 'POLL', 'LOCATION'],
    default: 'TEXT',
  })
  @IsOptional()
  @IsIn(['TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'DOCUMENT', 'VOICE', 'POLL', 'LOCATION'])
  type?: ChatMessageType;

  @ApiPropertyOptional({ description: 'Group message text or caption', maxLength: 4000 })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  text?: string;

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
