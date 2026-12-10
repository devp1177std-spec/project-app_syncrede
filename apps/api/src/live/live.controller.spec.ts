import { Test, TestingModule } from '@nestjs/testing';
import { LiveController } from './live.controller';
import { LiveService } from './live.service';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';

describe('LiveController', () => {
  let controller: LiveController;

  const mockLiveService = {
    getActiveLives: jest.fn(),
    startLive: jest.fn(),
    getLiveById: jest.fn(),
    endLive: jest.fn(),
    issueViewerToken: jest.fn(),
    getComments: jest.fn(),
    postCommentViaRest: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [LiveController],
      providers: [{ provide: LiveService, useValue: mockLiveService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(OptionalAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<LiveController>(LiveController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('delegates active lives, start, end, token, and comments to LiveService', async () => {
    mockLiveService.getActiveLives.mockResolvedValue([{ id: 'live-1' }]);
    expect(await controller.getActiveLives({ id: 'u1' })).toEqual([{ id: 'live-1' }]);

    mockLiveService.startLive.mockResolvedValue({ session: { id: 'live-1' }, token: 'mock' });
    expect(await controller.startLive({ id: 'u1' }, { title: 'Test' })).toEqual({
      session: { id: 'live-1' },
      token: 'mock',
    });

    mockLiveService.getLiveById.mockResolvedValue({ id: 'live-1' });
    expect(await controller.getLiveById('live-1', { id: 'u1' })).toEqual({ id: 'live-1' });

    mockLiveService.endLive.mockResolvedValue({ id: 'live-1', status: 'ENDED' });
    expect(await controller.endLive('live-1', { id: 'u1', role: 'user' })).toEqual({
      id: 'live-1',
      status: 'ENDED',
    });

    mockLiveService.issueViewerToken.mockResolvedValue({ liveId: 'live-1', provider: 'mock' });
    expect(await controller.issueViewerToken('live-1', { id: 'u2' })).toEqual({
      liveId: 'live-1',
      provider: 'mock',
    });

    mockLiveService.getComments.mockResolvedValue([]);
    expect(await controller.getComments('live-1', { limit: 20 }, { id: 'u2' })).toEqual([]);

    mockLiveService.postCommentViaRest.mockResolvedValue({ id: 'c1', text: 'hi' });
    expect(await controller.postComment('live-1', { id: 'u2' }, { text: 'hi' })).toEqual({
      id: 'c1',
      text: 'hi',
    });
  });
});
