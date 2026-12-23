import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import {
  markPostFailed,
  normalizeStorageKey,
  resolveLocalStorageDir,
} from '@social/database';
import {
  createWorkerStorageClient,
  deleteWorkerMediaKey,
  WorkerS3Config,
} from '../media/storage-client';

export interface MaintenanceDeps {
  prisma?: PrismaClient;
  s3?: WorkerS3Config;
  baseUploadDir?: string;
  now?: () => Date;
  enqueueNotification?: (name: string, payload: Record<string, unknown>) => Promise<void>;
  enableOrphanDelete?: boolean;
}

function extractKeyFromMaybeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const marker = '/api/storage/files/';
  const idx = trimmed.indexOf(marker);
  if (idx !== -1) {
    const afterMarker = trimmed.slice(idx + marker.length).split('?')[0] ?? '';
    return normalizeStorageKey(decodeURIComponent(afterMarker));
  }
  const usersIdx = trimmed.indexOf('users/');
  if (usersIdx !== -1) {
    const afterUsers = trimmed.slice(usersIdx).split('?')[0] ?? '';
    return normalizeStorageKey(decodeURIComponent(afterUsers));
  }
  return normalizeStorageKey(trimmed);
}

export async function handlePostPurgeMediaJob(
  data: { postId: string; fileKeys?: string[] },
  deps: MaintenanceDeps = {},
): Promise<{ status: string; deletedCount: number; skippedCount: number }> {
  const prisma = deps.prisma ?? (await import('@social/database')).prisma;
  const s3 = deps.s3 ?? createWorkerStorageClient();

  const post = await prisma.post.findUnique({
    where: { id: data.postId },
    select: { id: true, deletedAt: true },
  });

  // Skip if post was restored (deletedAt is null)
  if (post && post.deletedAt === null) {
    return {
      status: 'skipped_not_deleted',
      deletedCount: 0,
      skippedCount: data.fileKeys?.length ?? 0,
    };
  }

  const fileKeys = Array.from(
    new Set(
      (data.fileKeys || [])
        .map((k) => normalizeStorageKey(k))
        .filter((k): k is string => Boolean(k)),
    ),
  );

  let deletedCount = 0;
  let skippedCount = 0;

  for (const normalizedKey of fileKeys) {
    const [activeMediaRef, activeStoryRef, activeUserRef] = await Promise.all([
      prisma.postMedia.findFirst({
        where: {
          post: { deletedAt: null },
          OR: [
            { path: normalizedKey },
            { thumbnailPath: normalizedKey },
            { url: { endsWith: normalizedKey } },
            { thumbnailUrl: { endsWith: normalizedKey } },
          ],
        },
        select: { id: true },
      }),
      prisma.story.findFirst({
        where: {
          OR: [{ mediaPath: normalizedKey }, { mediaUrl: { endsWith: normalizedKey } }],
        },
        select: { id: true },
      }),
      prisma.user.findFirst({
        where: {
          OR: [{ image: { endsWith: normalizedKey } }, { coverImage: { endsWith: normalizedKey } }],
        },
        select: { id: true },
      }),
    ]);

    if (activeMediaRef || activeStoryRef || activeUserRef) {
      console.log(`[Worker] Skipping purge for referenced fileKey: ${normalizedKey}`);
      skippedCount++;
      continue;
    }

    const deleted = await deleteWorkerMediaKey(normalizedKey, s3);
    if (deleted) {
      deletedCount++;
    }
  }

  return { status: 'purged', deletedCount, skippedCount };
}

export async function handleFailStuckProcessingJob(
  deps: MaintenanceDeps = {},
): Promise<{ status: string; failedCount: number }> {
  const prisma = deps.prisma ?? (await import('@social/database')).prisma;
  const now = deps.now ? deps.now() : new Date();
  const stuckMinutes = Number(process.env.STUCK_PROCESSING_MINUTES || 15);
  const cutoff = new Date(now.getTime() - stuckMinutes * 60 * 1000);

  const stuckPosts = await prisma.post.findMany({
    where: {
      deletedAt: null,
      processingStatus: 'PROCESSING',
      updatedAt: { lte: cutoff },
    },
    select: {
      id: true,
      authorId: true,
      type: true,
    },
  });

  let failedCount = 0;
  for (const p of stuckPosts) {
    const res = await markPostFailed(prisma, p.id, 'Video processing timed out');
    if (res.transitioned) {
      failedCount++;
      if (deps.enqueueNotification) {
        await deps
          .enqueueNotification('notification:post_failed', {
            postId: p.id,
            userId: p.authorId,
            type: p.type,
            reason: 'Video processing timed out',
            timestamp: now.toISOString(),
          })
          .catch(() => {});
      }
    }
  }

  return { status: 'checked', failedCount };
}

