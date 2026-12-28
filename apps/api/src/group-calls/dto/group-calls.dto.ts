import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class InitiateGroupCallDto {
  @ApiProperty({ description: 'Group ID to start the call in' })
  @IsString()
  @MaxLength(100)
  groupId!: string;

  @ApiProperty({ enum: ['VOICE', 'VIDEO'] })
  @IsIn(['VOICE', 'VIDEO'])
  type!: 'VOICE' | 'VIDEO';

  @ApiProperty({
    description: 'Selected group member user IDs to invite (caller is automatically joined)',
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  inviteeIds!: string[];
}

export class InviteGroupCallMembersDto {
  @ApiProperty({
    description: 'Eligible group member user IDs to invite into the ongoing call',
    type: [String],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  userIds!: string[];
}

export class GroupCallDeviceDto {
  @ApiPropertyOptional({ description: 'Optional client device/tab ID for multi-device sync' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceId?: string;
}

export class EndGroupCallDto {
  @ApiPropertyOptional({ description: 'Optional reason for ending the group call' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reason?: string;
}

export class UpdateGroupCallMediaStateDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isMuted?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isCameraOn?: boolean;
}
