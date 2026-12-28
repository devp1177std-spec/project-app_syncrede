import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  FeedPostDto,
  PostCommentDto,
  PostCommentsResponseDto,
  PostPollDto,
} from '@social/types';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { PostsService } from './posts.service';
import { CreatePostDto } from './dto/create-post.dto';
import {
  CreatePostCommentDto,
  GetPostCommentsQueryDto,
  VotePostPollDto,
} from './dto/post-actions.dto';
import {
  FeedPostResponseDto,
  LikeActionResponseDto,
  PostCommentResponseDto,
  PostCommentsPaginatedResponseDto,
  PostPollResponseDto,
  RecordPostViewResponseDto,
  SaveActionResponseDto,
} from './dto/post-response.dto';

@ApiTags('posts')
@Controller('posts')
export class PostsController {
  constructor(private readonly postsService: PostsService) {}

  @Post()
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a post (IMAGE, VIDEO, ALBUM, TEXT, POLL, or REEL)' })
  @ApiResponse({ status: 201, type: FeedPostResponseDto })
  async createPost(
    @CurrentUser() user: any,
    @Body() dto: CreatePostDto,
  ): Promise<FeedPostDto> {
    return this.postsService.createPost(user.id, dto);
  }

  @Get(':id')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({ summary: 'Get a single post by ID (enforces privacy and blocks)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: FeedPostResponseDto })
  async getPostById(
    @Param('id') postId: string,
    @CurrentUser() user?: any,
  ): Promise<FeedPostDto> {
    return this.postsService.getPostById(postId, user?.id);
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Soft-delete a post and schedule delayed media purge' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, description: 'Post soft-deleted' })
  async deletePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ success: boolean; deletedPostId: string }> {
    return this.postsService.deletePost(postId, user.id, user.role);
  }

  @Post(':id/view')
  @UseGuards(OptionalAuthGuard)
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Record a view on a post (skips self-views, deduplicated via Redis)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: RecordPostViewResponseDto })
  async recordView(
    @Param('id') postId: string,
    @CurrentUser() user?: any,
  ): Promise<{ postId: string; viewCount: number; counted: boolean }> {
    return this.postsService.recordView(postId, user?.id);
  }

  @Post(':id/share')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record a share on a post and log recommendation event' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  async sharePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
    @Body() body?: { surface?: 'HOME' | 'REELS'; channel?: string },
  ): Promise<{ postId: string; shareCount: number }> {
    return this.postsService.sharePost(postId, user.id, body?.surface, body?.channel);
  }

  @Post(':id/like')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Like a post (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: LikeActionResponseDto })
  async likePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ liked: boolean; likeCount: number }> {
    return this.postsService.likePost(postId, user.id);
  }

  @Delete(':id/like')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unlike a post (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: LikeActionResponseDto })
  async unlikePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ liked: boolean; likeCount: number }> {
    return this.postsService.unlikePost(postId, user.id);
  }

  @Post(':id/save')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Save/bookmark a post (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: SaveActionResponseDto })
  async savePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ saved: boolean }> {
    return this.postsService.savePost(postId, user.id);
  }

  @Delete(':id/save')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unsave/remove bookmark from a post (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: SaveActionResponseDto })
  async unsavePost(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ saved: boolean }> {
    return this.postsService.unsavePost(postId, user.id);
  }

  @Post(':id/not-interested')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Mark a post as Not Interested and hide it from feeds (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  async markNotInterested(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ hidden: boolean; postId: string }> {
    return this.postsService.markNotInterested(postId, user.id);
  }

  @Delete(':id/not-interested')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Undo Not Interested for a post (idempotent)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  async unmarkNotInterested(
    @Param('id') postId: string,
    @CurrentUser() user: any,
  ): Promise<{ hidden: boolean; postId: string }> {
    return this.postsService.unmarkNotInterested(postId, user.id);
  }

  @Get(':id/comments')
  @UseGuards(OptionalAuthGuard)
  @ApiOperation({ summary: 'List comments or replies for a post (cursor paginated)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiQuery({ name: 'parentId', required: false })
  @ApiQuery({ name: 'order', enum: ['asc', 'desc'], required: false })
  @ApiResponse({ status: 200, type: PostCommentsPaginatedResponseDto })
  async getComments(
    @Param('id') postId: string,
    @Query() query: GetPostCommentsQueryDto,
    @CurrentUser() user?: any,
  ): Promise<PostCommentsResponseDto> {
    return this.postsService.getComments(postId, query, user?.id);
  }

  @Post(':id/comments')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a comment or reply on a post' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 201, type: PostCommentResponseDto })
  async createComment(
    @Param('id') postId: string,
    @CurrentUser() user: any,
    @Body() dto: CreatePostCommentDto,
  ): Promise<PostCommentDto> {
    return this.postsService.createComment(postId, user.id, dto);
  }

  @Delete(':id/comments/:commentId')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Soft-delete a post comment (comment author, post owner, or admin)' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiParam({ name: 'commentId', description: 'Comment ID' })
  @ApiResponse({ status: 200, description: 'Comment deleted' })
  async deleteComment(
    @Param('id') postId: string,
    @Param('commentId') commentId: string,
    @CurrentUser() user: any,
  ): Promise<{ success: boolean; deletedCommentId: string }> {
    return this.postsService.deleteComment(postId, commentId, user.id, user.role);
  }

  @Post(':id/poll/vote')
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cast or change a vote on an open post poll' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  @ApiResponse({ status: 200, type: PostPollResponseDto })
  async votePoll(
    @Param('id') postId: string,
    @CurrentUser() user: any,
    @Body() dto: VotePostPollDto,
  ): Promise<PostPollDto> {
    return this.postsService.votePoll(postId, user.id, dto.optionId);
  }
}

