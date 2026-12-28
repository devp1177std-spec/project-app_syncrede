import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { CursorPaginationQueryDto } from './cursor-pagination.dto';

export class SearchUsersQueryDto extends CursorPaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Search query matching username or full name',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}
