import { PrismaClient } from '@prisma/client';

export interface PostMediaReadyUpdate {
  mediaId: string;
  url?: string;
  path?: string | null;
  thumbnailUrl?: string | null;
  thumbnailPath?: string | null;
  mimeType?: string | null;
  size?: number | null;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
}

export interface MarkPostReadyParams {
  postId: string;
  durationMs?: number | null;
  mediaUpdates?: PostMediaReadyUpdate[];
}

export interface MarkPostReadyResult {
  transitioned: boolean;
  authorId?: string;
}

/**
 * Atomically transitions a post from UPLOADING/PROCESSING to READY and increments
 * User.postCount exactly once. Safe under concurrent worker retries.
 */
export async function markPostReady(
  prismaClient: PrismaClient,
  params: MarkPostReadyParams,
): Promise<MarkPostReadyResult> {
  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.post.findUnique({
      where: { id: params.postId },
      select: { id: true, authorId: true, deletedAt: true, processingStatus: true },
    });

    if (!existing || existing.deletedAt !== null) {
      return { transitioned: false };
    }

    const updated = await tx.post.updateMany({
      where: {
        id: params.postId,
        deletedAt: null,
        processingStatus: { in: ['UPLOADING', 'PROCESSING'] },
      },
      data: {
        processingStatus: 'READY',
        processingError: null,
        ...(params.durationMs !== undefined ? { durationMs: params.durationMs } : {}),
      },
    });

    if (updated.count === 0) {
      return { transitioned: false, authorId: existing.authorId };
    }

    if (params.mediaUpdates && params.mediaUpdates.length > 0) {
      for (const m of params.mediaUpdates) {
        await tx.postMedia.updateMany({
          where: { id: m.mediaId, postId: params.postId },
          data: {
            processingStatus: 'READY',
            ...(m.url !== undefined ? { url: m.url } : {}),
            ...(m.path !== undefined ? { path: m.path } : {}),
            ...(m.thumbnailUrl !== undefined ? { thumbnailUrl: m.thumbnailUrl } : {}),
            ...(m.thumbnailPath !== undefined ? { thumbnailPath: m.thumbnailPath } : {}),
            ...(m.mimeType !== undefined ? { mimeType: m.mimeType } : {}),
            ...(m.size !== undefined ? { size: m.size } : {}),
            ...(m.width !== undefined ? { width: m.width } : {}),
            ...(m.height !== undefined ? { height: m.height } : {}),
            ...(m.durationMs !== undefined ? { durationMs: m.durationMs } : {}),
          },
        });
      }
    } else {
      await tx.postMedia.updateMany({
        where: { postId: params.postId },
        data: { processingStatus: 'READY' },
      });
    }

    await tx.user.update({
      where: { id: existing.authorId },
      data: { postCount: { increment: 1 } },
    });

    return { transitioned: true, authorId: existing.authorId };
  });
}

/**
 * Marks an UPLOADING/PROCESSING post as FAILED without modifying User.postCount.
 */
export async function markPostFailed(
  prismaClient: PrismaClient,
  postId: string,
  errorMessage: string,
): Promise<{ transitioned: boolean; authorId?: string }> {
  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.post.findUnique({
      where: { id: postId },
      select: { id: true, authorId: true, deletedAt: true },
    });

    if (!existing || existing.deletedAt !== null) {
      return { transitioned: false };
    }

    const updated = await tx.post.updateMany({
      where: {
        id: postId,
        deletedAt: null,
        processingStatus: { in: ['UPLOADING', 'PROCESSING'] },
      },
      data: {
        processingStatus: 'FAILED',
        processingError: errorMessage.slice(0, 500),
      },
    });

    if (updated.count === 0) {
      return { transitioned: false, authorId: existing.authorId };
    }

    await tx.postMedia.updateMany({
      where: { postId },
      data: { processingStatus: 'FAILED' },
    });

    return { transitioned: true, authorId: existing.authorId };
  });
}

