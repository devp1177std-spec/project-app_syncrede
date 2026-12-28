import { PrismaClient } from '@prisma/client';

// Safety guard: refuse to run in production
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run dev recommendation seed script in production!');
  process.exit(1);
}

const TOPICS = [
  'sports',
  'comedy',
  'food',
  'tech',
  'music',
  'travel',
  'fashion',
  'education',
  'gaming',
  'fitness',
];

async function main() {
  const prisma = new PrismaClient();
  try {
    // Ensure topics exist
    const topicRows = [];
    for (let i = 0; i < TOPICS.length; i++) {
      const slug = TOPICS[i];
      const name = slug.charAt(0).toUpperCase() + slug.slice(1);
      const t = await prisma.topic.upsert({
        where: { slug },
        update: { name, sortOrder: i + 1, isSystem: false, isActive: true },
        create: { slug, name, sortOrder: i + 1, isSystem: false, isActive: true },
      });
      topicRows.push(t);
    }

    // 20 Creators
    const creators = [];
    for (let i = 0; i < 20; i++) {
      const username = `rec_creator_${i + 1}`;
      const email = `${username}@example.dev`;
      const user = await prisma.user.upsert({
        where: { email },
        update: { name: `Creator ${i + 1}`, username, displayUsername: `Creator ${i + 1}` },
        create: {
          email,
          name: `Creator ${i + 1}`,
          username,
          displayUsername: `Creator ${i + 1}`,
          emailVerified: true,
        },
      });
      creators.push(user);
    }

    // 10 Test Users (including sports-only and food-only personas)
    const testUsers = [];
    for (let i = 0; i < 10; i++) {
      const username =
        i === 0 ? 'sports_tester' : i === 1 ? 'food_tester' : `rec_tester_${i + 1}`;
      const email = `${username}@example.dev`;
      const user = await prisma.user.upsert({
        where: { email },
        update: { name: `Tester ${i + 1}`, username, displayUsername: `Tester ${i + 1}` },
        create: {
          email,
          name: `Tester ${i + 1}`,
          username,
          displayUsername: `Tester ${i + 1}`,
          emailVerified: true,
        },
      });
      testUsers.push(user);
    }

    // 250 Sample Posts (25 per topic across 20 creators)
    const postsByTopic = new Map();
    for (const t of topicRows) postsByTopic.set(t.slug, []);

    const existingSeedCount = await prisma.post.count({
      where: { id: { startsWith: 'seed_rec_post_' } },
    });

    if (existingSeedCount < 250) {
      for (let i = 0; i < 250; i++) {
        const topic = topicRows[i % topicRows.length];
        const creator = creators[i % creators.length];
        const id = `seed_rec_post_${i + 1}`;
        const createdAt = new Date(Date.now() - (i * 3 + 1) * 60 * 60 * 1000);
        await prisma.post.upsert({
          where: { id },
          update: {},
          create: {
            id,
            authorId: creator.id,
            type: 'TEXT',
            visibility: 'PUBLIC',
            processingStatus: 'READY',
            caption: `Sample ${topic.name} post #${i + 1} #${topic.slug}`,
            likeCount: (i * 7) % 80,
            commentCount: (i * 3) % 20,
            shareCount: i % 10,
            viewCount: 50 + (i * 13) % 500,
            createdAt,
            postTopics: { create: { topicId: topic.id } },
          },
        });
        postsByTopic.get(topic.slug).push({ id, authorId: creator.id });
      }
    } else {
      for (let i = 0; i < 250; i++) {
        const topic = topicRows[i % topicRows.length];
        const creator = creators[i % creators.length];
        postsByTopic.get(topic.slug).push({ id: `seed_rec_post_${i + 1}`, authorId: creator.id });
      }
    }

    // Give sports_tester 25 sports interactions and food_tester 25 food interactions
    const sportsUser = testUsers[0];
    const foodUser = testUsers[1];
    const sportsPosts = postsByTopic.get('sports') || [];
    const foodPosts = postsByTopic.get('food') || [];

    for (let i = 0; i < Math.min(25, sportsPosts.length); i++) {
      const p = sportsPosts[i];
      await prisma.userEvent.createMany({
        data: [
          {
            eventId: `seed_sports_like_${i}`,
            userId: sportsUser.id,
            postId: p.id,
            type: 'LIKE',
            sourceTab: 'for-you',
          },
        ],
        skipDuplicates: true,
      });
    }

    for (let i = 0; i < Math.min(25, foodPosts.length); i++) {
      const p = foodPosts[i];
      await prisma.userEvent.createMany({
        data: [
          {
            eventId: `seed_food_like_${i}`,
            userId: foodUser.id,
            postId: p.id,
            type: 'LIKE',
            sourceTab: 'for-you',
          },
        ],
        skipDuplicates: true,
      });
    }

    const sportsTopic = topicRows.find((t) => t.slug === 'sports');
    const foodTopic = topicRows.find((t) => t.slug === 'food');
    if (sportsTopic) {
      await prisma.userInterest.upsert({
        where: { userId_topicId: { userId: sportsUser.id, topicId: sportsTopic.id } },
        update: { score: 75 },
        create: { userId: sportsUser.id, topicId: sportsTopic.id, score: 75 },
      });
    }
    if (foodTopic) {
      await prisma.userInterest.upsert({
        where: { userId_topicId: { userId: foodUser.id, topicId: foodTopic.id } },
        update: { score: 75 },
        create: { userId: foodUser.id, topicId: foodTopic.id, score: 75 },
      });
    }

    console.log('Dev recommendation seed complete: 20 creators, 10 test users, 250 posts, sports/food interactions.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
