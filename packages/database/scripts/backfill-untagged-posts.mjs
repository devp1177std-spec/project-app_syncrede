import { PrismaClient } from '@prisma/client';

const UNCATEGORIZED_SLUG = 'uncategorized';
const BATCH_SIZE = 200;

async function main() {
  const prisma = new PrismaClient();
  try {
    const uncategorized = await prisma.topic.upsert({
      where: { slug: UNCATEGORIZED_SLUG },
      update: { name: 'Uncategorized', isSystem: true, isActive: true },
      create: {
        slug: UNCATEGORIZED_SLUG,
        name: 'Uncategorized',
        sortOrder: 999,
        isSystem: true,
        isActive: true,
      },
    });

    let taggedCount = 0;
    let cursor = undefined;

    while (true) {
      const untaggedPosts = await prisma.post.findMany({
        where: {
          deletedAt: null,
          postTopics: { none: {} },
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });

      if (untaggedPosts.length === 0) {
        break;
      }

      const result = await prisma.postTopic.createMany({
        data: untaggedPosts.map((p) => ({
          postId: p.id,
          topicId: uncategorized.id,
        })),
        skipDuplicates: true,
      });

      taggedCount += result.count;
      cursor = untaggedPosts[untaggedPosts.length - 1].id;
    }

    console.log(`Backfill complete: tagged ${taggedCount} untagged posts as "Uncategorized".`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Failed to backfill untagged posts:', err);
  process.exit(1);
});
