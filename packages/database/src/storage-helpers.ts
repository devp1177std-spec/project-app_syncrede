import * as fs from 'node:fs';
import * as path from 'node:path';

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

  const monorepoRoot =
    findMonorepoRoot(startDir) ?? findMonorepoRoot(__dirname) ?? path.resolve(startDir);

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
