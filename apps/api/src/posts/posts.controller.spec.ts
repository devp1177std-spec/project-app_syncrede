import { Test, TestingModule } from '@nestjs/testing';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';
import { AuthGuard } from '../common/guards/auth.guard';
import { OptionalAuthGuard } from '../common/guards/optional-auth.guard';

describe('PostsController', () => {
  let controller: PostsController;

  const mockPostsService = {
    createPost: jest.fn(),
    getPostById: jest.fn(),
    recordView: jest.fn(),
    deletePost: jest.fn(),
    likePost: jest.fn(),
    unlikePost: jest.fn(),
    savePost: jest.fn(),
    unsavePost: jest.fn(),
    getComments: jest.fn(),
    createComment: jest.fn(),
    deleteComment: jest.fn(),
    votePoll: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PostsController],
      providers: [{ provide: PostsService, useValue: mockPostsService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(OptionalAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<PostsController>(PostsController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('delegates CRUD, likes, saves, comments, and poll voting to PostsService', async () => {
    mockPostsService.createPost.mockResolvedValue({ id: 'p1' });
    expect(await controller.createPost({ id: 'u1' }, { type: 'TEXT', caption: 'hi', visibility: 'PUBLIC' })).toEqual({ id: 'p1' });

    mockPostsService.getPostById.mockResolvedValue({ id: 'p1' });
    expect(await controller.getPostById('p1', { id: 'u1' })).toEqual({ id: 'p1' });

    mockPostsService.recordView.mockResolvedValue({ postId: 'p1', viewCount: 11, counted: true });
    expect(await controller.recordView('p1', { id: 'u2' })).toEqual({
      postId: 'p1',
      viewCount: 11,
      counted: true,
    });

    mockPostsService.deletePost.mockResolvedValue({ success: true, deletedPostId: 'p1' });
    expect(await controller.deletePost('p1', { id: 'u1', role: 'user' })).toEqual({
      success: true,
      deletedPostId: 'p1',
    });

    mockPostsService.likePost.mockResolvedValue({ liked: true, likeCount: 1 });
    expect(await controller.likePost('p1', { id: 'u1' })).toEqual({ liked: true, likeCount: 1 });

    mockPostsService.unlikePost.mockResolvedValue({ liked: false, likeCount: 0 });
    expect(await controller.unlikePost('p1', { id: 'u1' })).toEqual({ liked: false, likeCount: 0 });

    mockPostsService.savePost.mockResolvedValue({ saved: true });
    expect(await controller.savePost('p1', { id: 'u1' })).toEqual({ saved: true });

    mockPostsService.unsavePost.mockResolvedValue({ saved: false });
    expect(await controller.unsavePost('p1', { id: 'u1' })).toEqual({ saved: false });

    mockPostsService.getComments.mockResolvedValue({ items: [], hasMore: false });
    expect(await controller.getComments('p1', { limit: 20 }, { id: 'u1' })).toEqual({
      items: [],
      hasMore: false,
    });

    mockPostsService.createComment.mockResolvedValue({ id: 'c1' });
    expect(await controller.createComment('p1', { id: 'u1' }, { text: 'Nice' })).toEqual({ id: 'c1' });

    mockPostsService.deleteComment.mockResolvedValue({ success: true, deletedCommentId: 'c1' });
    expect(await controller.deleteComment('p1', 'c1', { id: 'u1', role: 'user' })).toEqual({
      success: true,
      deletedCommentId: 'c1',
    });

    mockPostsService.votePoll.mockResolvedValue({ id: 'poll1', totalVotes: 1 });
    expect(await controller.votePoll('p1', { id: 'u1' }, { optionId: 'opt_1' })).toEqual({
      id: 'poll1',
      totalVotes: 1,
    });
  });

  it('enforces AuthGuard, OptionalAuthGuard, and expected rate limit metadata', () => {
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.createPost)).toContain(AuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.getPostById)).toContain(OptionalAuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.recordView)).toContain(OptionalAuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.deletePost)).toContain(AuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.likePost)).toContain(AuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.createComment)).toContain(AuthGuard);
    expect(Reflect.getMetadata('__guards__', PostsController.prototype.votePoll)).toContain(AuthGuard);

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', PostsController.prototype.createPost)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', PostsController.prototype.createComment)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', PostsController.prototype.likePost)).toBe(60);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', PostsController.prototype.recordView)).toBe(120);
  });
});
