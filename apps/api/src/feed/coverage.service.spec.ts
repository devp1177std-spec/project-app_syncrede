import { CoverageService } from './coverage.service';

describe('CoverageService', () => {
  it('accurately counts available, recommended, displayed, watched, completed, remaining, and exhaustion level', async () => {
    const prisma = {
      block: { findMany: jest.fn().mockResolvedValue([]) },
      mute: { findMany: jest.fn().mockResolvedValue([]) },
      postHide: { findMany: jest.fn().mockResolvedValue([]) },
      topic: {
        findMany: jest.fn().mockResolvedValue([
          { id: 't_tech', slug: 'tech', name: 'Tech' },
          { id: 't_fit', slug: 'fitness', name: 'Fitness' },
        ]),
      },
      post: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'p1', authorId: 'a1', postTopics: [{ topicId: 't_tech' }] },
          { id: 'p2', authorId: 'a2', postTopics: [{ topicId: 't_tech' }] },
          { id: 'p3', authorId: 'a3', postTopics: [{ topicId: 't_fit' }] },
        ]),
      },
      feedImpression: {
        findMany: jest.fn().mockResolvedValue([
          {
            postId: 'p1',
            outcome: 'COMPLETED',
            displayedAt: new Date(),
            post: { authorId: 'a1', postTopics: [{ topicId: 't_tech' }] },
          },
          {
            postId: 'p3',
            outcome: 'DISPLAYED',
            displayedAt: new Date(),
            post: { authorId: 'a3', postTopics: [{ topicId: 't_fit' }] },
          },
        ]),
      },
    };

    const service = new CoverageService({ client: prisma } as any);
    const report = await service.getCoverageReport({ userId: 'u1', surface: 'REELS' });

    expect(report.totalAvailable).toBe(3);
    expect(report.totalDisplayed).toBe(2);
    expect(report.totalCompleted).toBe(1);
    expect(report.totalRemaining).toBe(1);

    const tech = report.topics.find((t) => t.slug === 'tech')!;
    expect(tech).toMatchObject({
      available: 2,
      displayed: 1,
      watched: 1,
      completed: 1,
      remaining: 1,
      uniqueCreatorsShown: 1,
      exhaustionLevel: 'CANDIDATE_POOL_LOW',
    });

    const fit = report.topics.find((t) => t.slug === 'fitness')!;
    expect(fit).toMatchObject({
      available: 1,
      displayed: 1,
      remaining: 0,
      exhaustionLevel: 'GLOBAL_EXHAUSTED',
    });
  });
});
