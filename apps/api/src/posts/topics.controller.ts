import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TopicDto } from '@social/types';
import { PrismaService } from '../prisma/prisma.service';

@ApiTags('topics')
@Controller('topics')
export class TopicsController {
  constructor(private readonly prismaService: PrismaService) {}

  @Get()
  @ApiOperation({ summary: 'List active selectable topics for post/reel publishing and discovery' })
  async listTopics(): Promise<TopicDto[]> {
    const topics = await this.prismaService.client.topic.findMany({
      where: {
        isActive: true,
        isSystem: false,
      },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        slug: true,
        name: true,
        isSystem: true,
        sortOrder: true,
      },
    });
    return topics;
  }
}
