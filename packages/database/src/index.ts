import * as fs from 'node:fs';
import * as path from 'node:path';
import { PrismaClient } from '@prisma/client';

declare global {
  // allow global `var` declarations
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

export const prisma =
  globalThis.prismaGlobal ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalThis.prismaGlobal = prisma;
}

export * from '@prisma/client';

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

/**
 * Walks upward from `startDir` (or module directory) to locate the monorepo root
 * (directory containing `turbo.json`), ensuring API and worker resolve identical paths
 * regardless of `process.cwd()`.
 */
export function findMonorepoRoot(startDir: string = process.cwd()): string | null {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, 'turbo.json'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/**
 * Resolves the absolute local storage root directory consistently across API and worker.
 */
export function resolveLocalStorageDir(
  configuredDir?: string | null,
  startDir: string = process.cwd(),
): string {
  const raw = configuredDir !== undefined ? configuredDir : process.env.LOCAL_STORAGE_DIR;
  const trimmed = raw?.trim();

  const moduleDir = typeof __dirname !== 'undefined' ? __dirname : startDir;
  const monorepoRoot =
    findMonorepoRoot(startDir) ?? findMonorepoRoot(moduleDir) ?? path.resolve(startDir);

  if (trimmed) {
    if (path.isAbsolute(trimmed)) {
      return path.resolve(trimmed);
    }
    return path.resolve(monorepoRoot, trimmed);
  }

  return path.join(monorepoRoot, 'uploads');
}

/**
 * Normalizes a storage key using POSIX separators and rejects traversal attempts.
 */
export function normalizeStorageKey(fileKey?: string | null): string | null {
  if (!fileKey) return null;
  const posixRaw = fileKey.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!posixRaw) return null;
  const normalized = path.posix.normalize(posixRaw);
  if (
    !normalized ||
    normalized === '.' ||
    normalized.startsWith('..') ||
    normalized.includes('/../') ||
    path.posix.isAbsolute(normalized)
  ) {
    return null;
  }
  return normalized;
}

/**
 * Maps a storage key safely onto the local filesystem without hardcoding path separators.
 */
export function resolveSafeLocalFilePath(baseDir: string, fileKey: string): string | null {
  const normalizedKey = normalizeStorageKey(fileKey);
  if (!normalizedKey) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const segments = normalizedKey.split('/').filter(Boolean);
  const fullPath = path.resolve(resolvedBase, ...segments);
  const relative = path.relative(resolvedBase, fullPath);

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }

  return fullPath;
}

export interface DeleteStoredMediaOptions {
  fileKey: string;
  baseUploadDir: string;
  sendS3Delete?: (normalizedKey: string) => Promise<void>;
  logger?: {
    log?: (message: string) => void;
    warn?: (message: string) => void;
  };
}

export interface DeleteStoredMediaResult {
  deleted: boolean;
  localDeleted: boolean;
  s3Deleted: boolean;
  normalizedKey: string | null;
}

/**
 * Shared physical deletion helper used by both API StorageService and the worker.
 * Deletes local disk copy (if present) and S3/R2/MinIO object (if configured/reachable).
 * Idempotent: returns cleanly if file is already absent.
 */
export async function deleteStoredMediaObject(
  options: DeleteStoredMediaOptions,
): Promise<DeleteStoredMediaResult> {
  const normalizedKey = normalizeStorageKey(options.fileKey);
  if (!normalizedKey) {
    return { deleted: false, localDeleted: false, s3Deleted: false, normalizedKey: null };
  }

  let localDeleted = false;
  const fullPath = resolveSafeLocalFilePath(options.baseUploadDir, normalizedKey);
  if (fullPath) {
    try {
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        fs.unlinkSync(fullPath);
        localDeleted = true;
        options.logger?.log?.(`Deleted local file: ${fullPath}`);
      }
    } catch (err: any) {
      options.logger?.warn?.(`Failed to delete local file ${fullPath}: ${err?.message}`);
    }
  }

  let s3Deleted = false;
  if (options.sendS3Delete) {
    try {
      await options.sendS3Delete(normalizedKey);
      s3Deleted = true;
    } catch (err: any) {
      // S3 may be offline in local-only dev mode; do not fail if local deletion succeeded or file is absent
      options.logger?.warn?.(
        `S3 delete skipped/failed for ${normalizedKey}: ${err?.message || 'unknown error'}`,
      );
    }
  }

  return {
    deleted: localDeleted || s3Deleted,
    localDeleted,
    s3Deleted,
    normalizedKey,
  };
}
