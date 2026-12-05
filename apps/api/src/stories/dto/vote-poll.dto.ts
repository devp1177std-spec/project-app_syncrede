import { IsIn, IsNotEmpty } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class VotePollDto {
  @ApiProperty({
    description: 'Poll voting option choice',
    enum: ['A', 'B'],
    example: 'A',
  })
  @IsNotEmpty()
  @IsIn(['A', 'B'])
  option: 'A' | 'B';
}

