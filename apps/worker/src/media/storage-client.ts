import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
  deleteStoredMediaObject,
  normalizeStorageKey,
  resolveLocalStorageDir,
  resolveSafeLocalFilePath,
} from '@social/database';

export interface WorkerS3Config {
  client: S3Client;
  bucketName: string;
  publicBaseUrl?: string;
  s3Configured: boolean;
}

export function createWorkerStorageClient(): WorkerS3Config {
  const r2AccountId = process.env.R2_ACCOUNT_ID?.trim();
  const endpoint =
    process.env.STORAGE_ENDPOINT?.trim() ||
    (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : undefined);

  const region = process.env.STORAGE_REGION?.trim() || 'auto';
  const accessKeyId =
    process.env.STORAGE_ACCESS_KEY_ID?.trim() ||
    process.env.R2_ACCESS_KEY_ID?.trim() ||
    'minioadmin';
  const secretAccessKey =
    process.env.STORAGE_SECRET_ACCESS_KEY?.trim() ||
    process.env.R2_SECRET_ACCESS_KEY?.trim() ||
    'minioadminpassword';
  const bucketName =
    process.env.STORAGE_BUCKET_NAME?.trim() ||
    process.env.R2_BUCKET_NAME?.trim() ||
    'social-media-assets';
  const publicBaseUrl =
    process.env.STORAGE_PUBLIC_URL?.trim() || process.env.R2_PUBLIC_URL?.trim();
  const forcePathStyle = process.env.STORAGE_FORCE_PATH_STYLE !== 'false';

  const client = new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle,
  });

  return {
    client,
    bucketName,
    publicBaseUrl,
    s3Configured: Boolean(endpoint),
  };
}

export function buildPublicUrlForKey(fileKey: string, useS3PublicUrl: boolean, s3PublicBase?: string): string {
  const cleanKey = normalizeStorageKey(fileKey) || fileKey;
  if (useS3PublicUrl && s3PublicBase) {
    return `${s3PublicBase.replace(/\/$/, '')}/${cleanKey}`;
  }
  const apiBase = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
  return `${apiBase}/api/storage/files/${cleanKey}`;
}

export async function downloadMediaToTemp(
  fileKey: string,
  destPath: string,
  s3: WorkerS3Config,
): Promise<'local' | 's3'> {
  const baseDir = resolveLocalStorageDir();
  const localPath = resolveSafeLocalFilePath(baseDir, fileKey);

  if (localPath && fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
    fs.copyFileSync(localPath, destPath);
    return 'local';
  }

  const normalizedKey = normalizeStorageKey(fileKey);
  if (!normalizedKey) {
    throw new Error('INVALID_STORAGE_KEY');
  }

  const res = await s3.client.send(
    new GetObjectCommand({
      Bucket: s3.bucketName,
      Key: normalizedKey,
    }),
  );

  if (!res.Body) {
    throw new Error('MISSING_SOURCE_MEDIA');
  }

  await pipeline(res.Body as any, fs.createWriteStream(destPath));
  return 's3';
}

export async function storeProcessedArtifact(params: {
  fileKey: string;
  srcPath: string;
  contentType: string;
  sourceLocation: 'local' | 's3';
  s3: WorkerS3Config;
}): Promise<{ publicUrl: string; path: string; size: number }> {
  const normalizedKey = normalizeStorageKey(params.fileKey);
  if (!normalizedKey) {
    throw new Error(`Invalid processed file key: ${params.fileKey}`);
  }

  const size = fs.statSync(params.srcPath).size;

  if (params.sourceLocation === 's3') {
    await params.s3.client.send(
      new PutObjectCommand({
        Bucket: params.s3.bucketName,
        Key: normalizedKey,
        Body: fs.createReadStream(params.srcPath),
        ContentType: params.contentType,
        ContentLength: size,
      }),
    );

    return {
      publicUrl: buildPublicUrlForKey(normalizedKey, true, params.s3.publicBaseUrl),
      path: normalizedKey,
      size,
    };
  }

  const baseDir = resolveLocalStorageDir();
  const destPath = resolveSafeLocalFilePath(baseDir, normalizedKey);
  if (!destPath) {
    throw new Error(`Unsafe processed destination path for key: ${normalizedKey}`);
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.copyFileSync(params.srcPath, destPath);

  return {
    publicUrl: buildPublicUrlForKey(normalizedKey, false, params.s3.publicBaseUrl),
    path: normalizedKey,
    size,
  };
}

export async function deleteWorkerMediaKey(
  fileKey: string,
  s3: WorkerS3Config,
): Promise<boolean> {
  const baseUploadDir = resolveLocalStorageDir();
  const res = await deleteStoredMediaObject({
    fileKey,
    baseUploadDir,
    sendS3Delete: s3.s3Configured
      ? async (normalizedKey) => {
          await s3.client.send(
            new DeleteObjectCommand({
              Bucket: s3.bucketName,
              Key: normalizedKey,
            }),
          );
        }
      : undefined,
    logger: console,
  });
  return res.deleted;
}
