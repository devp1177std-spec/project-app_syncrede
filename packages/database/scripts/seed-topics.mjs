import { PrismaClient } from '@prisma/client';

const TOPICS = [
  { slug: 'sports', name: 'Sports', sortOrder: 1, isSystem: false },
  { slug: 'comedy', name: 'Comedy', sortOrder: 2, isSystem: false },
  { slug: 'food', name: 'Food', sortOrder: 3, isSystem: false },
  { slug: 'tech', name: 'Tech', sortOrder: 4, isSystem: false },
  { slug: 'music', name: 'Music', sortOrder: 5, isSystem: false },
  { slug: 'travel', name: 'Travel', sortOrder: 6, isSystem: false },
  { slug: 'fashion', name: 'Fashion', sortOrder: 7, isSystem: false },
  { slug: 'education', name: 'Education', sortOrder: 8, isSystem: false },
  { slug: 'gaming', name: 'Gaming', sortOrder: 9, isSystem: false },
  { slug: 'fitness', name: 'Fitness', sortOrder: 10, isSystem: false },
  { slug: 'uncategorized', name: 'Uncategorized', sortOrder: 999, isSystem: true },
];

async function main() {
  const prisma = new PrismaClient();
  try {
    for (const topic of TOPICS) {
      await prisma.topic.upsert({
        where: { slug: topic.slug },
        update: {
          name: topic.name,
          sortOrder: topic.sortOrder,
          isSystem: topic.isSystem,
          isActive: true,
        },
        create: {
          slug: topic.slug,
          name: topic.name,
          sortOrder: topic.sortOrder,
          isSystem: topic.isSystem,
          isActive: true,
        },
      });
    }
    console.log(`Seeded ${TOPICS.length} topics (including system "Uncategorized").`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Failed to seed topics:', err);
  process.exit(1);
});
