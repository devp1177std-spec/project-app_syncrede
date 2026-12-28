import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class PostMediaResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() url: string;
  @ApiPropertyOptional({ nullable: true }) path?: string | null;
  @ApiPropertyOptional({ nullable: true }) thumbnailUrl?: string | null;
  @ApiProperty({ enum: ['IMAGE', 'VIDEO'] }) type: 'IMAGE' | 'VIDEO';
  @ApiPropertyOptional({ nullable: true }) mimeType?: string | null;
  @ApiPropertyOptional({ nullable: true }) size?: number | null;
  @ApiPropertyOptional({ nullable: true }) width?: number | null;
  @ApiPropertyOptional({ nullable: true }) height?: number | null;
  @ApiPropertyOptional({ nullable: true }) durationMs?: number | null;
  @ApiProperty({ enum: ['UPLOADING', 'PROCESSING', 'READY', 'FAILED'] })
  processingStatus: 'UPLOADING' | 'PROCESSING' | 'READY' | 'FAILED';
  @ApiProperty() order: number;
}

export class PostPollOptionResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() text: string;
  @ApiProperty() order: number;
  @ApiProperty() voteCount: number;
}

export class PostPollResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() postId: string;
  @ApiProperty() question: string;
  @ApiPropertyOptional({ nullable: true }) expiresAt?: string | null;
  @ApiProperty() isClosed: boolean;
  @ApiProperty() totalVotes: number;
  @ApiProperty({ type: () => [PostPollOptionResponseDto] }) options: PostPollOptionResponseDto[];
  @ApiPropertyOptional({ nullable: true }) userVotedOptionId?: string | null;
}

export class PostAuthorResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() username: string;
  @ApiProperty() displayName: string;
  @ApiPropertyOptional({ nullable: true }) avatarUrl: string | null;
  @ApiProperty() isVerified: boolean;
  @ApiPropertyOptional({ nullable: true }) location?: string | null;
  @ApiProperty() isFollowing: boolean;
}

export class PostCommentResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() postId: string;
  @ApiPropertyOptional({ nullable: true }) parentId?: string | null;
  @ApiProperty() text: string;
  @ApiProperty() createdAt: string;
  @ApiProperty() updatedAt: string;
  @ApiProperty() author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
    isVerified: boolean;
  };
  @ApiPropertyOptional() replyCount?: number;
}

export class FeedPostResponseDto {
  @ApiProperty() id: string;
  @ApiProperty() authorId: string;
  @ApiProperty({ type: () => PostAuthorResponseDto }) author: PostAuthorResponseDto;
  @ApiProperty({ enum: ['IMAGE', 'VIDEO', 'ALBUM', 'TEXT', 'POLL', 'REEL', 'LIVE'] }) type: string;
  @ApiProperty({ enum: ['PUBLIC', 'FOLLOWERS'] }) visibility: string;
  @ApiPropertyOptional({ nullable: true }) caption?: string | null;
  @ApiPropertyOptional({ nullable: true }) location?: string | null;
  @ApiProperty({ type: [String] }) tags: string[];
  @ApiProperty({ type: () => [PostMediaResponseDto] }) media: PostMediaResponseDto[];
  @ApiPropertyOptional({ nullable: true }) durationMs?: number | null;
  @ApiProperty({ enum: ['UPLOADING', 'PROCESSING', 'READY', 'FAILED'] }) processingStatus: string;
  @ApiPropertyOptional({ nullable: true }) processingError?: string | null;
  @ApiPropertyOptional({ type: () => PostPollResponseDto, nullable: true }) poll?: PostPollResponseDto | null;
  @ApiProperty() likeCount: number;
  @ApiProperty() commentCount: number;
  @ApiProperty() shareCount: number;
  @ApiProperty() viewCount: number;
  @ApiProperty() likedByMe: boolean;
  @ApiProperty() savedByMe: boolean;
  @ApiPropertyOptional({ type: () => [PostCommentResponseDto] })
  commentsPreview?: PostCommentResponseDto[];
  @ApiProperty() createdAt: string;
  @ApiProperty() updatedAt: string;
}

export class PostCommentsPaginatedResponseDto {
  @ApiProperty({ type: () => [PostCommentResponseDto] }) items: PostCommentResponseDto[];
  @ApiPropertyOptional() nextCursor?: string;
  @ApiProperty() hasMore: boolean;
}

export class LikeActionResponseDto {
  @ApiProperty() liked: boolean;
  @ApiProperty() likeCount: number;
}

export class SaveActionResponseDto {
  @ApiProperty() saved: boolean;
}

export class RecordPostViewResponseDto {
  @ApiProperty() postId: string;
  @ApiProperty() viewCount: number;
  @ApiProperty() counted: boolean;
}
