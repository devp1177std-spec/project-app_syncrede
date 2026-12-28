import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export class InitiateCallDto {
  @ApiProperty({ description: 'Direct conversation ID' })
  @IsString()
  @MaxLength(100)
  conversationId!: string;

  @ApiProperty({ enum: ['VOICE', 'VIDEO'] })
  @IsIn(['VOICE', 'VIDEO'])
  type!: 'VOICE' | 'VIDEO';
}

export class EndCallDto {
  @ApiPropertyOptional({ description: 'Optional reason for ending/failing the call' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reason?: string;

  @ApiPropertyOptional({ enum: ['ENDED', 'FAILED'] })
  @IsOptional()
  @IsIn(['ENDED', 'FAILED'])
  status?: 'ENDED' | 'FAILED';
}

export class CallDeviceDto {
  @ApiPropertyOptional({ description: 'Optional client device/tab ID for multi-device sync' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  deviceId?: string;
}
