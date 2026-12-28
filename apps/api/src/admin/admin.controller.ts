import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type {
  AdminLiveListResponseDto,
  AdminPostDto,
  AdminPostsListResponseDto,
  AdminStatsDto,
  AdminStoriesListResponseDto,
  AdminUserDto,
  AdminUsersListResponseDto,
  AdminVerificationsListResponseDto,
} from '@social/types';
import {
  adminCreateUserSchema,
  adminListLiveQuerySchema,
  adminListPostsQuerySchema,
  adminListStoriesQuerySchema,
  adminListUsersQuerySchema,
  adminListVerificationsQuerySchema,
  adminUpdatePostSchema,
  adminUpdateUserSchema,
} from '@social/validation';
import { z } from 'zod';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { AdminService } from './admin.service';

function parseOrThrow<T>(schema: z.ZodType<T, any, any>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException({
      message: result.error.errors.map((e) => `${e.path.join('.') || 'field'}: ${e.message}`),
      error: 'Validation failed',
    });
  }
  return result.data;
}

@ApiTags('admin')
@Controller('admin')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
@ApiBearerAuth()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // ==========================================
  // STATIC OVERVIEW & LIST ROUTES FIRST
  // ==========================================

  @Get('stats')
  @ApiOperation({ summary: 'Get platform KPI counts for admin dashboard' })
  async getStats(): Promise<AdminStatsDto> {
    return this.adminService.getStats();
  }

  @Get('users')
  @ApiOperation({ summary: 'Paginated list of users with search and filters' })
  async listUsers(@Query() query: Record<string, unknown>): Promise<AdminUsersListResponseDto> {
    const parsed = parseOrThrow(adminListUsersQuerySchema, query);
    return this.adminService.listUsers(parsed);
  }

  @Post('users')
  @ApiOperation({ summary: 'Create a user record for admin seeding/testing' })
  async createUser(@Body() body: unknown): Promise<AdminUserDto> {
    const parsed = parseOrThrow(adminCreateUserSchema, body);
    return this.adminService.createUser(parsed);
  }

  @Get('posts')
  @ApiOperation({ summary: 'Paginated list of posts with filters' })
  async listPosts(@Query() query: Record<string, unknown>): Promise<AdminPostsListResponseDto> {
    const parsed = parseOrThrow(adminListPostsQuerySchema, query);
    return this.adminService.listPosts(parsed);
  }

  @Get('stories')
  @ApiOperation({ summary: 'Paginated list of active unexpired stories' })
  async listStories(@Query() query: Record<string, unknown>): Promise<AdminStoriesListResponseDto> {
    const parsed = parseOrThrow(adminListStoriesQuerySchema, query);
    return this.adminService.listStories(parsed);
  }

  @Get('verifications')
  @ApiOperation({ summary: 'Paginated list of identity verification requests' })
  async listVerifications(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminVerificationsListResponseDto> {
    const parsed = parseOrThrow(adminListVerificationsQuerySchema, query);
    return this.adminService.listVerifications(parsed);
  }

  @Get('live')
  @ApiOperation({ summary: 'Paginated list of active and recent live streams' })
  async listLiveSessions(
    @Query() query: Record<string, unknown>,
  ): Promise<AdminLiveListResponseDto> {
    const parsed = parseOrThrow(adminListLiveQuerySchema, query);
    return this.adminService.listLiveSessions(parsed);
  }

  // ==========================================
  // PARAMETERIZED ROUTES
  // ==========================================

  @Get('users/:id')
  @ApiOperation({ summary: 'Get full user details by ID' })
  @ApiParam({ name: 'id', description: 'User ID' })
  async getUserById(@Param('id') id: string): Promise<AdminUserDto> {
    return this.adminService.getUserById(id);
  }

  @Patch('users/:id')
  @ApiOperation({ summary: 'Update user fields (prevents admin self-demotion)' })
  @ApiParam({ name: 'id', description: 'User ID' })
  async updateUser(
    @CurrentUser() admin: any,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AdminUserDto> {
    const parsed = parseOrThrow(adminUpdateUserSchema, body);
    return this.adminService.updateUser(admin.id, id, parsed);
  }

  @Delete('users/:id')
  @ApiOperation({ summary: 'Delete user (prevents admin self-deletion)' })
  @ApiParam({ name: 'id', description: 'User ID' })
  async deleteUser(
    @CurrentUser() admin: any,
    @Param('id') id: string,
  ): Promise<{ success: boolean; deletedUserId: string }> {
    return this.adminService.deleteUser(admin.id, id);
  }

  @Patch('posts/:id')
  @ApiOperation({ summary: 'Update post caption or visibility' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  async updatePost(@Param('id') id: string, @Body() body: unknown): Promise<AdminPostDto> {
    const parsed = parseOrThrow(adminUpdatePostSchema, body);
    return this.adminService.updatePost(id, parsed);
  }

  @Delete('posts/:id')
  @ApiOperation({ summary: 'Soft-delete post via PostsService' })
  @ApiParam({ name: 'id', description: 'Post ID' })
  async deletePost(
    @CurrentUser() admin: any,
    @Param('id') id: string,
  ): Promise<{ success: boolean; deletedPostId: string }> {
    return this.adminService.deletePost(admin.id, id);
  }
}