function walkFilesRecursively(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesRecursively(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Local-storage orphan sweeper (M3: dry-run log-only by default unless ENABLE_ORPHAN_CLEANUP_DELETE=true).
 */
export async function handleCleanupOrphansJob(
  deps: MaintenanceDeps = {},
): Promise<{
  status: string;
  dryRun: boolean;
  scannedCount: number;
  orphanCount: number;
  deletedCount: number;
}> {
  const prisma = deps.prisma ?? (await import('@social/database')).prisma;
  const baseUploadDir = deps.baseUploadDir ?? resolveLocalStorageDir();
  const nowMs = (deps.now ? deps.now() : new Date()).getTime();
  const minAgeMs = 24 * 60 * 60 * 1000;
  const deleteEnabled =
    deps.enableOrphanDelete ?? process.env.ENABLE_ORPHAN_CLEANUP_DELETE === 'true';
  const dryRun = !deleteEnabled;

  const usersDir = path.join(baseUploadDir, 'users');
  const allFiles = walkFilesRecursively(usersDir);

  if (allFiles.length === 0) {
    return { status: 'completed', dryRun, scannedCount: 0, orphanCount: 0, deletedCount: 0 };
  }

  const [mediaRows, storyRows, userRows, inProgressMediaRows] = await Promise.all([
    prisma.postMedia.findMany({
      select: { url: true, path: true, thumbnailUrl: true, thumbnailPath: true },
    }),
    prisma.story.findMany({
      select: { mediaPath: true, mediaUrl: true },
    }),
    prisma.user.findMany({
      where: { OR: [{ image: { not: null } }, { coverImage: { not: null } }] },
      select: { image: true, coverImage: true },
    }),
    prisma.postMedia.findMany({
      where: {
        post: {
          processingStatus: { in: ['UPLOADING', 'PROCESSING'] },
        },
      },
      select: { url: true, path: true, thumbnailUrl: true, thumbnailPath: true },
    }),
  ]);

  const protectedKeys = new Set<string>();
  for (const m of [...mediaRows, ...inProgressMediaRows]) {
    for (const candidate of [m.path, m.thumbnailPath, m.url, m.thumbnailUrl]) {
      const k = extractKeyFromMaybeUrl(candidate);
      if (k) protectedKeys.add(k);
    }
  }
  for (const s of storyRows) {
    for (const candidate of [s.mediaPath, s.mediaUrl]) {
      const k = extractKeyFromMaybeUrl(candidate);
      if (k) protectedKeys.add(k);
    }
  }
  for (const u of userRows) {
    for (const candidate of [u.image, u.coverImage]) {
      const k = extractKeyFromMaybeUrl(candidate);
      if (k) protectedKeys.add(k);
    }
  }

  const s3 = deps.s3 ?? createWorkerStorageClient();
  let orphanCount = 0;
  let deletedCount = 0;

  for (const fullPath of allFiles) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }

    // Never touch files younger than 24h
    if (nowMs - stat.mtimeMs < minAgeMs) {
      continue;
    }

    const rel = path.relative(baseUploadDir, fullPath);
    const normalizedKey = normalizeStorageKey(rel);
    if (!normalizedKey || protectedKeys.has(normalizedKey)) {
      continue;
    }

    orphanCount++;
    if (dryRun) {
      console.log(`[OrphanSweeper DRY-RUN] Would delete orphan file: ${normalizedKey}`);
    } else {
      const removed = await deleteWorkerMediaKey(normalizedKey, s3);
      if (removed) {
        deletedCount++;
        console.log(`[OrphanSweeper] Deleted orphan file: ${normalizedKey}`);
      }
    }
  }

  return {
    status: 'completed',
    dryRun,
    scannedCount: allFiles.length,
    orphanCount,
    deletedCount,
  };
}
