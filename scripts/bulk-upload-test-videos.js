/**
 * Bulk Upload Test Videos Script
 *
 * Uses the existing local backend upload API (POST /api/storage/upload),
 * post creation API (POST /api/posts), and BullMQ worker processing pipeline.
 * Authenticates via Firebase Admin createCustomToken -> Identity Toolkit
 * signInWithCustomToken so AuthGuard is never bypassed.
 *
 * Idempotency: records completed uploads in a JSON manifest keyed by
 * userId + SHA-256 hash of the source file, so reruns skip duplicates.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Load .env from repo root without extra dependencies
const repoRoot = path.resolve(__dirname, '..');
const envPath = path.join(repoRoot, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

const { PrismaClient } = require('@prisma/client');
const { initializeApp, cert, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');

const API_BASE = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
const FIREBASE_WEB_API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
const TEST_VIDEOS_DIR = path.join(repoRoot, 'test-videos');
const SCRATCH_DIR = process.env.SCRATCH_DIR || 'C:\\Users\\AFIZ\\.gemini\\antigravity\\brain\\c23b6d37-9329-4086-9b8f-8a625e765f28\\scratch';
const METADATA_PATH = process.env.METADATA_PATH || path.join(SCRATCH_DIR, 'videos-metadata.json');
const COMPRESSED_DIR = process.env.COMPRESSED_DIR || path.join(SCRATCH_DIR, 'compressed');
const MANIFEST_PATH = process.env.MANIFEST_PATH || path.join(repoRoot, 'data', 'bulk-upload-manifest.json');

const MAX_IN_FLIGHT_PER_USER = 3;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const POST_RATE_DELAY_MS = 6500; // safely under 10 posts / 60s throttle
const POLL_INTERVAL_MS = 3000;
const PROCESS_TIMEOUT_MS = 5 * 60 * 1000;

function initFirebaseAdmin() {
  const existing = getApps().find((a) => a.name === 'bulk-uploader');
  if (existing) return getAuth(existing);

  const serviceAccountKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (serviceAccountKey && serviceAccountKey.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(serviceAccountKey);
      if (parsed.project_id && parsed.client_email && parsed.private_key) {
        const app = initializeApp({ credential: cert(parsed), projectId: parsed.project_id }, 'bulk-uploader');
        return getAuth(app);
      }
    } catch {
      // Fall through to individual FIREBASE_* env vars
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (projectId && clientEmail && privateKey) {
    const app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId }, 'bulk-uploader');
    return getAuth(app);
  }

  throw new Error('Firebase Admin credentials not found in .env');
}

async function getIdTokenForUser(adminAuth, uid) {
  const customToken = await adminAuth.createCustomToken(uid);
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${FIREBASE_WEB_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: customToken, returnSecureToken: true }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to exchange custom token for ${uid}: HTTP ${res.status} ${text}`);
  }
  const data = await res.json();
  return data.idToken;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function loadManifest() {
  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    } catch {
      return { uploaded: {}, failures: [] };
    }
  }
  return { uploaded: {}, failures: [] };
}

function saveManifest(manifest) {
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForProcessingSlot(prisma, userId) {
  const start = Date.now();
  while (true) {
    const inFlight = await prisma.post.count({
      where: {
        authorId: userId,
        deletedAt: null,
        processingStatus: { in: ['UPLOADING', 'PROCESSING'] },
      },
    });
    if (inFlight < MAX_IN_FLIGHT_PER_USER) return;
    if (Date.now() - start > PROCESS_TIMEOUT_MS) {
      throw new Error(`Timed out waiting for processing slot for user ${userId} (inFlight=${inFlight})`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

async function uploadMediaFile(token, filePath, filename, purpose) {
  const buf = fs.readFileSync(filePath);
  const blob = new Blob([buf], { type: 'video/mp4' });
  const form = new FormData();
  form.append('file', blob, filename);

  const res = await fetch(`${API_BASE}/api/storage/upload?purpose=${encodeURIComponent(purpose)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    const msg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    throw new Error(`Upload failed (${purpose}): ${msg}`);
  }
  return json.data;
}

async function createPost(token, payload) {
  const res = await fetch(`${API_BASE}/api/posts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || json?.success === false) {
    const msg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    const err = new Error(`Create post failed: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json?.data ?? json;
}

async function withRetries(label, fn, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const delay = err.status === 429 ? 15000 : 3000 * attempt;
      console.warn(`  [Retry ${attempt}/${maxAttempts}] ${label}: ${err.message}. Waiting ${delay}ms...`);
      if (attempt < maxAttempts) await sleep(delay);
    }
  }
  throw lastErr;
}

async function main() {
  const prisma = new PrismaClient();
  const adminAuth = initFirebaseAdmin();
  const metadata = JSON.parse(fs.readFileSync(METADATA_PATH, 'utf8'));
  const manifest = loadManifest();

  // Load active non-system topics map (slug -> id)
  const topicRows = await prisma.topic.findMany({
    where: { isActive: true, isSystem: false },
    select: { id: true, slug: true },
  });
  const topicMap = new Map(topicRows.map((t) => [t.slug.toLowerCase(), t.id]));

  const summary = [];
  const createdPostIds = [];

  try {
    console.log('=== Bulk Upload Plan ===');
    const folders = Object.keys(metadata).sort();
    const userRecords = {};
    for (const folder of folders) {
      const cfg = metadata[folder];
      const user = await prisma.user.findUnique({
        where: { username: cfg.username },
        select: { id: true, username: true, name: true },
      });
      if (!user) throw new Error(`Existing user @${cfg.username} not found in local DB!`);
      userRecords[folder] = user;
      console.log(`  ${folder} -> @${user.username} (${user.id}) | ${cfg.category} | ${cfg.videos.length} videos`);
    }

    // Track last POST /api/posts timestamp globally to respect the 10 req/60s throttle
    let lastPostAt = 0;

    for (const folder of folders) {
      const cfg = metadata[folder];
      const user = userRecords[folder];
      let uploadedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      let reelsCount = 0;
      let videosCount = 0;

      console.log(`\n=== Processing ${folder} -> @${user.username} (${cfg.category}) ===`);
      let token = await getIdTokenForUser(adminAuth, user.id);
      let tokenFetchedAt = Date.now();

      for (let i = 0; i < cfg.videos.length; i++) {
        const entry = cfg.videos[i];
        const origPath = path.join(TEST_VIDEOS_DIR, folder, entry.file);
        if (!fs.existsSync(origPath)) {
          console.error(`  [${i + 1}/${cfg.videos.length}] MISSING file: ${origPath}`);
          failedCount++;
          manifest.failures.push({ folder, username: user.username, file: entry.file, reason: 'FILE_NOT_FOUND', at: new Date().toISOString() });
          saveManifest(manifest);
          continue;
        }

        const sourceHash = sha256File(origPath);
        const manifestKey = `${user.id}:${sourceHash}`;
        if (manifest.uploaded[manifestKey]) {
          console.log(`  [${i + 1}/${cfg.videos.length}] SKIP (already uploaded): ${entry.file} -> ${manifest.uploaded[manifestKey].postId}`);
          skippedCount++;
          continue;
        }

        // Use pre-compressed scratch copy if original exceeds 50 MB
        let uploadPath = origPath;
        const origSize = fs.statSync(origPath).size;
        if (origSize > MAX_UPLOAD_BYTES) {
          const compressedCandidate = path.join(COMPRESSED_DIR, `${folder}_${entry.file}`);
          if (fs.existsSync(compressedCandidate) && fs.statSync(compressedCandidate).size <= MAX_UPLOAD_BYTES) {
            uploadPath = compressedCandidate;
            console.log(`  [${i + 1}/${cfg.videos.length}] Using pre-compressed copy: ${path.basename(compressedCandidate)} (${(fs.statSync(uploadPath).size / 1048576).toFixed(2)} MB)`);
          } else {
            console.error(`  [${i + 1}/${cfg.videos.length}] FAIL (>50MB, no compressed copy): ${entry.file}`);
            failedCount++;
            manifest.failures.push({ folder, username: user.username, file: entry.file, reason: 'EXCEEDS_50MB', at: new Date().toISOString() });
            saveManifest(manifest);
            continue;
          }
        }

        // Refresh ID token every 45 min
        if (Date.now() - tokenFetchedAt > 45 * 60 * 1000) {
          token = await getIdTokenForUser(adminAuth, user.id);
          tokenFetchedAt = Date.now();
        }

        const purpose = entry.postType === 'REEL' ? 'reel' : 'post';
        const topicIds = (entry.topics || []).map((slug) => topicMap.get(slug.toLowerCase())).filter(Boolean);
        const uploadSize = fs.statSync(uploadPath).size;

        console.log(`  [${i + 1}/${cfg.videos.length}] Uploading ${entry.file} as ${entry.postType} (purpose=${purpose}, ${(uploadSize / 1048576).toFixed(2)} MB)...`);

        try {
          await waitForProcessingSlot(prisma, user.id);

          const uploaded = await withRetries(`upload ${entry.file}`, () =>
            uploadMediaFile(token, uploadPath, entry.file, purpose)
          );

          // Respect global 10 posts / 60s rate limit
          const elapsed = Date.now() - lastPostAt;
          if (lastPostAt > 0 && elapsed < POST_RATE_DELAY_MS) {
            await sleep(POST_RATE_DELAY_MS - elapsed);
          }

          const post = await withRetries(`createPost ${entry.file}`, () =>
            createPost(token, {
              type: entry.postType,
              visibility: 'PUBLIC',
              caption: entry.caption,
              topicIds,
              hashtags: entry.hashtags,
              media: [
                {
                  url: uploaded.publicUrl,
                  path: uploaded.fileKey,
                  type: 'VIDEO',
                  mimeType: 'video/mp4',
                  size: uploaded.size || uploadSize,
                  order: 0,
                },
              ],
            })
          );
          lastPostAt = Date.now();

          const postId = post.id;
          createdPostIds.push(postId);
          manifest.uploaded[manifestKey] = {
            postId,
            folder,
            username: user.username,
            userId: user.id,
            file: entry.file,
            postType: entry.postType,
            purpose,
            usedCompressed: uploadPath !== origPath,
            uploadedAt: new Date().toISOString(),
          };
          saveManifest(manifest);

          if (entry.postType === 'REEL') reelsCount++;
          else videosCount++;
          uploadedCount++;
          console.log(`    OK -> postId=${postId} (${entry.postType}, status=${post.processingStatus})`);
        } catch (err) {
          failedCount++;
          console.error(`    FAILED -> ${err.message}`);
          manifest.failures.push({
            folder,
            username: user.username,
            file: entry.file,
            reason: err.message,
            at: new Date().toISOString(),
          });
          saveManifest(manifest);
        }
      }

      summary.push({
        folder,
        account: `@${user.username}`,
        category: cfg.category,
        uploaded: uploadedCount,
        skipped: skippedCount,
        failed: failedCount,
        reels: reelsCount,
        videos: videosCount,
      });
    }

    // Wait for all remaining PROCESSING posts from this run to complete
    if (createdPostIds.length > 0) {
      console.log(`\n=== Waiting for worker to finish processing ${createdPostIds.length} new posts ===`);
      const waitStart = Date.now();
      while (true) {
        const statuses = await prisma.post.groupBy({
          by: ['processingStatus'],
          where: { id: { in: createdPostIds } },
          _count: true,
        });
        const counts = Object.fromEntries(statuses.map((s) => [s.processingStatus, s._count]));
        const inFlight = (counts.UPLOADING || 0) + (counts.PROCESSING || 0);
        console.log(`  Status: READY=${counts.READY || 0}, PROCESSING=${counts.PROCESSING || 0}, UPLOADING=${counts.UPLOADING || 0}, FAILED=${counts.FAILED || 0}`);
        if (inFlight === 0) break;
        if (Date.now() - waitStart > 10 * 60 * 1000) {
          console.warn('  Timed out waiting for all posts to finish processing.');
          break;
        }
        await sleep(5000);
      }
    }

    console.log('\n=== SUMMARY ===');
    console.table(summary);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
