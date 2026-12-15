import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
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
import type { ReportDto, ReportsListResponseDto } from '@social/types';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { ReportsService } from './reports.service';
import {
  CreateReportBodyDto,
  ListReportsQueryDto,
  ReportResponseSwaggerDto,
  ReportsListResponseSwaggerDto,
  ReviewReportBodyDto,
} from './dto/report.dto';

@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Post()
  @UseGuards(AuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Submit a content or user moderation report' })
  @ApiResponse({ status: 201, type: ReportResponseSwaggerDto })
  async createReport(
    @CurrentUser() user: any,
    @Body() dto: CreateReportBodyDto,
  ): Promise<ReportDto> {
    return this.reportsService.createReport(user.id, dto);
  }

  @Get()
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin list moderation reports (cursor paginated)' })
  @ApiQuery({ name: 'status', required: false, enum: ['PENDING', 'REVIEWED', 'DISMISSED', 'ACTION_TAKEN'] })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiQuery({ name: 'limit', required: false, example: 20 })
  @ApiResponse({ status: 200, type: ReportsListResponseSwaggerDto })
  async listReports(@Query() query: ListReportsQueryDto): Promise<ReportsListResponseDto> {
    return this.reportsService.listReports(query);
  }

  @Patch(':id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Admin review a report and optionally hide the reported content' })
  @ApiParam({ name: 'id', description: 'Report ID' })
  @ApiResponse({ status: 200, type: ReportResponseSwaggerDto })
  async reviewReport(
    @Param('id') reportId: string,
    @CurrentUser() admin: any,
    @Body() dto: ReviewReportBodyDto,
  ): Promise<ReportDto> {
    return this.reportsService.reviewReport(reportId, admin.id, dto);
  }
}
