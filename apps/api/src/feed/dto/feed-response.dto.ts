import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FeedPostResponseDto } from '../../posts/dto/post-response.dto';

export class FeedResponseSwaggerDto {
  @ApiProperty({ type: () => [FeedPostResponseDto] })
  items: FeedPostResponseDto[];

  @ApiPropertyOptional()
  nextCursor?: string;

  @ApiProperty()
  hasMore: boolean;
}
