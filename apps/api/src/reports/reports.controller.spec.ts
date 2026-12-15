import { Test, TestingModule } from '@nestjs/testing';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { AuthGuard } from '../common/guards/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

describe('ReportsController', () => {
  let controller: ReportsController;

  const mockReportsService = {
    createReport: jest.fn(),
    listReports: jest.fn(),
    reviewReport: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReportsController],
      providers: [{ provide: ReportsService, useValue: mockReportsService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<ReportsController>(ReportsController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('delegates createReport, listReports, and reviewReport to ReportsService', async () => {
    mockReportsService.createReport.mockResolvedValue({ id: 'rep_1', status: 'PENDING' });
    expect(
      await controller.createReport(
        { id: 'u1' },
        { targetType: 'POST', targetId: 'p1', reason: 'Spam' },
      ),
    ).toEqual({ id: 'rep_1', status: 'PENDING' });

    mockReportsService.listReports.mockResolvedValue({ items: [], hasMore: false });
    expect(await controller.listReports({ status: 'PENDING', limit: 20 })).toEqual({
      items: [],
      hasMore: false,
    });

    mockReportsService.reviewReport.mockResolvedValue({ id: 'rep_1', status: 'ACTION_TAKEN' });
    expect(
      await controller.reviewReport(
        'rep_1',
        { id: 'admin_1', role: 'admin' },
        { status: 'ACTION_TAKEN', action: 'HIDE_CONTENT' },
      ),
    ).toEqual({ id: 'rep_1', status: 'ACTION_TAKEN' });
  });
});
