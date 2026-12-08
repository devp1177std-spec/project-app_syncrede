import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const stepUpdate = await prisma.user.updateMany({
    where: {
      onboardingCompletedAt: { not: null },
      onboardingStep: { lt: 4 },
    },
    data: {
      onboardingStep: 4,
    },
  });

  const usersWithMixedCase = await prisma.user.findMany({
    where: {
      username: { not: null },
    },
    select: {
      id: true,
      username: true,
    },
  });

  let normalizedCount = 0;
  for (const u of usersWithMixedCase) {
    if (!u.username) continue;
    const lower = u.username.trim().toLowerCase();
    if (lower !== u.username) {
      const collision = await prisma.user.findFirst({
        where: {
          username: lower,
          NOT: { id: u.id },
        },
        select: { id: true },
      });
      if (!collision) {
        await prisma.user.update({
          where: { id: u.id },
          data: {
            username: lower,
            displayUsername: u.username,
          },
        });
        normalizedCount++;
      }
    }
  }

  console.log(
    `[Backfill] Updated onboardingStep=4 for ${stepUpdate.count} completed users; normalized ${normalizedCount} usernames.`,
  );
}

main()
  .catch((err) => {
    console.error('[Backfill] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
