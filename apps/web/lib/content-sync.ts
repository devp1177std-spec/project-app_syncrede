'use client';

export type ContentSyncKind =
  | 'post_created'
  | 'post_deleted'
  | 'post_updated'
  | 'follow_changed'
  | 'like_changed'
  | 'save_changed';

export interface ContentSyncMessage {
  kind: ContentSyncKind;
  postId?: string;
  authorId?: string;
  postType?: string;
  likedByMe?: boolean;
  likeCount?: number;
  savedByMe?: boolean;
  isFollowing?: boolean;
  username?: string;
  ts: number;
}

const CHANNEL_NAME = 'social_content_sync_v1';
const PENDING_KEY = 'social_content_sync_pending_v1';

let sharedChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!sharedChannel) {
    try {
      sharedChannel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      sharedChannel = null;
    }
  }
  return sharedChannel;
}

function appendPending(message: ContentSyncMessage): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    const list: ContentSyncMessage[] = raw ? JSON.parse(raw) : [];
    const next = [...list.slice(-19), message];
    window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal storage failure
  }
}

/**
 * Broadcasts a content mutation across mounted views (same tab) and open tabs
 * (BroadcastChannel), and persists a lightweight pending queue in sessionStorage
 * so unmounted pages like Home/Reels catch up after navigation from /create.
 */
export function publishContentSync(
  msg: Omit<ContentSyncMessage, 'ts'>,
): void {
  const full: ContentSyncMessage = { ...msg, ts: Date.now() };
  appendPending(full);
  const channel = getChannel();
  if (channel) {
    try {
      channel.postMessage(full);
    } catch {
      // Non-fatal
    }
  }
}

/**
 * Reads and clears pending same-tab sync messages for a consumer surface.
 */
export function consumePendingContentSync(
  consumerKey: string,
  maxAgeMs = 120_000,
): ContentSyncMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const seenKey = `${PENDING_KEY}_seen_${consumerKey}`;
    const lastSeenTs = Number(window.sessionStorage.getItem(seenKey) || '0');
    const raw = window.sessionStorage.getItem(PENDING_KEY);
    if (!raw) return [];
    const list: ContentSyncMessage[] = JSON.parse(raw);
    const cutoff = Date.now() - maxAgeMs;
    const fresh = list.filter((m) => m && m.ts > lastSeenTs && m.ts >= cutoff);
    if (fresh.length > 0) {
      const newestTs = Math.max(...fresh.map((m) => m.ts));
      window.sessionStorage.setItem(seenKey, String(newestTs));
    }
    return fresh;
  } catch {
    return [];
  }
}

/**
 * Subscribes to cross-tab BroadcastChannel content mutation messages.
 */
export function subscribeContentSync(
  handler: (msg: ContentSyncMessage) => void,
): () => void {
  const channel = getChannel();
  if (!channel) return () => {};
  const listener = (event: MessageEvent<ContentSyncMessage>) => {
    if (event?.data && typeof event.data.kind === 'string') {
      handler(event.data);
    }
  };
  channel.addEventListener('message', listener);
  return () => {
    channel.removeEventListener('message', listener);
  };
}
