import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../common/guards/auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  AddGroupMembersDto,
  CreateGroupDto,
  SendGroupMessageDto,
  UpdateGroupDto,
  UpdateGroupMemberRoleDto,
} from './dto/groups.dto';
import { MarkConversationReadDto } from '../messages/dto/messages.dto';
import { GroupsService } from './groups.service';

@ApiTags('groups')
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller('groups')
export class GroupsController {
  constructor(private readonly groupsService: GroupsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new group and initialize its conversation' })
  async createGroup(@CurrentUser() user: any, @Body() body: CreateGroupDto) {
    return this.groupsService.createGroup(user.id, body);
  }

  @Get()
  @ApiOperation({ summary: 'List real groups from the database' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'joinedOnly', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  async listGroups(
    @CurrentUser() user: any,
    @Query('q') q?: string,
    @Query('joinedOnly') joinedOnly?: string,
    @Query('limit') limit?: string,
    @Query('cursor') cursor?: string,
  ) {
    return this.groupsService.listGroups(user.id, {
      q,
      joinedOnly: joinedOnly === 'true' || joinedOnly === '1',
      limit: limit ? Number(limit) : undefined,
      cursor,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get group details and members' })
  async getGroupById(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.getGroupById(id, user.id);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update group name, description, or profile image (admins only)' })
  async updateGroup(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: UpdateGroupDto,
  ) {
    return this.groupsService.updateGroup(id, user.id, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Delete a group and its conversation history (creator only)' })
  async deleteGroup(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.deleteGroup(id, user.id);
  }

  @Post(':id/members')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Add members to a group (admins only)' })
  async addMembers(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: AddGroupMembersDto,
  ) {
    return this.groupsService.addMembers(id, user.id, body.memberIds);
  }

  @Delete(':id/members/:userId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Remove a member from a group (admins only)' })
  async removeMember(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
  ) {
    return this.groupsService.removeMember(id, user.id, targetUserId);
  }

  @Patch(':id/members/:userId/role')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Promote or demote a group member role (admins only)' })
  async updateMemberRole(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('userId') targetUserId: string,
    @Body() body: UpdateGroupMemberRoleDto,
  ) {
    return this.groupsService.updateMemberRole(id, user.id, targetUserId, body.role);
  }

  @Post(':id/join')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Join a public group' })
  async joinGroup(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.joinGroup(id, user.id);
  }

  @Post(':id/requests')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Request to join a private group' })
  async requestJoinGroup(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.requestJoinGroup(id, user.id);
  }

  @Delete(':id/requests/me')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel the current user pending join request for a group' })
  async cancelJoinRequest(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.cancelJoinRequest(id, user.id);
  }

  @Get(':id/requests')
  @ApiOperation({ summary: 'List pending join requests for a private group (admins only)' })
  async listJoinRequests(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.listJoinRequests(id, user.id);
  }

  @Post(':id/requests/:requestId/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a pending join request (admins only)' })
  async approveJoinRequest(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
  ) {
    return this.groupsService.approveJoinRequest(id, requestId, user.id);
  }

  @Post(':id/requests/:requestId/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reject a pending join request (admins only)' })
  async rejectJoinRequest(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Param('requestId') requestId: string,
  ) {
    return this.groupsService.rejectJoinRequest(id, requestId, user.id);
  }

  @Delete(':id/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Leave a group (preserves conversation history)' })
  async leaveGroup(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.leaveGroup(id, user.id);
  }

  @Get(':id/messages')
  @ApiOperation({ summary: 'Get message history for a group conversation (members only)' })
  async getMessages(@CurrentUser() user: any, @Param('id') id: string) {
    return this.groupsService.getMessages(id, user.id);
  }

  @Post(':id/messages')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Send a text, media, document, audio, voice, or poll message to a group conversation (members only)' })
  async sendMessage(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body: SendGroupMessageDto,
  ) {
    return this.groupsService.sendMessage(id, user.id, body);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark a group conversation as read for the current member' })
  async markGroupRead(
    @CurrentUser() user: any,
    @Param('id') id: string,
    @Body() body?: MarkConversationReadDto,
  ) {
    return this.groupsService.markGroupRead(id, user.id, body);
  }
}
